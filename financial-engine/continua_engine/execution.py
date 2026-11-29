"""Historical research from recorded OHLCV, never invented trade volume."""
import math
from datetime import datetime
from . import indicators
from . import moomoo_indicators as mi
from .numbers import finite, round4

def rnd(v): return math.floor(v * 100 + .5) / 100
def instant(v): return datetime.fromisoformat(v.replace('Z', '+00:00'))

def valid_bars(bars):
    if not isinstance(bars, list) or len(bars) > 50000: raise ValueError('history size')
    previous = None
    for b in bars:
        if not all(finite(b.get(k)) for k in ('open','high','low','close','volume')): return False
        at = instant(b['timestamp'])
        if previous is not None and at <= previous: raise ValueError('unordered or duplicate history')
        previous = at
        if min(b['open'],b['close'],b['low']) <= 0 or b['volume'] < 0 or b['high'] < max(b['open'],b['close'],b['low']) or b['low'] > min(b['open'],b['close']): return False
    return True

def simulate_execution(bars, signals, options):
    if not valid_bars(bars) or len(signals) != len(bars): raise ValueError('recorded OHLCV required')
    capital = options['initialCapital']
    if not finite(capital) or capital <= 0: raise ValueError('capital')
    fee, slip, participation = options['feeBps']/10000, options['slippageBps']/10000, options['maxVolumeParticipation']
    if not all(finite(v) for v in (fee,slip,participation)) or not 0<=fee<=.05 or not 0<=slip<=.05 or not 0<participation<=.2: raise ValueError('execution assumptions')
    cash, shares, entry, peak, drawdown, skipped = capital,0,None,capital,0,0
    trades, equity = [],[]
    for i,b in enumerate(bars):
        signal = signals[i-1] if i else 'hold'
        if signal=='buy' and shares==0:
            price=b['open']*(1+slip);quantity=cash/(price*(1+fee))
            if b['volume']<=0 or quantity>b['volume']*participation: skipped+=1
            else: shares,entry,cash=quantity,{'date':b['timestamp'],'price':price,'cost':cash},0
        elif signal=='sell' and entry and shares>0:
            if b['volume']<=0 or shares>b['volume']*participation: skipped+=1
            else:
                price=b['open']*(1-slip);cash=shares*price*(1-fee)
                days=math.floor((instant(b['timestamp'])-instant(entry['date'])).total_seconds()/86400+.5)
                trades.append({'entryDate':entry['date'],'entryPrice':entry['price'],'exitDate':b['timestamp'],'exitPrice':price,'returnPercent':(cash/entry['cost']-1)*100,'holdingDays':days})
                entry,shares=None,0
        value=cash+shares*b['close'];peak=max(peak,value);drawdown=max(drawdown,(peak-value)/peak if peak>0 else 0)
        equity.append({'date':b['timestamp'],'value':value})
    return {'trades':trades,'equity':equity,'skipped':skipped,'openPosition':shares>0,'totalReturnPercent':(equity[-1]['value']/capital-1)*100 if equity else 0,'maxDrawdownPercent':drawdown*100}

