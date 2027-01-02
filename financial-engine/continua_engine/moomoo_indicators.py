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


_isfinite = math.isfinite
_sqrt = math.sqrt
_NUM_TYPES = (int, float)


def _is_num(x):
    return type(x) in _NUM_TYPES and _isfinite(x)


def _extract_ohlcv(candles):
    if not isinstance(candles, list) or len(candles) > 50000:
        raise ValueError("invalid_candle_count")
    isfinite = _isfinite
    num_types = _NUM_TYPES
    n = len(candles)
    o = [0.0] * n
    h = [0.0] * n
    l = [0.0] * n
    c = [0.0] * n
    v = [0.0] * n
    for i, bar in enumerate(candles):
        close = bar.get("close")
        if type(close) not in num_types or not isfinite(close):
            raise ValueError("invalid_candle_close")
        cf = float(close)
        raw_o = bar.get("open")
        op = float(raw_o) if type(raw_o) in num_types and isfinite(raw_o) else cf
        raw_h = bar.get("high")
        hi = float(raw_h) if type(raw_h) in num_types and isfinite(raw_h) else (op if op > cf else cf)
        raw_l = bar.get("low")
        lo = float(raw_l) if type(raw_l) in num_types and isfinite(raw_l) else (op if op < cf else cf)
        raw_v = bar.get("volume")
        vol = float(raw_v) if type(raw_v) in num_types and isfinite(raw_v) and raw_v >= 0 else 0.0
        o[i] = op
        h[i] = hi
        l[i] = lo
        c[i] = cf
        v[i] = vol
    return o, h, l, c, v


def _sma_series(values, period):
    _validate_period(period)
    n = len(values)
    out = [None] * n
    if n < period:
        return out
    isfinite = _isfinite
    num_types = _NUM_TYPES
    running = 0.0
    valid = 0
    inv_p = 1.0 / period
    for i, x in enumerate(values):
        if x is not None and type(x) in num_types and isfinite(x):
            running += x
            valid += 1
        else:
            running = 0.0
            valid = 0
            continue
        if valid > period:
            running -= values[i - period]
            valid = period
        if valid == period:
            # Periodic resync eliminates floating drift on very long series
            if (i & 63) == 0:
                running = sum(values[i - period + 1 : i + 1])
            out[i] = round(running * inv_p, 4)
    return out


def _ema_series(values, period):
    _validate_period(period)
    n = len(values)
    out = [None] * n
    if n < period:
        return out
    isfinite = _isfinite
    num_types = _NUM_TYPES
    k = 2.0 / (period + 1)
    one_minus_k = 1.0 - k
    run_sum = 0.0
    run_len = 0
    start_idx = -1
    for i, val in enumerate(values):
        if val is not None and type(val) in num_types and isfinite(val):
            run_sum += val
            run_len += 1
            if run_len == period:
                start_idx = i
                break
        else:
            run_sum = 0.0
            run_len = 0
    if start_idx < 0:
        return out
    prev = run_sum / period
    out[start_idx] = round(prev, 4)
    for i in range(start_idx + 1, n):
        val = values[i]
        if val is None or type(val) not in num_types or not isfinite(val):
            out[i] = None
            continue
        prev = val * k + prev * one_minus_k
        out[i] = round(prev, 4)
    return out


def _rma_series(values, period):
    """Wilder's RMA / MyLang SMA(X, N, 1)."""
    _validate_period(period)
    n = len(values)
    out = [None] * n
    if n < period:
        return out
    isfinite = _isfinite
    num_types = _NUM_TYPES
    run_sum = 0.0
    run_len = 0
    start_idx = -1
    for i, val in enumerate(values):
        if val is not None and type(val) in num_types and isfinite(val):
            run_sum += val
            run_len += 1
            if run_len == period:
                start_idx = i
                break
        else:
            run_sum = 0.0
            run_len = 0
    if start_idx < 0:
        return out
    prev = run_sum / period
    out[start_idx] = round(prev, 4)
    p_minus_1 = period - 1
    inv_p = 1.0 / period
    for i in range(start_idx + 1, n):
        val = values[i]
        if val is None or type(val) not in num_types or not isfinite(val):
            continue
        prev = (prev * p_minus_1 + val) * inv_p
        out[i] = round(prev, 4)
    return out


def _wma_series(values, period):
    _validate_period(period)
    n = len(values)
    out = [None] * n
    if n < period:
        return out
    isfinite = _isfinite
    num_types = _NUM_TYPES
    inv_denom = 2.0 / (period * (period + 1))
    win_sum = 0.0
    weighted = 0.0
    valid = 0
    for i, x in enumerate(values):
        if x is not None and type(x) in num_types and isfinite(x):
            if valid < period:
                valid += 1
                win_sum += x
                weighted += valid * x
            else:
                old = values[i - period]
                weighted = weighted - win_sum + period * x
                win_sum = win_sum - old + x
                if (i & 63) == 0:
                    w = values[i - period + 1 : i + 1]
                    win_sum = sum(w)
                    weighted = sum(val * (idx + 1) for idx, val in enumerate(w))
            if valid == period:
                out[i] = round(weighted * inv_denom, 4)
        else:
            win_sum = 0.0
            weighted = 0.0
            valid = 0
    return out


