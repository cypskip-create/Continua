"""All observed issuer views/files, with independent durable jobs and attribution."""
import hashlib
import json
import math
import pathlib
import re
import tempfile
from datetime import datetime, timezone
from urllib.parse import urlsplit
from .download import Artifact
from .html import soup,resolve_url,kenyan_stock_links,kenyan_file_links,kenyan_news_cards
from .tables import stock_tables,html_financial_tables,publisher_view
from .tabs import stock_tab_documents

def decode_nuxt_data(html):
    if not html:
        return None
    node = soup(html).find('script', id='__NUXT_DATA__')
    if node is None:
        return None
    try:
        arr = json.loads(node.get_text())
    except (ValueError, TypeError):
        return None
    if not isinstance(arr, list) or not arr:
        return None
    memo = {}
    visiting = set()
    def resolve(idx, depth=0):
        if not isinstance(idx, int) or isinstance(idx, bool) or idx < 0 or idx >= len(arr):
            return idx
        if idx in memo:
            return memo[idx]
        if idx in visiting or depth > 40:
            return None
        val = arr[idx]
        if val is None or not isinstance(val, (list, dict)):
            return val
        visiting.add(idx)
        try:
            if isinstance(val, list):
                if len(val) == 2 and isinstance(val[0], str):
                    if val[0] in ('ShallowReactive', 'Reactive', 'Ref', 'ShallowRef'):
                        res = resolve(val[1], depth + 1)
                        memo[idx] = res
                        return res
                    if val[0] == 'Date':
                        memo[idx] = val[1]
                        return val[1]
                    if val[0] in ('EmptyShallowRef', 'EmptyRef'):
                        memo[idx] = None
                        return None
                out = []
                memo[idx] = out
                for item in val:
                    out.append(resolve(item, depth + 1))
                return out
            obj = {}
            memo[idx] = obj
            for k, v in val.items():
                obj[k] = resolve(v, depth + 1)
            return obj
        finally:
            visiting.discard(idx)
    return resolve(0, 0)