def backtest(bars, req, actions):
    if len(bars)<5 or not valid_bars(bars): return None
    for a in actions:
        at=a.get('effectiveDate') or a.get('exDate') or ''
        if a.get('type') in ('split','bonus_issue') and a.get('status')!='cancelled' and req['from'][:10]<=at<=req['to'][:10]:
            return {'blocked':'Backtest crosses a corporate action whose historical price adjustment basis is unverified.'}
    signals=['hold']*len(bars);strategy=req['strategy']
    if strategy in ('sma_cross','ema_cross'):
        params={'fastPeriod':req.get('fastPeriod',10),'slowPeriod':req.get('slowPeriod',30)}
        calc=indicators.sma if strategy=='sma_cross' else indicators.ema
        fast,slow=calc(bars,params['fastPeriod']),calc(bars,params['slowPeriod'])
        for i in range(1,len(bars)):
            f0,f1,s0,s1=fast[i-1],fast[i],slow[i-1],slow[i]
            if None not in (f0,f1,s0,s1):
                if f0<=s0 and f1>s1: signals[i]='buy'
                elif f0>=s0 and f1<s1: signals[i]='sell'
    elif strategy=='rsi_reversion':
        params={'rsiPeriod':req.get('rsiPeriod',14),'oversold':req.get('oversold',30),'overbought':req.get('overbought',70)}
        line=indicators.rsi(bars,params['rsiPeriod'])
        for i in range(1,len(bars)):
            if line[i-1] is not None and line[i] is not None:
                if line[i-1]<=params['oversold'] and line[i]>params['oversold']: signals[i]='buy'
                elif line[i-1]>=params['overbought'] and line[i]<params['overbought']: signals[i]='sell'
    elif strategy=='macd_cross':
        params={'fastPeriod':req.get('fastPeriod',12),'slowPeriod':req.get('slowPeriod',26),'signalPeriod':req.get('signalPeriod',9)}
        m=indicators.macd(bars,params['fastPeriod'],params['slowPeriod'],params['signalPeriod'])
        for i in range(1,len(bars)):
            m0,m1,s0,s1=m['macd'][i-1],m['macd'][i],m['signal'][i-1],m['signal'][i]
            if None not in (m0,m1,s0,s1):
                if m0<=s0 and m1>s1: signals[i]='buy'
                elif m0>=s0 and m1<s1: signals[i]='sell'
    elif strategy=='boll_breakout':
        params={'period':req.get('period',20),'width':req.get('width',2.0)}
        b=mi.boll(bars,params['period'],params['width'])
        for i in range(1,len(bars)):
            c0,c1,lo0,lo1,hi0,hi1=bars[i-1]['close'],bars[i]['close'],b['lower'][i-1],b['lower'][i],b['upper'][i-1],b['upper'][i]
            if None not in (lo0,lo1,hi0,hi1):
                if c0<=lo0 and c1>lo1: signals[i]='buy'
                elif c0>=hi0 and c1<hi1: signals[i]='sell'
    elif strategy=='kdj_cross':
        params={'period':req.get('period',9),'m1':req.get('m1',3),'m2':req.get('m2',3)}
        k=mi.kdj(bars,params['period'],params['m1'],params['m2'])
        for i in range(1,len(bars)):
            k0,k1,d0,d1=k['k'][i-1],k['k'][i],k['d'][i-1],k['d'][i]
            if None not in (k0,k1,d0,d1):
                if k0<=d0 and k1>d1 and k1<40: signals[i]='buy'
                elif k0>=d0 and k1<d1 and k1>60: signals[i]='sell'
    elif strategy=='sar_reversal':
        params={'step':req.get('step',0.02),'maxStep':req.get('maxStep',0.2)}
        sr=mi.parabolic_sar(bars,params['step'],params['maxStep'])
        for i in range(1,len(bars)):
            if sr['trend'][i-1]==-1 and sr['trend'][i]==1: signals[i]='buy'
            elif sr['trend'][i-1]==1 and sr['trend'][i]==-1: signals[i]='sell'
    elif strategy=='multi_signal':
        params={'fastPeriod':req.get('fastPeriod',12),'slowPeriod':req.get('slowPeriod',26),'rsiPeriod':req.get('rsiPeriod',14)}
        m=indicators.macd(bars,params['fastPeriod'],params['slowPeriod'],9)
        r=indicators.rsi(bars,params['rsiPeriod'])
        e20=indicators.ema(bars,20)
        for i in range(1,len(bars)):
            if None in (m['histogram'][i-1],m['histogram'][i],r[i],e20[i]): continue
            bull=(m['histogram'][i]>0)+(r[i]<65 and r[i]>40)+(bars[i]['close']>e20[i])
            bear=(m['histogram'][i]<0)+(r[i]>70 or r[i]<35)+(bars[i]['close']<e20[i])
            if bull>=3: signals[i]='buy'
            elif bear>=2 and m['histogram'][i]<0: signals[i]='sell'
    else: raise ValueError('strategy')
    options={k:req.get(k,v) for k,v in {'feeBps':20,'slippageBps':10,'initialCapital':100000,'maxVolumeParticipation':.01}.items()}
    result=simulate_execution(bars,signals,options);trades=result['trades'];n=len(trades);split=math.floor(len(bars)*.7)
    training=simulate_execution(bars[:split],signals[:split],options);test=simulate_execution(bars[split:],signals[split:],options)
    # Moomoo QuantRunOverview performance ratios
    eq_vals=[pt['value'] for pt in result['equity']]
    daily_rets=[(eq_vals[i]/eq_vals[i-1]-1) for i in range(1,len(eq_vals)) if eq_vals[i-1]>0]
    days_total=max(1,(instant(bars[-1]['timestamp'])-instant(bars[0]['timestamp'])).total_seconds()/86400)
    years=days_total/365.25
    total_mult=(eq_vals[-1]/options['initialCapital']) if eq_vals else 1.0
    cagr=rnd(((total_mult**(1/years))-1)*100) if years>=0.1 and total_mult>0 else None
    vol_ann=None;sharpe=None;sortino=None
    if len(daily_rets)>=5:
        mean_r=sum(daily_rets)/len(daily_rets)
        var_r=sum((x-mean_r)**2 for x in daily_rets)/(len(daily_rets)-1)
        sd_r=math.sqrt(max(0.0,var_r))
        vol_ann=rnd(sd_r*math.sqrt(252)*100)
        if sd_r>0: sharpe=round4((mean_r/sd_r)*math.sqrt(252))
        downside=[min(0.0,x) for x in daily_rets]
        dd_sd=math.sqrt(sum(x*x for x in downside)/len(downside))
        if dd_sd>0: sortino=round4((mean_r/dd_sd)*math.sqrt(252))
    max_dd=rnd(result['maxDrawdownPercent'])
    calmar=round4(cagr/max_dd) if cagr is not None and max_dd>0 else None
    gross_win=sum(t['returnPercent'] for t in trades if t['returnPercent']>0)
    gross_loss=abs(sum(t['returnPercent'] for t in trades if t['returnPercent']<0))
    profit_factor=round4(gross_win/gross_loss) if gross_loss>0 else (None if gross_win==0 else 99.99)
    expectancy=rnd(sum(t['returnPercent'] for t in trades)/n) if n else None
    return {'symbol':req['symbol'],'exchange':req['exchange'],'strategy':strategy,'params':params,'from':req['from'],'to':req['to'],'trades':trades,
        'metrics':{'totalTrades':n,'winRate':rnd(sum(t['returnPercent']>0 for t in trades)/n*100) if n else None,'totalReturnPercent':rnd(result['totalReturnPercent']),
            'buyHoldReturnPercent':rnd((bars[-1]['close']-bars[0]['close'])/bars[0]['close']*100),'maxDrawdownPercent':rnd(result['maxDrawdownPercent']),
            'averageHoldingDays':rnd(sum(t['holdingDays'] for t in trades)/n) if n else None,
            'annualizedReturnPercent':cagr,'volatilityPercent':vol_ann,'sharpeRatio':sharpe,'sortinoRatio':sortino,
            'calmarRatio':calmar,'profitFactor':profit_factor,'expectancyPercent':expectancy,
            'bestTradePercent':rnd(max(t['returnPercent'] for t in trades)) if n else None,
            'worstTradePercent':rnd(min(t['returnPercent'] for t in trades)) if n else None},
        'equityCurve':result['equity'],
        'execution':{**options,'skipped':result['skipped'],'openPosition':result['openPosition']},
        'evaluation':{'inSampleReturn':training['totalReturnPercent'],'outOfSampleReturn':test['totalReturnPercent'] if len(bars)-split>=20 else None,'splitDate':bars[split]['timestamp']},
        'caveat':'Prior-session signals execute at the next session open. Includes configured fees and slippage; rejects orders above configured session-volume participation. Open positions are marked to the final close. Historical volume is a coarse execution constraint, not order-book simulation. Dividends and taxes are excluded; 70/30 chronological evaluation is not a forecast.'}