def _std_series(values, period, *, ddof=0):
    _validate_period(period)
    denom = period - ddof
    n = len(values)
    out = [None] * n
    if denom <= 0 or n < period:
        return out
    isfinite = _isfinite
    num_types = _NUM_TYPES
    sqrt = _sqrt
    inv_p = 1.0 / period
    inv_d = 1.0 / denom
    # Shift by anchor value to avoid catastrophic cancellation in running sum of squares
    s1 = 0.0
    s2 = 0.0
    anchor = 0.0
    valid = 0
    for i, x in enumerate(values):
        if x is not None and type(x) in num_types and isfinite(x):
            if valid == 0:
                anchor = x
                s1 = 0.0
                s2 = 0.0
                valid = 1
            elif valid < period:
                d = x - anchor
                s1 += d
                s2 += d * d
                valid += 1
            else:
                d_new = x - anchor
                d_old = values[i - period] - anchor
                s1 += d_new - d_old
                s2 += d_new * d_new - d_old * d_old
                if (i & 63) == 0:
                    anchor = x
                    s1 = 0.0
                    s2 = 0.0
                    for j in range(i - period + 1, i + 1):
                        dj = values[j] - anchor
                        s1 += dj
                        s2 += dj * dj
            if valid == period:
                var = (s2 - s1 * s1 * inv_p) * inv_d
                out[i] = round(sqrt(var if var > 0.0 else 0.0), 4)
        else:
            s1 = 0.0
            s2 = 0.0
            valid = 0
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


def _boll_c(c, period=20, width=2.0):
    mid = _sma_series(c, period)
    sd = _std_series(c, period, ddof=0)
    n = len(c)
    upper = [None] * n
    lower = [None] * n
    bbw = [None] * n
    pct_b = [None] * n
    for i in range(n):
        m = mid[i]
        s = sd[i]
        if m is not None and s is not None:
            u = m + width * s
            lo = m - width * s
            upper[i] = round(u, 4)
            lower[i] = round(lo, 4)
            bbw[i] = round((u - lo) / m * 100.0, 4) if m != 0 else None
            pct_b[i] = round((c[i] - lo) / (u - lo), 4) if u != lo else 0.5
    return {"upper": upper, "middle": mid, "lower": lower, "bandwidth": bbw, "percentB": pct_b}


def boll(candles, period=20, width=2.0):
    _validate_period(period)
    if not finite(width) or width <= 0 or width > 10:
        raise ValueError("invalid_boll_width")
    _, _, _, c, _ = _extract_ohlcv(candles)
    return _boll_c(c, period, width)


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


def _td_nine_c(c):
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


def td_sequential_nine(candles):
    """Moomoo NINE indicator (TD Sequential 9-count up/down setup)."""
    _, _, _, c, _ = _extract_ohlcv(candles)
    return _td_nine_c(c)


# ── Momentum & Oscillators ───────────────────────────────────────────────────

def _kdj_hlc(h, l, c, n_period=9, m1=3, m2=3):
    n = len(c)
    k_vals, d_vals, j_vals = [None] * n, [None] * n, [None] * n
    k_prev, d_prev = 50.0, 50.0
    m1_minus = m1 - 1
    m2_minus = m2 - 1
    inv_m1 = 1.0 / m1
    inv_m2 = 1.0 / m2
    for i in range(n_period - 1, n):
        hh = max(h[i - n_period + 1 : i + 1])
        ll = min(l[i - n_period + 1 : i + 1])
        rsv = 50.0 if hh == ll else (c[i] - ll) / (hh - ll) * 100.0
        k_prev = (k_prev * m1_minus + rsv) * inv_m1
        d_prev = (d_prev * m2_minus + k_prev) * inv_m2
        k_vals[i] = round(k_prev, 4)
        d_vals[i] = round(d_prev, 4)
        j_vals[i] = round(3.0 * k_prev - 2.0 * d_prev, 4)
    return {"k": k_vals, "d": d_vals, "j": j_vals}


def kdj(candles, n_period=9, m1=3, m2=3):
    _validate_period(n_period)
    _validate_period(m1)
    _validate_period(m2)
    _, h, l, c, _ = _extract_ohlcv(candles)
    return _kdj_hlc(h, l, c, n_period, m1, m2)


def stoch_rsi(candles, rsi_period=14, stoch_period=14, k_smooth=3, d_smooth=3):
    r = base_ind.rsi(candles, rsi_period)
    n = len(r)
    raw_k = [None] * n
    for i in range(stoch_period - 1, n):
        window = r[i - stoch_period + 1 : i + 1]
        if any(x is None for x in window):
            continue
        hi, lo = max(window), min(window)
        raw_k[i] = round(50.0 if hi == lo else (r[i] - lo) / (hi - lo) * 100.0, 4)
    k_line = _sma_series(raw_k, k_smooth)
    d_line = _sma_series(k_line, d_smooth)
    return {"k": k_line, "d": d_line}


def _cci_hlc(h, l, c, period=14):
    n = len(c)
    tp = [(h[i] + l[i] + c[i]) / 3.0 for i in range(n)]
    out = [None] * n
    if n < period:
        return out
    inv_p = 1.0 / period
    running = sum(tp[:period])
    for i in range(period - 1, n):
        if i >= period:
            running += tp[i] - tp[i - period]
        mean = running * inv_p
        mad_sum = 0.0
        for j in range(i - period + 1, i + 1):
            d = tp[j] - mean
            mad_sum += d if d >= 0.0 else -d
        mad = mad_sum * inv_p
        out[i] = 0.0 if mad == 0 else round((tp[i] - mean) / (0.015 * mad), 4)
    return out


