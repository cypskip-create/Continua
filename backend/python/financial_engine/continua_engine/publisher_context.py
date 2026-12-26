"""Literal publisher fields for UI research, not canonical filing approval.

Exact labels only. Unknowns and conflicting disclosures are not inferred. No
forecast, filing date, holder classification or accounting scope is invented.
"""
import re

def key(label):
    return re.sub('[^a-z0-9]', '', label.lower())

LABELS = {
    'revenue': 'revenue', 'totalrevenue': 'revenue', 'totaloperatingincome': 'revenue',
    'totaloperatingrevenue': 'revenue', 'operatingincome': 'revenue', 'netinterestincome': 'revenue',
    'insurancerevenue': 'revenue', 'turnover': 'revenue', 'sales': 'revenue',
    'netincome': 'netIncome', 'netprofit': 'netIncome', 'totalprofitloss': 'netIncome',
    'profitaftertax': 'netIncome', 'profitfortheyear': 'netIncome', 'profitattributabletoequityholders': 'netIncome',
    'profitattributabletoowners': 'netIncome', 'profitattributabletoshareholders': 'netIncome',
    'netincometoordinaryshareholders': 'netIncome', 'netprofitattributabletoequityholders': 'netIncome',
    'eps': 'eps', 'earningspershare': 'eps', 'basicearningspershare': 'eps', 'basicanddilutedeps': 'eps',
    'basicanddilutedearningspershare': 'eps', 'dilutedeps': 'eps', 'dilutedearningspershare': 'eps',
    'totalassets': 'totalAssets', 'assetstotal': 'totalAssets', 'assets': 'totalAssets',
    'totalliabilities': 'totalLiabilities', 'liabilitiestotal': 'totalLiabilities', 'liabilities': 'totalLiabilities',
    'totalequity': 'totalEquity', 'equitytotal': 'totalEquity', 'shareholdersequity': 'totalEquity',
    'totalshareholdersequity': 'totalEquity', 'shareholdersfunds': 'totalEquity', 'totalshareholdersfunds': 'totalEquity',
    'equityattributabletoequityholders': 'totalEquity', 'equityattributabletoowners': 'totalEquity',
    'totalstockholdersequity': 'totalEquity', 'stockholdersequity': 'totalEquity', 'netassets': 'totalEquity',
    'currentassets': 'currentAssets', 'totalcurrentassets': 'currentAssets', 'currentassetstotal': 'currentAssets',
    'currentliabilities': 'currentLiabilities', 'totalcurrentliabilities': 'currentLiabilities', 'currentliabilitiestotal': 'currentLiabilities',
    'cashandcashequivalents': 'cash', 'cashandbankbalances': 'cash', 'cashandbalanceswithcentralbank': 'cash',
    'cashandbalanceswithcentralbankofkenya': 'cash', 'cashandbalanceswithcentralbanks': 'cash',
    'cashbalanceswithcentralbanks': 'cash', 'cashandshortterminvestments': 'cash', 'cashandshorttermfunds': 'cash',
    'cashbalanceswithcbk': 'cash', 'cashandbank': 'cash', 'cash': 'cash',
    'totaldebt': 'totalDebt', 'totalborrowings': 'totalDebt', 'borrowings': 'totalDebt',
    'debtandborrowings': 'totalDebt', 'longtermdebt': 'totalDebt', 'debt': 'totalDebt',
    'sharesoutstanding': 'sharesOutstanding', 'sharesissued': 'sharesOutstanding', 'issuedshares': 'sharesOutstanding',
    'weightedaverageshares': 'sharesOutstanding', 'numberofshares': 'sharesOutstanding',
    'operatingprofit': 'operatingIncome', 'ebit': 'operatingIncome', 'profitfromoperations': 'operatingIncome',
    'ebitda': 'ebitda', 'grossprofit': 'grossProfit', 'grossprofittotal': 'grossProfit',
    'operatingexpensestotal': 'operatingExpenses', 'totaloperatingexpenses': 'operatingExpenses',
    'costofrevenue': 'costOfRevenue', 'costofsales': 'costOfRevenue',
    'operatingcashflow': 'operatingCashFlow', 'cashgeneratedfromoperatingactivitiestotal': 'operatingCashFlow',
    'netcashfromoperatingactivities': 'operatingCashFlow', 'netcashgeneratedfromoperatingactivities': 'operatingCashFlow',
    'netcashgeneratedbyoperatingactivities': 'operatingCashFlow', 'cashflowfromoperations': 'operatingCashFlow',
    'cashusedininvestingactivitiestotal': 'investingCashFlow', 'netcashusedininvestingactivities': 'investingCashFlow',
    'netcashfrominvestingactivities': 'investingCashFlow', 'investingcashflow': 'investingCashFlow',
    'cashusedinfinancingactivitiestotal': 'financingCashFlow', 'netcashusedinfinancingactivities': 'financingCashFlow',
    'netcashfromfinancingactivities': 'financingCashFlow', 'financingcashflow': 'financingCashFlow',
    'freecashflow': 'freeCashFlow',
}