def volume_profile(bars,symbol,exchange,start,end,count=24):
    if not bars or not valid_bars(bars): return None
    if type(count) is not int or not 1<=count<=200: raise ValueError('bucket count')
    low,high=min(b['low'] for b in bars),max(b['high'] for b in bars)
    if high<=low: return None
    width=(high-low)/count
    buckets=[{'priceLow':rnd(low+i*width),'priceHigh':rnd(low+(i+1)*width),'priceMid':rnd(low+(i+.5)*width),'volume':0} for i in range(count)]
    for b in bars:
        span=b['high']-b['low'];first=max(0,math.floor((b['low']-low)/width));last=min(count-1,math.floor((b['high']-low)/width))
        if span<=0 or first==last:
            i=min(count-1,max(0,math.floor((b['close']-low)/width)));buckets[i]['volume']+=b['volume']
        else:
            for i in range(first,last+1):
                overlap=max(0,min(b['high'],buckets[i]['priceHigh'])-max(b['low'],buckets[i]['priceLow']))
                buckets[i]['volume']+=b['volume']*(overlap/span)
    for b in buckets: b['volume']=math.floor(b['volume']+.5)
    total=sum(b['volume'] for b in buckets)
    if total<=0:
        return {'symbol':symbol,'exchange':exchange,'from':start,'to':end,'buckets':buckets,'pointOfControl':None,
            'valueAreaLow':None,'valueAreaHigh':None,'totalVolume':0,
            'caveat':"Approximated from daily OHLCV: each day's volume is spread evenly across that day's high-low range, not from true intraday trade prints. Directionally useful over weeks/months; not a substitute for an intraday profile on a single day."}
    poc=max(range(count),key=lambda i:buckets[i]['volume']);lo=hi=poc;enclosed=buckets[poc]['volume']
    while enclosed<total*.7 and (lo>0 or hi<count-1):
        below=buckets[lo-1]['volume'] if lo>0 else -1;above=buckets[hi+1]['volume'] if hi<count-1 else -1
        if above>=below: hi+=1;enclosed+=buckets[hi]['volume']
        else: lo-=1;enclosed+=buckets[lo]['volume']
    return {'symbol':symbol,'exchange':exchange,'from':start,'to':end,'buckets':buckets,'pointOfControl':buckets[poc]['priceMid'],
        'valueAreaLow':buckets[lo]['priceLow'],'valueAreaHigh':buckets[hi]['priceHigh'],'totalVolume':total,
        'caveat':"Approximated from daily OHLCV: each day's volume is spread evenly across that day's high-low range, not from true intraday trade prints. Directionally useful over weeks/months; not a substitute for an intraday profile on a single day."}