def cci(candles, period=14):
    _validate_period(period)
    _, h, l, c, _ = _extract_ohlcv(candles)
    return _cci_hlc(h, l, c, period)


def _williams_r_hlc(h, l, c, period=14):
    n = len(c)
    out = [None] * n
    for i in range(period - 1, n):
        hh = max(h[i - period + 1 : i + 1])
        ll = min(l[i - period + 1 : i + 1])
        out[i] = -50.0 if hh == ll else round(-100.0 * (hh - c[i]) / (hh - ll), 4)
    return out


def williams_r(candles, period=14):
    _validate_period(period)
    _, h, l, c, _ = _extract_ohlcv(candles)
    return _williams_r_hlc(h, l, c, period)


def atr(candles, period=14):
    _validate_period(period)
    _, h, l, c, _ = _extract_ohlcv(candles)
    n = len(c)
    tr = [None] * n
    for i in range(n):
        if i == 0:
            tr[i] = round(h[i] - l[i], 4)
        else:
            tr[i] = round(max(h[i] - l[i], abs(h[i] - c[i - 1]), abs(l[i] - c[i - 1])), 4)
    atr_line = _rma_series(tr, period)
    return {"tr": tr, "atr": atr_line}


def _dmi_hlc(h, l, c, period=14, adx_period=14):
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
        st = sm_tr[i]
        if st is not None and st > 0:
            p = 100.0 * sm_plus[i] / st
            m = 100.0 * sm_minus[i] / st
            pdi[i] = round(p, 4)
            mdi[i] = round(m, 4)
            dx[i] = round(100.0 * abs(p - m) / (p + m), 4) if (p + m) > 0 else 0.0
    adx = _rma_series(dx, adx_period)
    adxr = [
        round((adx[i] + adx[i - adx_period]) * 0.5, 4)
        if i >= adx_period and adx[i] is not None and adx[i - adx_period] is not None
        else None
        for i in range(n)
    ]
    return {"pdi": pdi, "mdi": mdi, "adx": adx, "adxr": adxr}


def dmi(candles, period=14, adx_period=14):
    _validate_period(period)
    _validate_period(adx_period)
    _, h, l, c, _ = _extract_ohlcv(candles)
    return _dmi_hlc(h, l, c, period, adx_period)


def _roc_c(c, period=12):
    return [
        round((c[i] - c[i - period]) / c[i - period] * 100.0, 4) if i >= period and c[i - period] != 0 else None
        for i in range(len(c))
    ]


def roc(candles, period=12):
    _validate_period(period)
    _, _, _, c, _ = _extract_ohlcv(candles)
    return _roc_c(c, period)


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
        bars_since_high = period - max(range(len(hw)), key=lambda idx: (hw[idx], idx))
        bars_since_low = period - min(range(len(lw)), key=lambda idx: (lw[idx], -idx))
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


def _mfi_hlcv(h, l, c, v, period=14):
    n = len(c)
    out = [None] * n
    if n <= period:
        return out
    tp = [(h[i] + l[i] + c[i]) / 3.0 for i in range(n)]
    pos_arr = [0.0] * n
    neg_arr = [0.0] * n
    for i in range(1, n):
        rmf = tp[i] * v[i]
        if tp[i] > tp[i - 1]:
            pos_arr[i] = rmf
        elif tp[i] < tp[i - 1]:
            neg_arr[i] = rmf
    pos = sum(pos_arr[1 : period + 1])
    neg = sum(neg_arr[1 : period + 1])
    for i in range(period, n):
        if i > period:
            pos += pos_arr[i] - pos_arr[i - period]
            neg += neg_arr[i] - neg_arr[i - period]
        if pos + neg == 0.0:
            out[i] = 50.0
        elif neg <= 0.0:
            out[i] = 100.0
        else:
            out[i] = round(100.0 - 100.0 / (1.0 + pos / neg), 4)
    return out


def mfi(candles, period=14):
    _validate_period(period)
    _, h, l, c, v = _extract_ohlcv(candles)
    return _mfi_hlcv(h, l, c, v, period)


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


# ── Extended Moomoo .ftindex Catalog (34 additional equity indicators) ────────

def bbiboll(candles, period=11, width=6.0):
    _validate_period(period, lo=2)
    base = bbi(candles)
    sd = _std_series(base, period, ddof=0)
    upper = [round4(b + width * s) if b is not None and s is not None else None for b, s in zip(base, sd)]
    lower = [round4(b - width * s) if b is not None and s is not None else None for b, s in zip(base, sd)]
    return {"bbi": base, "upper": upper, "lower": lower}


def bbw(candles, period=20, width=2.0):
    return boll(candles, period, width)["bandwidth"]


