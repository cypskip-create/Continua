"""Clean-room Moomoo technical indicator suite (30+ indicators from .ftindex catalog).

Deterministic, stdlib-only, finite-checked, preserving null for warm-up bars.
"""
import math
from . import indicators as base_ind
from .numbers import finite, round4


def _validate_period(period, *, lo=1, hi=500):
    if not isinstance(period, int) or isinstance(period, bool) or not lo <= period <= hi:
        raise ValueError("invalid_indicator_period")
    return period


def _extract_ohlcv(candles):
    if not isinstance(candles, list) or len(candles) > 50000:
        raise ValueError("invalid_candle_count")
    o, h, l, c, v = [], [], [], [], []
    for bar in candles:
        close = bar.get("close")
        if not finite(close):
            raise ValueError("invalid_candle_close")
        op = bar.get("open") if finite(bar.get("open")) else close
        hi = bar.get("high") if finite(bar.get("high")) else max(op, close)
        lo = bar.get("low") if finite(bar.get("low")) else min(op, close)
        vol = bar.get("volume") if finite(bar.get("volume")) and bar.get("volume") >= 0 else 0.0
        o.append(float(op))
        h.append(float(hi))
        l.append(float(lo))
        c.append(float(close))
        v.append(float(vol))
    return o, h, l, c, v


def _sma_series(values, period):
    _validate_period(period)
    n = len(values)
    out = [None] * n
    for i in range(period - 1, n):
        window = values[i - period + 1 : i + 1]
        if any(x is None or not finite(x) for x in window):
            continue
        out[i] = round4(sum(window) / period)
    return out


def _ema_series(values, period):
    _validate_period(period)
    n = len(values)
    out = [None] * n
    k = 2.0 / (period + 1)
    # Find first contiguous non-None run of length `period`
    run = []
    start_idx = None
    for i, val in enumerate(values):
        if val is not None and finite(val):
            run.append(val)
            if len(run) == period:
                start_idx = i
                break
        else:
            run = []
    if start_idx is None:
        return out
    prev = sum(run) / period
    out[start_idx] = round4(prev)
    for i in range(start_idx + 1, n):
        val = values[i]
        if val is None or not finite(val):
            out[i] = None
            continue
        prev = val * k + prev * (1.0 - k)
        out[i] = round4(prev)
    return out


def _rma_series(values, period):
    """Wilder's RMA / MyLang SMA(X, N, 1)."""
    _validate_period(period)
    n = len(values)
    out = [None] * n
    run = []
    start_idx = None
    for i, val in enumerate(values):
        if val is not None and finite(val):
            run.append(val)
            if len(run) == period:
                start_idx = i
                break
        else:
            run = []
    if start_idx is None:
        return out
    prev = sum(run) / period
    out[start_idx] = round4(prev)
    for i in range(start_idx + 1, n):
        val = values[i]
        if val is None or not finite(val):
            continue
        prev = (prev * (period - 1) + val) / period
        out[i] = round4(prev)
    return out


def _wma_series(values, period):
    _validate_period(period)
    n = len(values)
    out = [None] * n
    denom = period * (period + 1) / 2.0
    for i in range(period - 1, n):
        window = values[i - period + 1 : i + 1]
        if any(x is None or not finite(x) for x in window):
            continue
        weighted = sum(val * (idx + 1) for idx, val in enumerate(window))
        out[i] = round4(weighted / denom)
    return out


def _std_series(values, period, *, ddof=0):
    _validate_period(period)
    n = len(values)
    out = [None] * n
    for i in range(period - 1, n):
        window = values[i - period + 1 : i + 1]
        if any(x is None or not finite(x) for x in window):
            continue
        mean = sum(window) / period
        denom = period - ddof
        if denom <= 0:
            continue
        var = sum((x - mean) ** 2 for x in window) / denom
        out[i] = round4(math.sqrt(max(0.0, var)))
    return out


# ── Trend & Moving Average Overlays ──────────────────────────────────────────

