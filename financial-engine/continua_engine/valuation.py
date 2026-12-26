"""Point-in-time annual filing ratios; no future filings or loss-based P/E."""
from .numbers import divide, positive, compatible_currency
from .dates import parse

def annual_ratio_at(periods, price, at, ratio):
    if ratio not in ("pe","pb","ps"):
        raise ValueError("invalid_ratio")
    date = at[:10]
    eligible = []
    for p in periods:
        fy = p.get("fiscalYear")
        if fy is None:
            continue
        end_date = (p.get("periodEnd") or f"{fy}-12-31")[:10]
        if end_date > date:
            continue
        rep = p.get("reportedAt")
        if rep:
            if rep[:10] <= date:
                eligible.append(p)
        elif f"{int(fy) + 1}-04-01" <= date:
            eligible.append(p)
    eligible.sort(key=lambda p:(p["fiscalYear"], p.get("reportedAt") or ""),reverse=True)
    p = eligible[0] if eligible else None
    eps = p.get("eps") if p else None
    shares = p.get("sharesOutstanding") if p else None
    if eps is None and p and positive(shares):
        eps = divide(p.get("netIncome"),shares)
    if not positive(shares) and p and positive(p.get("netIncome")) and positive(eps):
        shares = divide(p.get("netIncome"), eps)
    equity = p.get("totalEquity") if p else None
    if equity is None and p and p.get("totalAssets") is not None and p.get("totalLiabilities") is not None:
        equity = p["totalAssets"] - p["totalLiabilities"]
    denominator = eps if ratio=="pe" else divide(equity if ratio=="pb" else p.get("revenue"),shares) if p and positive(shares) else None
    return {"ratio":price/denominator if p and positive(price) and positive(denominator) else None,
            "price":price,"fiscalYear":p.get("fiscalYear") if p else None,"reportedAt":p.get("reportedAt") if p else None,
            "denominator":denominator if positive(denominator) else None,"sourceUrls":(p.get("sourceUrls") or []) if p else []}


def valuation_history(symbol, periods, quote, candles, ratio, currency=None):
    currency = currency if currency is not None else quote.get('currency') if quote else None
    periods = [p for p in periods if compatible_currency(p.get('currency'),currency)]
    daily = {}
    for candle in candles:
        if positive(candle.get('close')):
            daily[candle['timestamp'][:10]] = candle
    def observation(candle, price):
        stamp = parse(candle['timestamp'])
        return {'date': candle['timestamp'][:10], 'time': stamp.timestamp() * 1000 if stamp is not None else None,
                **annual_ratio_at(periods, price, candle['timestamp'], ratio)}
    points = [observation(candle, candle['close']) for candle in daily.values()]
    current = observation(quote, quote['lastPrice']) if quote else None
    return {'symbol': symbol, 'ratio': ratio, 'current': current, 'points': points,
            'lastHistoricalDate': points[-1]['date'] if points else None,
            'basis': 'Annual reported financials available on each observation date; not TTM or forward. Historical closes and the latest quote are distinct dated observations.'}