def gmma(candles):
    _, _, _, c, _ = _extract_ohlcv(candles)
    return {
        "short3": _ema_series(c, 3),
        "short5": _ema_series(c, 5),
        "short8": _ema_series(c, 8),
        "short10": _ema_series(c, 10),
        "short12": _ema_series(c, 12),
        "short15": _ema_series(c, 15),
        "long30": _ema_series(c, 30),
        "long35": _ema_series(c, 35),
        "long40": _ema_series(c, 40),
        "long45": _ema_series(c, 45),
        "long50": _ema_series(c, 50),
        "long60": _ema_series(c, 60),
    }


def _linreg_value(window, offset=0):
    n = len(window)
    if n < 2:
        return window[-1] if window else None
    xm = (n - 1) / 2.0
    ym = sum(window) / n
    num = sum((i - xm) * (y - ym) for i, y in enumerate(window))
    den = sum((i - xm) ** 2 for i in range(n))
    slope = num / den if den != 0 else 0.0
    intercept = ym - slope * xm
    return intercept + slope * ((n - 1) + offset)


def lsma(candles, period=25):
    _validate_period(period, lo=2)
    _, _, _, c, _ = _extract_ohlcv(candles)
    n = len(c)
    return [round4(_linreg_value(c[i - period + 1 : i + 1], 0)) if i >= period - 1 else None for i in range(n)]


def tsf(candles, period=14):
    _validate_period(period, lo=2)
    _, _, _, c, _ = _extract_ohlcv(candles)
    n = len(c)
    return [round4(_linreg_value(c[i - period + 1 : i + 1], 1)) if i >= period - 1 else None for i in range(n)]


def cdp(candles):
    _, h, l, c, _ = _extract_ohlcv(candles)
    n = len(c)
    ah, nh, cdp_v, nl, al = [None] * n, [None] * n, [None] * n, [None] * n, [None] * n
    for i in range(1, n):
        pt = h[i - 1] - l[i - 1]
        mid = (h[i - 1] + l[i - 1] + 2 * c[i - 1]) / 4.0
        cdp_v[i] = round4(mid)
        ah[i] = round4(mid + pt)
        nh[i] = round4(2 * mid - l[i - 1])
        nl[i] = round4(2 * mid - h[i - 1])
        al[i] = round4(mid - pt)
    return {"cdp": cdp_v, "ah": ah, "nh": nh, "nl": nl, "al": al}


def mike(candles, period=12):
    _validate_period(period)
    _, h, l, c, _ = _extract_ohlcv(candles)
    n = len(c)
    wr, mr, sr, ws, ms, ss = [None] * n, [None] * n, [None] * n, [None] * n, [None] * n, [None] * n
    for i in range(period - 1, n):
        hh = max(h[i - period + 1 : i + 1])
        ll = min(l[i - period + 1 : i + 1])
        typ = (h[i] + l[i] + c[i]) / 3.0
        wr[i] = round4(typ + (typ - ll))
        mr[i] = round4(typ + (hh - ll))
        sr[i] = round4(2 * hh - ll)
        ws[i] = round4(typ - (hh - typ))
        ms[i] = round4(typ - (hh - ll))
        ss[i] = round4(2 * ll - hh)
    return {"wr": wr, "mr": mr, "sr": sr, "ws": ws, "ms": ms, "ss": ss}


def twap(candles):
    o, h, l, c, _ = _extract_ohlcv(candles)
    out = []
    cum = 0.0
    for idx, (op, hi, lo, cl) in enumerate(zip(o, h, l, c), start=1):
        cum += (op + hi + lo + cl) / 4.0
        out.append(round4(cum / idx))
    return out


def dma(candles, fast=10, slow=50, signal=10):
    _, _, _, c, _ = _extract_ohlcv(candles)
    mf = _sma_series(c, fast)
    ms = _sma_series(c, slow)
    dif = [round4(a - b) if a is not None and b is not None else None for a, b in zip(mf, ms)]
    ama = _sma_series(dif, signal)
    return {"dif": dif, "ama": ama}


def cr(candles, period=26):
    _validate_period(period)
    _, h, l, c, _ = _extract_ohlcv(candles)
    n = len(c)
    mid = [(h[i] + l[i] + c[i]) / 3.0 for i in range(n)]
    up = [None] + [max(0.0, h[i] - mid[i - 1]) for i in range(1, n)]
    dn = [None] + [max(0.0, mid[i - 1] - l[i]) for i in range(1, n)]
    line = [None] * n
    for i in range(period, n):
        su = sum(up[i - period + 1 : i + 1])
        sd = sum(dn[i - period + 1 : i + 1])
        line[i] = round4(su / sd * 100.0) if sd > 0 else None
    return {"cr": line, "ma1": _sma_series(line, 5), "ma2": _sma_series(line, 10), "ma3": _sma_series(line, 20)}


def adtm(candles, period=23, ma_period=8):
    _validate_period(period)
    o, h, l, _, _ = _extract_ohlcv(candles)
    n = len(o)
    dtm, dbm = [0.0] * n, [0.0] * n
    for i in range(1, n):
        if o[i] > o[i - 1]:
            dtm[i] = max(h[i] - o[i], o[i] - o[i - 1])
        elif o[i] < o[i - 1]:
            dbm[i] = max(o[i] - l[i], o[i - 1] - o[i])
    line = [None] * n
    for i in range(period, n):
        stm = sum(dtm[i - period + 1 : i + 1])
        sbm = sum(dbm[i - period + 1 : i + 1])
        if stm > sbm and stm > 0:
            line[i] = round4((stm - sbm) / stm)
        elif stm < sbm and sbm > 0:
            line[i] = round4((stm - sbm) / sbm)
        else:
            line[i] = 0.0
    return {"adtm": line, "maadtm": _sma_series(line, ma_period)}