def _extract_nuxt_structured(html, tab, category=None):
    root = decode_nuxt_data(html)
    if not isinstance(root, dict):
        return None, []
    data_obj = root.get('data') if isinstance(root.get('data'), dict) else {}
    symbol_entry = next((v for k, v in data_obj.items() if isinstance(k, str) and '/symbols/' in k and isinstance(v, dict)), None)
    detail = symbol_entry.get('data') if isinstance(symbol_entry, dict) and isinstance(symbol_entry.get('data'), dict) else None
    if not detail:
        return None, []
    company_name = None
    cd = detail.get('company_details')
    if isinstance(cd, dict) and isinstance(cd.get('name'), str) and cd['name'].strip():
        company_name = cd['name'].strip()
    elif isinstance(detail.get('symbol'), dict) and isinstance(detail['symbol'].get('company_name'), str):
        company_name = detail['symbol']['company_name'].strip() or None
    tables = []
    today = datetime.now(timezone.utc).date().isoformat()
    history = detail.get('historical_data')
    if isinstance(history, list) and history:
        observations = []
        for item in history:
            if not isinstance(item, dict):
                continue
            stamp = str(item.get('date') or '').strip()[:10]
            if not re.fullmatch(r'20\d{2}-\d{2}-\d{2}', stamp) or stamp < '2015-01-01' or stamp > today:
                continue
            try:
                c = float(item['close'])
                o = float(item['open']) if item.get('open') is not None else c
                h = float(item['high']) if item.get('high') is not None else max(o, c)
                l = float(item['low']) if item.get('low') is not None else min(o, c)
                v = float(item['volume']) if item.get('volume') is not None else 0.0
            except (KeyError, TypeError, ValueError):
                continue
            if not all(math.isfinite(x) and x > 0 for x in (o, h, l, c)) or not math.isfinite(v) or v < 0:
                continue
            h = max(h, o, c)
            l = min(l, o, c)
            observations.append({
                'date': stamp, 'open': o, 'low': l, 'high': h, 'close': c, 'volume': int(round(v)),
                'volumeApproximate': False, 'valid': True,
                'raw': [stamp, str(o), str(l), str(h), str(c), str(int(round(v)))],
            })
        if observations and tab in ('Historical Data', 'Summary'):
            tables.append({
                'kind': 'publisher_ohlcv', 'tab': tab,
                'columns': ['Date', 'Open', 'Low', 'High', 'Close', 'Volume'],
                'observations': observations, 'adjustment': 'unknown', 'confidence': 0.85,
            })
    fin = detail.get('financial_analysis')
    if isinstance(fin, list) and fin and tab in ('Financials', 'Summary'):
        by_year = {}
        current_year = datetime.now(timezone.utc).year
        for f in fin:
            if not isinstance(f, dict) or not isinstance(f.get('end_date'), str) or len(f['end_date']) < 4:
                continue
            yr_str = str(f['end_date'])[:4]
            if not yr_str.isdigit():
                continue
            yr = int(yr_str)
            if not (2000 <= yr <= current_year):
                continue
            period_tag = str(f.get('period') or f.get('period_type') or '').lower()
            is_annual = ('annual' in period_tag or 'full' in period_tag or 'fy' in period_tag or period_tag == '') and not any(q in period_tag for q in ('q1', 'q2', 'q3', 'q4', 'half', 'h1', 'interim', 'quarter'))
            prev = by_year.get(yr_str)
            if prev is None:
                by_year[yr_str] = (is_annual, str(f['end_date']), f)
            else:
                prev_annual, prev_date, _ = prev
                if (is_annual and not prev_annual) or (is_annual == prev_annual and str(f['end_date']) > prev_date):
                    by_year[yr_str] = (is_annual, str(f['end_date']), f)
        ordered_years = sorted(by_year.keys(), reverse=True)
        valid_years = [by_year[y][2] for y in ordered_years]
        if valid_years:
            columns = ['Metric', *ordered_years]
            all_metrics = [
                ('Revenue', 'revenue', 'profit/loss'),
                ('Gross Profit', 'gross_profit', 'profit/loss'),
                ('Operating Income', 'operating_profit', 'profit/loss'),
                ('Net Income', 'profit', 'profit/loss'),
                ('EPS', 'eps', 'profit/loss'),
                ('Total Assets', 'total_assets', 'assets'),
                ('Cash and Cash Equivalents', 'cash', 'assets'),
                ('Total Liabilities', 'total_liabilities', 'liabilities'),
                ('Total Debt', 'total_debt', 'liabilities'),
                ('Total Equity', 'total_equity', "shareholder's equity"),
                ('Shares Issued', 'shares_issued', "shareholder's equity"),
                ('Operating Cash Flow', 'total_cashflow', 'cash flow'),
            ]
            cat_norm = str(category or '').strip().lower()
            metric_map = [
                (label, key) for label, key, owner_cat in all_metrics
                if not cat_norm or owner_cat == cat_norm
            ] or [(label, key) for label, key, _ in all_metrics]
            rows = []
            for label, key in metric_map:
                cells = []
                has_any = False
                for f in valid_years:
                    val = f.get(key)
                    num = float(val) if isinstance(val, (int, float)) and math.isfinite(val) else None
                    if num is not None:
                        has_any = True
                    unit = None if key in ('shares_issued', 'eps') else 'KES'
                    if num is None:
                        raw_str = ''
                    else:
                        plain = f"{num:.6f}".rstrip('0').rstrip('.')
                        raw_str = f"KES {plain}" if unit == 'KES' else plain
                    cells.append({'raw': raw_str, 'value': num, 'unit': unit, 'approximate': False})
                if has_any:
                    rows.append({'rowKind': 'item', 'group': 'Financial Analysis', 'label': label, 'cells': cells})
            if rows:
                tables.append({
                    'kind': 'publisher_table', 'tab': 'Financials', 'category': category or 'NuxtFinancialAnalysis',
                    'index': 0, 'columns': columns, 'rows': rows, 'confidence': 0.85,
                })
    return company_name, tables