def wma(candles, period=20):
    _, _, _, c, _ = _extract_ohlcv(candles)
    return _wma_series(c, period)


def dema(candles, period=20):
    _, _, _, c, _ = _extract_ohlcv(candles)
    e1 = _ema_series(c, period)
    e2 = _ema_series(e1, period)
    return [round4(2 * a - b) if a is not None and b is not None else None for a, b in zip(e1, e2)]


def tema(candles, period=20):
    _, _, _, c, _ = _extract_ohlcv(candles)
    e1 = _ema_series(c, period)
    e2 = _ema_series(e1, period)
    e3 = _ema_series(e2, period)
    return [
        round4(3 * a - 3 * b + d) if None not in (a, b, d) else None
        for a, b, d in zip(e1, e2, e3)
    ]


def hma(candles, period=20):
    _validate_period(period, lo=2)
    _, _, _, c, _ = _extract_ohlcv(candles)
    half = max(1, period // 2)
    sqrt_n = max(1, int(round(math.sqrt(period))))
    w1 = _wma_series(c, half)
    w2 = _wma_series(c, period)
    diff = [2 * a - b if a is not None and b is not None else None for a, b in zip(w1, w2)]
    return _wma_series(diff, sqrt_n)


def vwma(candles, period=20):
    _validate_period(period)
    _, _, _, c, v = _extract_ohlcv(candles)
    n = len(c)
    out = [None] * n
    for i in range(period - 1, n):
        vol_sum = sum(v[i - period + 1 : i + 1])
        if vol_sum <= 0:
            continue
        pv_sum = sum(c[j] * v[j] for j in range(i - period + 1, i + 1))
        out[i] = round4(pv_sum / vol_sum)
    return out


def bbi(candles, periods=(3, 6, 12, 24)):
    _, _, _, c, _ = _extract_ohlcv(candles)
    mas = [_sma_series(c, p) for p in periods]
    out = []
    for vals in zip(*mas):
        if any(x is None for x in vals):
            out.append(None)
        else:
            out.append(round4(sum(vals) / len(vals)))
    return out


def boll(candles, period=20, width=2.0):
    _validate_period(period)
    if not finite(width) or width <= 0 or width > 10:
        raise ValueError("invalid_boll_width")
    _, _, _, c, _ = _extract_ohlcv(candles)
    mid = _sma_series(c, period)
    sd = _std_series(c, period, ddof=0)
    upper, lower, bbw, pct_b = [], [], [], []
    for price, m, s in zip(c, mid, sd):
        if m is None or s is None:
            upper.append(None)
            lower.append(None)
            bbw.append(None)
            pct_b.append(None)
        else:
            u = m + width * s
            lo = m - width * s
            upper.append(round4(u))
            lower.append(round4(lo))
            bbw.append(round4((u - lo) / m * 100) if m != 0 else None)
            pct_b.append(round4((price - lo) / (u - lo)) if u != lo else 0.5)
    return {"upper": upper, "middle": mid, "lower": lower, "bandwidth": bbw, "percentB": pct_b}


def keltner_channel(candles, period=20, mult=2.0):
    _validate_period(period)
    _, _, _, c, _ = _extract_ohlcv(candles)
    mid = _ema_series(c, period)
    atr_res = atr(candles, period)["atr"]
    upper = [round4(m + mult * a) if m is not None and a is not None else None for m, a in zip(mid, atr_res)]
    lower = [round4(m - mult * a) if m is not None and a is not None else None for m, a in zip(mid, atr_res)]
    return {"upper": upper, "middle": mid, "lower": lower}


def donchian_channel(candles, period=20):
    _validate_period(period)
    _, h, l, _, _ = _extract_ohlcv(candles)
    n = len(h)
    upper, lower, mid = [None] * n, [None] * n, [None] * n
    for i in range(period - 1, n):
        hi = max(h[i - period + 1 : i + 1])
        lo = min(l[i - period + 1 : i + 1])
        upper[i] = round4(hi)
        lower[i] = round4(lo)
        mid[i] = round4((hi + lo) / 2.0)
    return {"upper": upper, "middle": mid, "lower": lower}


def envelope(candles, period=10, upper_pct=11.0, lower_pct=9.0):
    _validate_period(period)
    _, _, _, c, _ = _extract_ohlcv(candles)
    ma = _sma_series(c, period)
    upper = [round4(m * (1 + upper_pct / 100.0)) if m is not None else None for m in ma]
    lower = [round4(m * (1 - lower_pct / 100.0)) if m is not None else None for m in ma]
    mid = [round4((u + lo) / 2.0) if u is not None and lo is not None else None for u, lo in zip(upper, lower)]
    return {"upper": upper, "middle": mid, "lower": lower}


def parabolic_sar(candles, step=0.02, max_step=0.2):
    _, h, l, c, _ = _extract_ohlcv(candles)
    n = len(c)
    if n < 2:
        return {"sar": [None] * n, "trend": [None] * n}
    sar = [None] * n
    trend = [None] * n
    bull = c[1] >= c[0]
    af = step
    ep = h[0] if bull else l[0]
    cur_sar = l[0] if bull else h[0]
    sar[0] = round4(cur_sar)
    trend[0] = 1 if bull else -1
    for i in range(1, n):
        cur_sar = cur_sar + af * (ep - cur_sar)
        if bull:
            cur_sar = min(cur_sar, l[i - 1], l[i - 2] if i >= 2 else l[i - 1])
            if l[i] < cur_sar:
                bull = False
                cur_sar = ep
                ep = l[i]
                af = step
            else:
                if h[i] > ep:
                    ep = h[i]
                    af = min(max_step, af + step)
        else:
            cur_sar = max(cur_sar, h[i - 1], h[i - 2] if i >= 2 else h[i - 1])
            if h[i] > cur_sar:
                bull = True
                cur_sar = ep
                ep = h[i]
                af = step
            else:
                if l[i] < ep:
                    ep = l[i]
                    af = min(max_step, af + step)
        sar[i] = round4(cur_sar)
        trend[i] = 1 if bull else -1
    return {"sar": sar, "trend": trend}


def ichimoku(candles, tenkan_period=9, kijun_period=26, senkou_b_period=52):
    _validate_period(tenkan_period)
    _validate_period(kijun_period)
    _validate_period(senkou_b_period)
    _, h, l, c, _ = _extract_ohlcv(candles)
    n = len(c)

    def mid_hl(p):
        out = [None] * n
        for i in range(p - 1, n):
            out[i] = round4((max(h[i - p + 1 : i + 1]) + min(l[i - p + 1 : i + 1])) / 2.0)
        return out

    tenkan = mid_hl(tenkan_period)
    kijun = mid_hl(kijun_period)
    senkou_a = [
        round4((t + k) / 2.0) if t is not None and k is not None else None
        for t, k in zip(tenkan, kijun)
    ]
    senkou_b = mid_hl(senkou_b_period)
    chikou = [round4(c[i + kijun_period]) if i + kijun_period < n else None for i in range(n)]
    return {"tenkan": tenkan, "kijun": kijun, "senkouA": senkou_a, "senkouB": senkou_b, "chikou": chikou}


def alligator(candles, jaw=13, teeth=8, lips=5):
    _, h, l, _, _ = _extract_ohlcv(candles)
    med = [(hi + lo) / 2.0 for hi, lo in zip(h, l)]
    j = _rma_series(med, jaw)
    t = _rma_series(med, teeth)
    li = _rma_series(med, lips)
    shift = lambda arr, s: ([None] * min(s, len(arr)) + arr[:-s]) if s > 0 and len(arr) > s else [None] * len(arr)
    return {"jaw": shift(j, 8), "teeth": shift(t, 5), "lips": shift(li, 3)}


def vwap(candles):
    _, h, l, c, v = _extract_ohlcv(candles)
    out = []
    cum_pv = 0.0
    cum_v = 0.0
    for hi, lo, cl, vol in zip(h, l, c, v):
        tp = (hi + lo + cl) / 3.0
        cum_pv += tp * vol
        cum_v += vol
        out.append(round4(cum_pv / cum_v) if cum_v > 0 else round4(tp))
    return out


def td_sequential_nine(candles):
    """Moomoo NINE indicator (TD Sequential 9-count up/down setup)."""
    _, _, _, c, _ = _extract_ohlcv(candles)
    n = len(c)
    up = [0] * n
    down = [0] * n
    for i in range(4, n):
        if c[i] > c[i - 4]:
            up[i] = up[i - 1] + 1 if up[i - 1] < 9 else 1
            down[i] = 0
        elif c[i] < c[i - 4]:
            down[i] = down[i - 1] + 1 if down[i - 1] < 9 else 1
            up[i] = 0
    return {"upCount": up, "downCount": down}


# ── Momentum & Oscillators ───────────────────────────────────────────────────

def kdj(candles, n_period=9, m1=3, m2=3):
    _validate_period(n_period)
    _validate_period(m1)
    _validate_period(m2)
    _, h, l, c, _ = _extract_ohlcv(candles)
    n = len(c)
    k_vals, d_vals, j_vals = [None] * n, [None] * n, [None] * n
    k_prev, d_prev = 50.0, 50.0
    for i in range(n_period - 1, n):
        hh = max(h[i - n_period + 1 : i + 1])
        ll = min(l[i - n_period + 1 : i + 1])
        rsv = 50.0 if hh == ll else (c[i] - ll) / (hh - ll) * 100.0
        k_prev = (k_prev * (m1 - 1) + rsv) / m1
        d_prev = (d_prev * (m2 - 1) + k_prev) / m2
        j_val = 3.0 * k_prev - 2.0 * d_prev
        k_vals[i] = round4(k_prev)
        d_vals[i] = round4(d_prev)
        j_vals[i] = round4(j_val)
    return {"k": k_vals, "d": d_vals, "j": j_vals}


def stoch_rsi(candles, rsi_period=14, stoch_period=14, k_smooth=3, d_smooth=3):
    r = base_ind.rsi(candles, rsi_period)
    n = len(r)
    raw_k = [None] * n
    for i in range(stoch_period - 1, n):
        window = r[i - stoch_period + 1 : i + 1]
        if any(x is None for x in window):
            continue
        hi, lo = max(window), min(window)
        raw_k[i] = round4(50.0 if hi == lo else (r[i] - lo) / (hi - lo) * 100.0)
    k_line = _sma_series(raw_k, k_smooth)
    d_line = _sma_series(k_line, d_smooth)
    return {"k": k_line, "d": d_line}


def cci(candles, period=14):
    _validate_period(period)
    _, h, l, c, _ = _extract_ohlcv(candles)
    tp = [(hi + lo + cl) / 3.0 for hi, lo, cl in zip(h, l, c)]
    n = len(tp)
    out = [None] * n
    for i in range(period - 1, n):
        win = tp[i - period + 1 : i + 1]
        mean = sum(win) / period
        mad = sum(abs(x - mean) for x in win) / period
        out[i] = round4(0.0 if mad == 0 else (tp[i] - mean) / (0.015 * mad))
    return out


def williams_r(candles, period=14):
    _validate_period(period)
    _, h, l, c, _ = _extract_ohlcv(candles)
    n = len(c)
    out = [None] * n
    for i in range(period - 1, n):
        hh = max(h[i - period + 1 : i + 1])
        ll = min(l[i - period + 1 : i + 1])
        out[i] = round4(-50.0 if hh == ll else -100.0 * (hh - c[i]) / (hh - ll))
    return out


def atr(candles, period=14):
    _validate_period(period)
    _, h, l, c, _ = _extract_ohlcv(candles)
    n = len(c)
    tr = [None] * n
    for i in range(n):
        if i == 0:
            tr[i] = round4(h[i] - l[i])
        else:
            tr[i] = round4(max(h[i] - l[i], abs(h[i] - c[i - 1]), abs(l[i] - c[i - 1])))
    atr_line = _rma_series(tr, period)
    return {"tr": tr, "atr": atr_line}


def dmi(candles, period=14, adx_period=14):
    _validate_period(period)
    _validate_period(adx_period)
    _, h, l, c, _ = _extract_ohlcv(candles)
    n = len(c)
    tr = [None] * n
    plus_dm = [None] * n
    minus_dm = [None] * n
    for i in range(1, n):
        up = h[i] - h[i - 1]
        dn = l[i - 1] - l[i]
        plus_dm[i] = up if up > dn and up > 0 else 0.0
        minus_dm[i] = dn if dn > up and dn > 0 else 0.0
        tr[i] = max(h[i] - l[i], abs(h[i] - c[i - 1]), abs(l[i] - c[i - 1]))
    sm_tr = _rma_series(tr, period)
    sm_plus = _rma_series(plus_dm, period)
    sm_minus = _rma_series(minus_dm, period)
    pdi, mdi, dx = [None] * n, [None] * n, [None] * n
    for i in range(n):
        if sm_tr[i] is not None and sm_tr[i] > 0:
            p = 100.0 * sm_plus[i] / sm_tr[i]
            m = 100.0 * sm_minus[i] / sm_tr[i]
            pdi[i] = round4(p)
            mdi[i] = round4(m)
            dx[i] = round4(100.0 * abs(p - m) / (p + m)) if (p + m) > 0 else 0.0
    adx = _rma_series(dx, adx_period)
    adxr = [
        round4((adx[i] + adx[i - adx_period]) / 2.0)
        if i >= adx_period and adx[i] is not None and adx[i - adx_period] is not None
        else None
        for i in range(n)
    ]
    return {"pdi": pdi, "mdi": mdi, "adx": adx, "adxr": adxr}


def roc(candles, period=12):
    _validate_period(period)
    _, _, _, c, _ = _extract_ohlcv(candles)
    return [
        round4((c[i] - c[i - period]) / c[i - period] * 100.0) if i >= period and c[i - period] != 0 else None
        for i in range(len(c))
    ]


def mtm(candles, period=12, ma_period=6):
    _validate_period(period)
    _, _, _, c, _ = _extract_ohlcv(candles)
    line = [round4(c[i] - c[i - period]) if i >= period else None for i in range(len(c))]
    return {"mtm": line, "mtmma": _sma_series(line, ma_period)}


def trix(candles, period=12, signal_period=9):
    _validate_period(period)
    _, _, _, c, _ = _extract_ohlcv(candles)
    e1 = _ema_series(c, period)
    e2 = _ema_series(e1, period)
    e3 = _ema_series(e2, period)
    n = len(c)
    t_line = [
        round4((e3[i] - e3[i - 1]) / e3[i - 1] * 100.0)
        if i > 0 and e3[i] is not None and e3[i - 1] is not None and e3[i - 1] != 0
        else None
        for i in range(n)
    ]
    return {"trix": t_line, "trma": _sma_series(t_line, signal_period)}


def bias(candles, periods=(6, 12, 24)):
    _, _, _, c, _ = _extract_ohlcv(candles)
    result = {}
    for idx, p in enumerate(periods, start=1):
        ma = _sma_series(c, p)
        result[f"bias{idx}"] = [
            round4((price - m) / m * 100.0) if m is not None and m != 0 else None
            for price, m in zip(c, ma)
        ]
    return result


def aroon(candles, period=25):
    _validate_period(period)
    _, h, l, _, _ = _extract_ohlcv(candles)
    n = len(h)
    up, dn, osc = [None] * n, [None] * n, [None] * n
    for i in range(period, n):
        hw = h[i - period : i + 1]
        lw = l[i - period : i + 1]
        bars_since_high = period - max(range(len(hw)), key=lambda idx: hw[idx])
        bars_since_low = period - min(range(len(lw)), key=lambda idx: lw[idx])
        u = (period - bars_since_high) / period * 100.0
        d = (period - bars_since_low) / period * 100.0
        up[i] = round4(u)
        dn[i] = round4(d)
        osc[i] = round4(u - d)
    return {"up": up, "down": dn, "oscillator": osc}


def psy(candles, period=12, ma_period=6):
    _validate_period(period)
    _, _, _, c, _ = _extract_ohlcv(candles)
    n = len(c)
    line = [None] * n
    for i in range(period, n):
        up_days = sum(1 for j in range(i - period + 1, i + 1) if c[j] > c[j - 1])
        line[i] = round4(up_days / period * 100.0)
    return {"psy": line, "psyma": _sma_series(line, ma_period)}


def bop(candles):
    o, h, l, c, _ = _extract_ohlcv(candles)
    return [round4((cl - op) / (hi - lo)) if hi != lo else 0.0 for op, hi, lo, cl in zip(o, h, l, c)]


def cmo(candles, period=14):
    _validate_period(period)
    _, _, _, c, _ = _extract_ohlcv(candles)
    n = len(c)
    out = [None] * n
    for i in range(period, n):
        ups = sum(max(c[j] - c[j - 1], 0.0) for j in range(i - period + 1, i + 1))
        dns = sum(max(c[j - 1] - c[j], 0.0) for j in range(i - period + 1, i + 1))
        out[i] = round4(0.0 if (ups + dns) == 0 else (ups - dns) / (ups + dns) * 100.0)
    return out


def choppiness_index(candles, period=14):
    _validate_period(period, lo=2)
    _, h, l, _, _ = _extract_ohlcv(candles)
    tr = atr(candles, period)["tr"]
    n = len(h)
    out = [None] * n
    denom = math.log10(period)
    for i in range(period - 1, n):
        tr_sum = sum(x for x in tr[i - period + 1 : i + 1] if x is not None)
        hi = max(h[i - period + 1 : i + 1])
        lo = min(l[i - period + 1 : i + 1])
        if hi > lo and tr_sum > 0:
            out[i] = round4(100.0 * math.log10(tr_sum / (hi - lo)) / denom)
    return out


def tsi(candles, long_period=25, short_period=13, signal_period=7):
    _, _, _, c, _ = _extract_ohlcv(candles)
    n = len(c)
    pc = [None] + [c[i] - c[i - 1] for i in range(1, n)]
    apc = [None] + [abs(c[i] - c[i - 1]) for i in range(1, n)]
    pcds = _ema_series(_ema_series(pc, long_period), short_period)
    apcds = _ema_series(_ema_series(apc, long_period), short_period)
    line = [
        round4(p / a * 100.0) if p is not None and a is not None and a != 0 else None
        for p, a in zip(pcds, apcds)
    ]
    return {"tsi": line, "signal": _ema_series(line, signal_period)}


def awesome_oscillator(candles, fast=5, slow=34):
    _, h, l, _, _ = _extract_ohlcv(candles)
    med = [(hi + lo) / 2.0 for hi, lo in zip(h, l)]
    mf = _sma_series(med, fast)
    ms = _sma_series(med, slow)
    return [round4(a - b) if a is not None and b is not None else None for a, b in zip(mf, ms)]


# ── Volume & Volatility ──────────────────────────────────────────────────────

def obv(candles):
    _, _, _, c, v = _extract_ohlcv(candles)
    n = len(c)
    if n == 0:
        return []
    out = [0.0] * n
    for i in range(1, n):
        if c[i] > c[i - 1]:
            out[i] = out[i - 1] + v[i]
        elif c[i] < c[i - 1]:
            out[i] = out[i - 1] - v[i]
        else:
            out[i] = out[i - 1]
    return [round4(x) for x in out]


def mfi(candles, period=14):
    _validate_period(period)
    _, h, l, c, v = _extract_ohlcv(candles)
    tp = [(hi + lo + cl) / 3.0 for hi, lo, cl in zip(h, l, c)]
    n = len(c)
    out = [None] * n
    for i in range(period, n):
        pos, neg = 0.0, 0.0
        for j in range(i - period + 1, i + 1):
            rmf = tp[j] * v[j]
            if tp[j] > tp[j - 1]:
                pos += rmf
            elif tp[j] < tp[j - 1]:
                neg += rmf
        if pos + neg == 0:
            out[i] = 50.0
        elif neg == 0:
            out[i] = 100.0
        else:
            out[i] = round4(100.0 - 100.0 / (1.0 + pos / neg))
    return out


def vr(candles, period=26):
    _validate_period(period)
    _, _, _, c, v = _extract_ohlcv(candles)
    n = len(c)
    out = [None] * n
    for i in range(period, n):
        th = sum(v[j] for j in range(i - period + 1, i + 1) if c[j] > c[j - 1])
        tl = sum(v[j] for j in range(i - period + 1, i + 1) if c[j] < c[j - 1])
        tq = sum(v[j] for j in range(i - period + 1, i + 1) if c[j] == c[j - 1])
        denom = tl + 0.5 * tq
        out[i] = round4((th + 0.5 * tq) / denom * 100.0) if denom > 0 else None
    return out


def rvol(candles, period=20):
    _validate_period(period)
    _, _, _, _, v = _extract_ohlcv(candles)
    n = len(v)
    out = [None] * n
    for i in range(period, n):
        avg = sum(v[i - period : i]) / period
        out[i] = round4(v[i] / avg) if avg > 0 else None
    return out


def emv(candles, period=14, ma_period=9):
    _validate_period(period)
    _, h, l, _, v = _extract_ohlcv(candles)
    n = len(h)
    raw = [None] * n
    for i in range(1, n):
        if v[i] <= 0 or h[i] <= l[i]:
            raw[i] = 0.0
            continue
        dm = ((h[i] + l[i]) / 2.0) - ((h[i - 1] + l[i - 1]) / 2.0)
        box = (v[i] / 1e6) / (h[i] - l[i])
        raw[i] = round4(dm / box) if box != 0 else 0.0
    line = _sma_series(raw, period)
    return {"emv": line, "maemv": _sma_series(line, ma_period)}


def wvad(candles, period=24):
    _validate_period(period)
    o, h, l, c, v = _extract_ohlcv(candles)
    raw = [((cl - op) / (hi - lo) * vol) if hi != lo else 0.0 for op, hi, lo, cl, vol in zip(o, h, l, c, v)]
    n = len(raw)
    return [round4(sum(raw[i - period + 1 : i + 1])) if i >= period - 1 else None for i in range(n)]


def vosc(candles, fast=12, slow=26):
    _, _, _, _, v = _extract_ohlcv(candles)
    mf = _sma_series(v, fast)
    ms = _sma_series(v, slow)
    return [round4((a - b) / a * 100.0) if a is not None and b is not None and a > 0 else None for a, b in zip(mf, ms)]


def historical_volatility(candles, period=20, trading_days=252):
    _validate_period(period, lo=2)
    _, _, _, c, _ = _extract_ohlcv(candles)
    n = len(c)
    log_rets = [None] + [math.log(c[i] / c[i - 1]) if c[i] > 0 and c[i - 1] > 0 else None for i in range(1, n)]
    sd = _std_series(log_rets, period, ddof=1)
    scale = math.sqrt(trading_days) * 100.0
    return [round4(x * scale) if x is not None else None for x in sd]


SUPPORTED_INDICATORS = (
    "SMA", "EMA", "WMA", "DEMA", "TEMA", "HMA", "VWMA", "BBI",
    "BOLL", "KC", "DC", "ENE", "SAR", "IC", "ALLIGAT", "VWAP", "NINE",
    "RSI", "MACD", "KDJ", "STOCHRSI", "CCI", "WMSR", "DMI",
    "ROC", "MTM", "TRIX", "BIAS", "AROON", "PSY", "BOP", "CMO", "CHOP", "TSI", "AO",
    "ATR", "OBV", "MFI", "VR", "RVOL", "EMV", "WVAD", "VOSC", "VOLAT",
)


def compute_indicator(candles, indicator_type, params=None):
    params = params or {}
    t = str(indicator_type or "").upper()
    if t == "SMA": return base_ind.sma(candles, int(params.get("period", 20)))
    if t == "EMA": return base_ind.ema(candles, int(params.get("period", 20)))
    if t == "WMA": return wma(candles, int(params.get("period", 20)))
    if t == "DEMA": return dema(candles, int(params.get("period", 20)))
    if t == "TEMA": return tema(candles, int(params.get("period", 20)))
    if t == "HMA": return hma(candles, int(params.get("period", 20)))
    if t == "VWMA": return vwma(candles, int(params.get("period", 20)))
    if t == "BBI": return bbi(candles)
    if t == "BOLL": return boll(candles, int(params.get("period", 20)), float(params.get("width", 2.0)))
    if t == "KC": return keltner_channel(candles, int(params.get("period", 20)), float(params.get("mult", 2.0)))
    if t == "DC": return donchian_channel(candles, int(params.get("period", 20)))
    if t == "ENE": return envelope(candles, int(params.get("period", 10)))
    if t == "SAR": return parabolic_sar(candles, float(params.get("step", 0.02)), float(params.get("maxStep", 0.2)))
    if t == "IC": return ichimoku(candles, int(params.get("tenkan", 9)), int(params.get("kijun", 26)), int(params.get("senkouB", 52)))
    if t == "ALLIGAT": return alligator(candles)
    if t == "VWAP": return vwap(candles)
    if t == "NINE": return td_sequential_nine(candles)
    if t == "RSI": return base_ind.rsi(candles, int(params.get("period", 14)))
    if t == "MACD": return base_ind.macd(candles, int(params.get("fast", 12)), int(params.get("slow", 26)), int(params.get("signal", 9)))
    if t == "KDJ": return kdj(candles, int(params.get("period", 9)), int(params.get("m1", 3)), int(params.get("m2", 3)))
    if t == "STOCHRSI": return stoch_rsi(candles, int(params.get("period", 14)), int(params.get("stochPeriod", 14)))
    if t == "CCI": return cci(candles, int(params.get("period", 14)))
    if t == "WMSR": return williams_r(candles, int(params.get("period", 14)))
    if t == "DMI": return dmi(candles, int(params.get("period", 14)), int(params.get("adxPeriod", 14)))
    if t == "ROC": return roc(candles, int(params.get("period", 12)))
    if t == "MTM": return mtm(candles, int(params.get("period", 12)), int(params.get("signal", 6)))
    if t == "TRIX": return trix(candles, int(params.get("period", 12)), int(params.get("signal", 9)))
    if t == "BIAS": return bias(candles)
    if t == "AROON": return aroon(candles, int(params.get("period", 25)))
    if t == "PSY": return psy(candles, int(params.get("period", 12)), int(params.get("signal", 6)))
    if t == "BOP": return bop(candles)
    if t == "CMO": return cmo(candles, int(params.get("period", 14)))
    if t == "CHOP": return choppiness_index(candles, int(params.get("period", 14)))
    if t == "TSI": return tsi(candles, int(params.get("slow", 25)), int(params.get("fast", 13)), int(params.get("signal", 7)))
    if t == "AO": return awesome_oscillator(candles, int(params.get("fast", 5)), int(params.get("slow", 34)))
    if t == "ATR": return atr(candles, int(params.get("period", 14)))
    if t == "OBV": return obv(candles)
    if t == "MFI": return mfi(candles, int(params.get("period", 14)))
    if t == "VR": return vr(candles, int(params.get("period", 26)))
    if t == "RVOL": return rvol(candles, int(params.get("period", 20)))
    if t == "EMV": return emv(candles, int(params.get("period", 14)), int(params.get("signal", 9)))
    if t == "WVAD": return wvad(candles, int(params.get("period", 24)))
    if t == "VOSC": return vosc(candles, int(params.get("fast", 12)), int(params.get("slow", 26)))
    if t == "VOLAT": return historical_volatility(candles, int(params.get("period", 20)))
    raise ValueError(f"unsupported_indicator:{t}")