def dpo(candles, period=20, ma_period=6):
    _validate_period(period, lo=2)
    _, _, _, c, _ = _extract_ohlcv(candles)
    ma = _sma_series(c, period)
    shift = period // 2 + 1
    n = len(c)
    line = [round4(c[i] - ma[i - shift]) if i >= shift and ma[i - shift] is not None else None for i in range(n)]
    return {"dpo": line, "madpo": _sma_series(line, ma_period)}


def arbr(candles, period=26):
    _validate_period(period)
    o, h, l, c, _ = _extract_ohlcv(candles)
    n = len(c)
    ar, br = [None] * n, [None] * n
    for i in range(period, n):
        ho = sum(max(0.0, h[j] - o[j]) for j in range(i - period + 1, i + 1))
        ol = sum(max(0.0, o[j] - l[j]) for j in range(i - period + 1, i + 1))
        ar[i] = round4(ho / ol * 100.0) if ol > 0 else None
        hc = sum(max(0.0, h[j] - c[j - 1]) for j in range(i - period + 1, i + 1))
        cl = sum(max(0.0, c[j - 1] - l[j]) for j in range(i - period + 1, i + 1))
        br[i] = round4(hc / cl * 100.0) if cl > 0 else None
    return {"ar": ar, "br": br}


def ddi(candles, period=13, smooth=30, signal=5):
    _validate_period(period)
    _, h, l, _, _ = _extract_ohlcv(candles)
    n = len(h)
    dmz, dmf = [0.0] * n, [0.0] * n
    for i in range(1, n):
        delta = max(abs(h[i] - h[i - 1]), abs(l[i] - l[i - 1]))
        if h[i] + l[i] > h[i - 1] + l[i - 1]:
            dmz[i] = delta
        elif h[i] + l[i] < h[i - 1] + l[i - 1]:
            dmf[i] = delta
    line = [None] * n
    for i in range(period, n):
        sz = sum(dmz[i - period + 1 : i + 1])
        sf = sum(dmf[i - period + 1 : i + 1])
        tot = sz + sf
        line[i] = round4((sz - sf) / tot) if tot > 0 else 0.0
    addi = _rma_series(line, max(2, smooth))
    ad = _sma_series(addi, signal)
    return {"ddi": line, "addi": addi, "ad": ad}


def priceosc(candles, fast=12, slow=26):
    _, _, _, c, _ = _extract_ohlcv(candles)
    mf = _sma_series(c, fast)
    ms = _sma_series(c, slow)
    return [round4((a - b) / a * 100.0) if a is not None and b is not None and a != 0 else None for a, b in zip(mf, ms)]


def mass_index(candles, ema_period=9, sum_period=25):
    _validate_period(ema_period)
    _validate_period(sum_period)
    _, h, l, _, _ = _extract_ohlcv(candles)
    hl = [hi - lo for hi, lo in zip(h, l)]
    e1 = _ema_series(hl, ema_period)
    e2 = _ema_series(e1, ema_period)
    ratio = [a / b if a is not None and b is not None and b != 0 else None for a, b in zip(e1, e2)]
    n = len(ratio)
    out = [None] * n
    for i in range(sum_period - 1, n):
        win = ratio[i - sum_period + 1 : i + 1]
        if any(x is None for x in win):
            continue
        out[i] = round4(sum(win))
    return out


def srmi(candles, period=9):
    _validate_period(period)
    _, _, _, c, _ = _extract_ohlcv(candles)
    out = [None] * len(c)
    for i in range(period, len(c)):
        denom = max(c[i], c[i - period])
        out[i] = round4((c[i] - c[i - period]) / denom) if denom > 0 else 0.0
    return out


def fisher_transform(candles, period=9):
    _validate_period(period)
    _, h, l, _, _ = _extract_ohlcv(candles)
    med = [(hi + lo) / 2.0 for hi, lo in zip(h, l)]
    n = len(med)
    fish, trig = [None] * n, [None] * n
    val = 0.0
    prev_f = 0.0
    for i in range(period - 1, n):
        win = med[i - period + 1 : i + 1]
        hi, lo = max(win), min(win)
        raw = 0.0 if hi == lo else 2.0 * ((med[i] - lo) / (hi - lo) - 0.5)
        val = max(-0.999, min(0.999, 0.33 * raw + 0.67 * val))
        cur_f = 0.5 * math.log((1.0 + val) / (1.0 - val)) + 0.5 * prev_f
        fish[i] = round4(cur_f)
        trig[i] = round4(prev_f) if i > period - 1 else None
        prev_f = cur_f
    return {"fisher": fish, "trigger": trig}


def elder_ray(candles, period=13):
    _validate_period(period)
    _, h, l, c, _ = _extract_ohlcv(candles)
    ema_c = _ema_series(c, period)
    bull = [round4(hi - e) if e is not None else None for hi, e in zip(h, ema_c)]
    bear = [round4(lo - e) if e is not None else None for lo, e in zip(l, ema_c)]
    return {"bullPower": bull, "bearPower": bear}