def annotate_publisher_context(result):
    result['presentationVersion'] = 3
    raw_fields = []
    for series in result.get('charts', []):
        metric = LABELS.get(key(series.get('label', '')))
        if metric and series.get('unit') in ('reported', 'KES'):
            for point in series.get('points', []):
                if type(point.get('year')) is int and point.get('value') is not None:
                    raw_fields.append({
                        'metric': metric, 'year': point['year'], 'value': point['value'],
                        'raw': point.get('raw'), 'sourceLabel': series['label'], 'basis': 'publisher_observation',
                        'unit': series['unit'], 'currency': 'KES' if series['unit'] == 'KES' else None,
                        'approximate': bool(point.get('approximate')),
                    })
    # Reconcile exact Nuxt values vs abbreviated DOM values (e.g. 54.35B) inside
    # the same observation so SQL count(DISTINCT value)=1 never nulls valid data.
    by_key = {}
    fields = []
    for item in raw_fields:
        ident = (item['year'], item['metric'])
        prev_idx = by_key.get(ident)
        if prev_idx is None:
            by_key[ident] = len(fields)
            fields.append(item)
            continue
        prev = fields[prev_idx]
        if prev['value'] == item['value']:
            if prev['approximate'] and not item['approximate']:
                fields[prev_idx] = item
            continue
        scale = max(abs(prev['value']), abs(item['value']), 1.0)
        within_rounding = abs(prev['value'] - item['value']) / scale <= 0.015
        if within_rounding and prev['approximate'] != item['approximate']:
            if not item['approximate']:
                fields[prev_idx] = item
            continue
        fields.append(item)
    result['financialFields'] = fields
    ownership = []
    if result.get('destination') == 'ownership':
        for table in result.get('tables', []):
            headers = [key(c) for c in table.get('columns', [])]
            percent = next((i - 1 for i, c in enumerate(headers) if i > 0 and c in ('ownership', 'ownershippercent', 'ownershippercentage')), None)
            shares = next((i - 1 for i, c in enumerate(headers) if i > 0 and c in ('shares', 'sharesheld')), None)
            if percent is None:
                continue
            for row in table.get('rows', []):
                numbers = row.get('numbers', [])
                p = numbers[percent] if percent < len(numbers) else None
                n = numbers[shares] if shares is not None and shares < len(numbers) else None
                if not p or not 0 <= p['value'] <= 100:
                    continue
                ownership.append({
                    'securityId': 'NSE:' + result.get('symbol', ''), 'holderName': row['label'], 'percentHeld': p['value'],
                    'sharesHeld': n['value'] if n and n['value'] >= 0 else None,
                    'sharesApproximate': bool(n and n.get('approximate')), 'holderType': 'other',
                    'asOf': None, 'basis': 'publisher_observation',
                })
    names = [key(r['holderName']) for r in ownership]
    result['ownership'] = ownership if len(names) == len(set(names)) and sum(r['percentHeld'] for r in ownership) <= 100.05 else []
    return result