def parse_publisher_view(html,context,url):
    tab=str(context.get('tab') or 'Summary');category=context.get('category')
    nuxt_company, nuxt_tables = _extract_nuxt_structured(html, tab, category if isinstance(category, str) else None)
    doc=soup(html)
    for node in doc.select('script,style,nav,header,footer,noscript'):node.decompose()
    text='\n'.join(line.strip() for line in (doc.body.get_text() if doc.body else '').split('\n') if line.strip()).strip()
    tables=nuxt_tables+stock_tables(html,tab,category if isinstance(category,str) else None)+html_financial_tables(html)
    news=kenyan_news_cards(html,url)
    if news['entries']:tables.append(news)
    tables.append(publisher_view(html,url))
    return {'method':'html','confidence':.8 if nuxt_tables else (.4 if len(text)>=200 else .1),'text':text if len(text)>=200 else None,'tables':tables,
        'entity':{'companyName':nuxt_company,'ticker':context.get('ticker'),'exchange':'NSE'},'needsReview':not bool(nuxt_tables)}

class KenyanStocksAdapter:
    document_concurrency=1
    persistent_batch_size=10
    parser_version='kenyanstocks-adapter-0.5.0'
    scope_extractions_by_ticker=True
    claim_lanes=('Financials','Financials','Financials','Financials','Financials','Summary','Statistics','News','Corporate Actions','Historical Data','Holders','Files','PDF')
    def __init__(self,io,jobs,renderer,pdf,*,universe=()):
        self.io,self.jobs,self.renderer,self.pdf=io,jobs,renderer,pdf;self.id=io.source['id']
        aliases={'DTB':'DTK','STANBIC':'SBIC','HFCB':'HFCK','WTK':'WTKL','XPRS':'XPLC'}
        configured=(io.source.get('config') or {}).get('tickers',[])
        self.tickers=list(dict.fromkeys(aliases.get(t.upper(),t.upper()) for t in [*configured,*universe] if isinstance(t,str) and re.fullmatch(r'[A-Za-z0-9-]+',t)))

    async def discover_issuer_financials(self,ticker):
        if ticker not in self.tickers:raise ValueError('Issuer is not registered for this source')
        return stock_tab_documents('https://kenyanstocks.com/stock/nse/'+ticker,['Financials'])

    async def discover_issuer_history(self,ticker):
        if ticker not in self.tickers:raise ValueError('Issuer is not registered for this source')
        return stock_tab_documents('https://kenyanstocks.com/stock/nse/'+ticker,['Historical Data'])

    async def _discovery_page(self,url):
        rendered=await self.renderer.render(url,discovery=True)
        if (rendered.get('coverage') or {}).get('scrollLimitReached'):
            raise ValueError('Publisher listing discovery incomplete')
        body=rendered['html'].encode('utf-8')
        file=tempfile.NamedTemporaryFile(prefix='continua-discovery-',suffix='.raw',delete=False)
        path=pathlib.Path(file.name)
        try:
            with file:file.write(body)
            artifact=Artifact(path,rendered['finalUrl'],'text/html; charset=utf-8',len(body),hashlib.sha256(body).hexdigest())
            await self.io.persist({'url':url,'context':{'discoveryIndex':True}},artifact,'kenyanstocks',self.parser_version,
                metadata={'discoveryIndex':True,'renderedWithBrowser':True,'coverage':rendered.get('coverage')})
            return rendered['html']
        finally:path.unlink(missing_ok=True)

    async def discover(self):
        base='https://kenyanstocks.com';home=''
        self.discovery_coverage={'listingFailures':0,'listedStocks':0,'queuedStocks':0,'plannedViews':0}
        if await self.io.downloader.robots_allowed(base):
            try:home=await self._discovery_page(base)
            except Exception:self.discovery_coverage['listingFailures']+=1
        links=kenyan_stock_links(home);listing_urls={}
        for node in soup(home).select('a[href]'):
            value=resolve_url(base,node['href'])
            if value:
                p=urlsplit(value)
                if p.scheme=='https' and p.netloc=='kenyanstocks.com' and p.path in ('/stock','/stocks'):listing_urls[value]=None
        for listing in listing_urls:
            if await self.io.downloader.robots_allowed(listing):
                try:links.extend(kenyan_stock_links(await self._discovery_page(listing)))
                except Exception:self.discovery_coverage['listingFailures']+=1
        documents=[]
        self.discovery_coverage['listedStocks']=len(set(links))
        for url in dict.fromkeys([*links,*[base+'/stock/nse/'+t for t in self.tickers]]):
            if await self.io.downloader.robots_allowed(url):documents.extend(stock_tab_documents(url))
        self.discovery_coverage.update(queuedStocks=len({d['context']['ticker'] for d in documents}),plannedViews=len(documents))
        return documents

    async def fetch(self,document):
        url=document['url'];context=document.get('context') or {}
        if not await self.io.downloader.robots_allowed(url):raise PermissionError('Publisher robots disallows document')
        if re.search(r'\.pdf$',urlsplit(url).path,re.I):
            artifact=await self.io.downloader.fetch(url)
            artifact=Artifact(artifact.path,artifact.url,'application/pdf',artifact.size,artifact.sha256)
            return await self.io.persist(document,artifact,'kenyanstocks',self.parser_version,metadata=dict(context,renderedWithBrowser=False,coverage=None))
        rendered=await self.renderer.render(url,stock_tab=context.get('tab') if isinstance(context.get('tab'),str) else None,
            category=context.get('category') if isinstance(context.get('category'),str) else None,
            history_start=context.get('historyStart') if isinstance(context.get('historyStart'),str) else None)
        page=soup(rendered['html'])
        if context.get('tab')=='Summary':
            tabs=[n.get_text().strip() for n in page.select('.normal-tab')]
            await self.jobs.enqueue(self.id,stock_tab_documents(url,tabs))
        if context.get('tab')=='Financials':
            categories=[n.get_text().strip() for n in page.select('button.tab-btn')]
            if categories:await self.jobs.enqueue(self.id,stock_tab_documents(url,['Financials'],categories))
        # PDFs may be embedded in any tab, not just the Files view. Preserve
        # issuer context so extracted statements can be matched to their stock.
        files=kenyan_file_links(rendered['html'],rendered['finalUrl'])
        for document_file in files:
            document_file['context']=dict(document_file.get('context') or {},ticker=context.get('ticker'))
        if files:await self.jobs.enqueue(self.id,files)
        coverage=rendered.get('coverage') or {}
        if coverage.get('scrollLimitReached') or coverage.get('expansionLimitReached'):
            raise ValueError('Publisher view coverage incomplete; durable job remains retryable')
        body=rendered['html'].encode('utf-8')
        file=tempfile.NamedTemporaryFile(prefix='continua-rendered-publisher-',suffix='.raw',delete=False)
        with file:file.write(body)
        artifact=Artifact(pathlib.Path(file.name),rendered['finalUrl'],'text/html; charset=utf-8',len(body),hashlib.sha256(body).hexdigest())
        return await self.io.persist(document,artifact,'kenyanstocks',self.parser_version,metadata=dict(context,renderedWithBrowser=True,coverage=rendered.get('coverage')))

    async def parse(self,fetched):
        if fetched.get('contentType')=='application/pdf':return dict(await self.pdf.extract(fetched['artifact'].path),entity={'companyName':None,'ticker':(fetched['document'].get('context') or {}).get('ticker'),'exchange':'NSE'})
        return parse_publisher_view(self.io.text(fetched['artifact']),fetched['document'].get('context') or {},fetched['document']['url'])