def elder_force_index(candles, period=13):
    _validate_period(period)
    _, _, _, c, v = _extract_ohlcv(candles)
    raw = [None] + [(c[i] - c[i - 1]) * v[i] for i in range(1, len(c))]
    return _ema_series(raw, period)


def elliott_wave_osc(candles, fast=5, slow=35):
    return awesome_oscillator(candles, fast, slow)


def osc(candles, period=10, ma_period=6):
    _validate_period(period)
    _, _, _, c, _ = _extract_ohlcv(candles)
    ma = _sma_series(c, period)
    line = [round4(cl - m) if m is not None else None for cl, m in zip(c, ma)]
    return {"osc": line, "maosc": _sma_series(line, ma_period)}


def rci(candles, period=9):
    _validate_period(period, lo=2)
    _, _, _, c, _ = _extract_ohlcv(candles)
    n = len(c)
    out = [None] * n
    denom = period * (period * period - 1)
    for i in range(period - 1, n):
        win = c[i - period + 1 : i + 1]
        # Rank descending (1 = highest), ties get average rank in O(p log p)
        sorted_vals = sorted(win, reverse=True)
        ranks = {}
        j = 0
        while j < period:
            val = sorted_vals[j]
            k = j + 1
            while k < period and sorted_vals[k] == val:
                k += 1
            ranks[val] = (j + 1 + k) / 2.0
            j = k
        d2 = 0.0
        for idx, price in enumerate(win):
            time_rank = period - idx
            d2 += (time_rank - ranks[price]) ** 2
        out[i] = round4((1.0 - 6.0 * d2 / denom) * 100.0)
    return out


def rmi(candles, period=14, momentum=4):
    _validate_period(period)
    _validate_period(momentum)
    _, _, _, c, _ = _extract_ohlcv(candles)
    n = len(c)
    gains = [None] * n
    losses = [None] * n
    for i in range(momentum, n):
        diff = c[i] - c[i - momentum]
        gains[i] = max(diff, 0.0)
        losses[i] = max(-diff, 0.0)
    ag = _rma_series(gains, period)
    al = _rma_series(losses, period)
    out = [None] * n
    for i in range(n):
        if ag[i] is None or al[i] is None:
            continue
        if ag[i] + al[i] == 0:
            out[i] = 50.0
        elif al[i] == 0:
            out[i] = 100.0
        else:
            out[i] = round4(100.0 - 100.0 / (1.0 + ag[i] / al[i]))
    return out


def smie(candles, long_period=20, short_period=5, signal_period=5):
    return tsi(candles, long_period, short_period, signal_period)


def squeeze(candles, period=20, bb_mult=2.0, kc_mult=1.5):
    bb = boll(candles, period, bb_mult)
    kc = keltner_channel(candles, period, kc_mult)
    _, h, l, c, _ = _extract_ohlcv(candles)
    n = len(c)
    on = [None] * n
    mom = [None] * n
    delta = [None] * n
    for i in range(period - 1, n):
        if None not in (bb["upper"][i], bb["lower"][i], kc["upper"][i], kc["lower"][i]):
            on[i] = bool(bb["lower"][i] > kc["lower"][i] and bb["upper"][i] < kc["upper"][i])
        hh = max(h[i - period + 1 : i + 1])
        ll = min(l[i - period + 1 : i + 1])
        mid_dc = (hh + ll) / 2.0
        sma_c = sum(c[i - period + 1 : i + 1]) / period
        delta[i] = c[i] - (mid_dc + sma_c) / 2.0
    for i in range(2 * period - 2, n):
        win = delta[i - period + 1 : i + 1]
        if any(x is None for x in win):
            continue
        mom[i] = round4(_linreg_value(win, 0))
    return {"squeezeOn": on, "momentum": mom}


def connors_rsi(candles, rsi_period=3, streak_period=2, rank_period=100):
    _, _, _, c, _ = _extract_ohlcv(candles)
    n = len(c)
    r3 = base_ind.rsi(candles, rsi_period)
    streak = [0.0] * n
    for i in range(1, n):
        if c[i] > c[i - 1]:
            streak[i] = streak[i - 1] + 1.0 if streak[i - 1] > 0 else 1.0
        elif c[i] < c[i - 1]:
            streak[i] = streak[i - 1] - 1.0 if streak[i - 1] < 0 else -1.0
    streak_candles = [{"close": s} for s in streak]
    sr = base_ind.rsi(streak_candles, streak_period)
    roc1 = [None] + [(c[i] - c[i - 1]) / c[i - 1] * 100.0 if c[i - 1] != 0 else 0.0 for i in range(1, n)]
    eff_rank = min(rank_period, max(5, n - 1))
    out = [None] * n
    for i in range(eff_rank, n):
        if r3[i] is None or sr[i] is None or roc1[i] is None:
            continue
        prev_rocs = [x for x in roc1[i - eff_rank : i] if x is not None]
        if not prev_rocs:
            continue
        pr = sum(1 for x in prev_rocs if x < roc1[i]) / len(prev_rocs) * 100.0
        out[i] = round4((r3[i] + sr[i] + pr) / 3.0)
    return out


def slow_kd(candles, period=9, k_smooth=3, d_smooth=3):
    res = kdj(candles, period, k_smooth, d_smooth)
    slow_k = _sma_series(res["k"], k_smooth)
    slow_d = _sma_series(slow_k, d_smooth)
    return {"k": slow_k, "d": slow_d}


def rvgi(candles, period=10):
    _validate_period(period)
    o, h, l, c, _ = _extract_ohlcv(candles)
    n = len(c)
    num, den = [None] * n, [None] * n
    for i in range(3, n):
        co = [(c[j] - o[j]) for j in range(i - 3, i + 1)]
        hl = [(h[j] - l[j]) for j in range(i - 3, i + 1)]
        num[i] = (co[3] + 2 * co[2] + 2 * co[1] + co[0]) / 6.0
        den[i] = (hl[3] + 2 * hl[2] + 2 * hl[1] + hl[0]) / 6.0
    rvi = [None] * n
    for i in range(period + 2, n):
        sn = sum(num[i - period + 1 : i + 1])
        sd = sum(den[i - period + 1 : i + 1])
        rvi[i] = round4(sn / sd) if sd != 0 else 0.0
    sig = [None] * n
    for i in range(period + 5, n):
        win = rvi[i - 3 : i + 1]
        if any(x is None for x in win):
            continue
        sig[i] = round4((win[3] + 2 * win[2] + 2 * win[1] + win[0]) / 6.0)
    return {"rvgi": rvi, "signal": sig}


def vmacd(candles, fast=12, slow=26, signal=9):
    _, _, _, _, v = _extract_ohlcv(candles)
    ef = _ema_series(v, fast)
    es = _ema_series(v, slow)
    dif = [round4(a - b) if a is not None and b is not None else None for a, b in zip(ef, es)]
    dea = _ema_series(dif, signal)
    hist = [round4(a - b) if a is not None and b is not None else None for a, b in zip(dif, dea)]
    return {"macd": dif, "signal": dea, "histogram": hist}


def vroc(candles, period=12):
    _validate_period(period)
    _, _, _, _, v = _extract_ohlcv(candles)
    return [
        round4((v[i] - v[i - period]) / v[i - period] * 100.0) if i >= period and v[i - period] > 0 else None
        for i in range(len(v))
    ]


def vrsi(candles, period=14):
    _validate_period(period)
    _, _, _, _, v = _extract_ohlcv(candles)
    return base_ind.rsi([{"close": x} for x in v], period)


def vstd(candles, period=10):
    _validate_period(period)
    _, _, _, _, v = _extract_ohlcv(candles)
    return _std_series(v, period, ddof=0)


def supertrend(candles, period=10, mult=3.0):
    """Moomoo-style SuperTrend ATR trend-following overlay (line + bullish/bearish direction)."""
    _validate_period(period)
    if not finite(mult) or mult <= 0 or mult > 20:
        raise ValueError("invalid_supertrend_mult")
    _, h, l, c, _ = _extract_ohlcv(candles)
    n = len(c)
    atr_vals = atr(candles, period)["atr"]
    upper_band = [None] * n
    lower_band = [None] * n
    st_line = [None] * n
    direction = [None] * n
    for i in range(n):
        a = atr_vals[i]
        if a is None:
            continue
        hl2 = (h[i] + l[i]) / 2.0
        basic_up = hl2 + mult * a
        basic_lo = hl2 - mult * a
        if i == 0 or upper_band[i - 1] is None:
            upper_band[i] = basic_up
            lower_band[i] = basic_lo
            direction[i] = 1 if c[i] >= hl2 else -1
            st_line[i] = round4(lower_band[i] if direction[i] == 1 else upper_band[i])
            continue
        prev_up, prev_lo, prev_dir = upper_band[i - 1], lower_band[i - 1], direction[i - 1]
        upper_band[i] = basic_up if (basic_up < prev_up or c[i - 1] > prev_up) else prev_up
        lower_band[i] = basic_lo if (basic_lo > prev_lo or c[i - 1] < prev_lo) else prev_lo
        if prev_dir == 1:
            direction[i] = -1 if c[i] < lower_band[i] else 1
        else:
            direction[i] = 1 if c[i] > upper_band[i] else -1
        st_line[i] = round4(lower_band[i] if direction[i] == 1 else upper_band[i])
    return {
        "supertrend": st_line,
        "upper": [round4(x) if x is not None else None for x in upper_band],
        "lower": [round4(x) if x is not None else None for x in lower_band],
        "direction": direction,
    }


SUPPORTED_INDICATORS = (
    "SMA", "EMA", "WMA", "DEMA", "TEMA", "HMA", "VWMA", "BBI",
    "BOLL", "BBIBOLL", "BBW", "KC", "DC", "ENE", "SAR", "SUPERTREND", "IC", "ALLIGAT",
    "VWAP", "TWAP", "NINE", "GMMA", "LSMA", "TSF", "CDP", "MIKE",
    "RSI", "MACD", "KDJ", "SLOWKD", "STOCHRSI", "SRSI", "CRSI", "RMI", "CCI", "WMSR", "DMI",
    "DMA", "CR", "ADTM", "DPO", "ARBR", "DDI", "PRICEOSC", "MI", "SRMI",
    "FISHER", "ER", "EFI", "EWO", "OSC", "RCI", "SMIE", "SQUEEZE", "RVGI",
    "ROC", "MTM", "TRIX", "BIAS", "AROON", "PSY", "BOP", "CMO", "CHOP", "TSI", "AO",
    "ATR", "OBV", "MFI", "VR", "RVOL", "EMV", "WVAD", "VOSC", "VMACD", "VROC", "VRSI", "VSTD", "VOLAT",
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
    if t == "BBIBOLL": return bbiboll(candles, int(params.get("period", 11)), float(params.get("width", 6.0)))
    if t == "BBW": return bbw(candles, int(params.get("period", 20)), float(params.get("width", 2.0)))
    if t == "KC": return keltner_channel(candles, int(params.get("period", 20)), float(params.get("mult", 2.0)))
    if t == "DC": return donchian_channel(candles, int(params.get("period", 20)))
    if t == "ENE": return envelope(candles, int(params.get("period", 10)))
    if t == "SAR": return parabolic_sar(candles, float(params.get("step", 0.02)), float(params.get("maxStep", 0.2)))
    if t == "SUPERTREND": return supertrend(candles, int(params.get("period", 10)), float(params.get("mult", 3.0)))
    if t == "IC": return ichimoku(candles, int(params.get("tenkan", 9)), int(params.get("kijun", 26)), int(params.get("senkouB", 52)))
    if t == "ALLIGAT": return alligator(candles)
    if t == "VWAP": return vwap(candles)
    if t == "TWAP": return twap(candles)
    if t == "NINE": return td_sequential_nine(candles)
    if t == "GMMA": return gmma(candles)
    if t == "LSMA": return lsma(candles, int(params.get("period", 25)))
    if t == "TSF": return tsf(candles, int(params.get("period", 14)))
    if t == "CDP": return cdp(candles)
    if t == "MIKE": return mike(candles, int(params.get("period", 12)))
    if t == "RSI": return base_ind.rsi(candles, int(params.get("period", 14)))
    if t == "MACD": return base_ind.macd(candles, int(params.get("fast", 12)), int(params.get("slow", 26)), int(params.get("signal", 9)))
    if t == "KDJ": return kdj(candles, int(params.get("period", 9)), int(params.get("m1", 3)), int(params.get("m2", 3)))
    if t == "SLOWKD": return slow_kd(candles, int(params.get("period", 9)), int(params.get("m1", 3)), int(params.get("m2", 3)))
    if t in ("STOCHRSI", "SRSI"): return stoch_rsi(candles, int(params.get("period", 14)), int(params.get("stochPeriod", 14)))
    if t == "CRSI": return connors_rsi(candles, int(params.get("fast", 3)), int(params.get("signal", 2)), int(params.get("period", 100)))
    if t == "RMI": return rmi(candles, int(params.get("period", 14)), int(params.get("signal", 4)))
    if t == "CCI": return cci(candles, int(params.get("period", 14)))
    if t == "WMSR": return williams_r(candles, int(params.get("period", 14)))
    if t == "DMI": return dmi(candles, int(params.get("period", 14)), int(params.get("adxPeriod", 14)))
    if t == "DMA": return dma(candles, int(params.get("fast", 10)), int(params.get("slow", 50)), int(params.get("signal", 10)))
    if t == "CR": return cr(candles, int(params.get("period", 26)))
    if t == "ADTM": return adtm(candles, int(params.get("period", 23)), int(params.get("signal", 8)))
    if t == "DPO": return dpo(candles, int(params.get("period", 20)), int(params.get("signal", 6)))
    if t == "ARBR": return arbr(candles, int(params.get("period", 26)))
    if t == "DDI": return ddi(candles, int(params.get("period", 13)), int(params.get("slow", 30)), int(params.get("signal", 5)))
    if t == "PRICEOSC": return priceosc(candles, int(params.get("fast", 12)), int(params.get("slow", 26)))
    if t == "MI": return mass_index(candles, int(params.get("fast", 9)), int(params.get("period", 25)))
    if t == "SRMI": return srmi(candles, int(params.get("period", 9)))
    if t == "FISHER": return fisher_transform(candles, int(params.get("period", 9)))
    if t == "ER": return elder_ray(candles, int(params.get("period", 13)))
    if t == "EFI": return elder_force_index(candles, int(params.get("period", 13)))
    if t == "EWO": return elliott_wave_osc(candles, int(params.get("fast", 5)), int(params.get("slow", 35)))
    if t == "OSC": return osc(candles, int(params.get("period", 10)), int(params.get("signal", 6)))
    if t == "RCI": return rci(candles, int(params.get("period", 9)))
    if t == "SMIE": return smie(candles, int(params.get("slow", 20)), int(params.get("fast", 5)), int(params.get("signal", 5)))
    if t == "SQUEEZE": return squeeze(candles, int(params.get("period", 20)), float(params.get("width", 2.0)))
    if t == "RVGI": return rvgi(candles, int(params.get("period", 10)))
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
    if t == "VMACD": return vmacd(candles, int(params.get("fast", 12)), int(params.get("slow", 26)), int(params.get("signal", 9)))
    if t == "VROC": return vroc(candles, int(params.get("period", 12)))
    if t == "VRSI": return vrsi(candles, int(params.get("period", 14)))
    if t == "VSTD": return vstd(candles, int(params.get("period", 10)))
    if t == "VOLAT": return historical_volatility(candles, int(params.get("period", 20)))
    raise ValueError(f"unsupported_indicator:{t}")
