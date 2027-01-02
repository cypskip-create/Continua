"""Native SMA, EMA, Wilder RSI, MACD and crossover compatibility ports."""
import math
from .numbers import finite, round4

_NUM_TYPES = (int, float)
_isfinite = math.isfinite


def closes(candles, period):
    if not isinstance(period, int) or isinstance(period, bool) or not 1 <= period <= 500:
        raise ValueError("invalid_indicator_period")
    if not isinstance(candles, list) or len(candles) > 50000:
        raise ValueError("invalid_candle_count")
    isfinite = _isfinite
    num_types = _NUM_TYPES
    values = [None] * len(candles)
    for i, c in enumerate(candles):
        v = c.get("close")
        if type(v) not in num_types or not isfinite(v):
            raise ValueError("invalid_candle_close")
        values[i] = v
    return values


def _sma_vals(values, period):
    n = len(values)
    result = [None] * n
    if n < period:
        return result
    running = sum(values[:period])
    inv_p = 1.0 / period
    result[period - 1] = round(running * inv_p, 4)
    for i in range(period, n):
        running += values[i] - values[i - period]
        if (i & 63) == 0:
            running = sum(values[i - period + 1 : i + 1])
        result[i] = round(running * inv_p, 4)
    return result


def _ema_vals(values, period):
    n = len(values)
    result = [None] * n
    if n < period:
        return result
    weight = 2.0 / (period + 1)
    one_minus_w = 1.0 - weight
    prev = round(sum(values[:period]) / period, 4)
    result[period - 1] = prev
    for i in range(period, n):
        prev = round(values[i] * weight + prev * one_minus_w, 4)
        result[i] = prev
    return result


def _rsi_vals(values, period=14):
    n = len(values)
    result = [None] * n
    if n <= period:
        return result
    gain_sum = 0.0
    loss_sum = 0.0
    for i in range(1, period + 1):
        d = values[i] - values[i - 1]
        if d > 0:
            gain_sum += d
        elif d < 0:
            loss_sum -= d
    inv_p = 1.0 / period
    p_minus_1 = period - 1
    gain = gain_sum * inv_p
    loss = loss_sum * inv_p
    result[period] = 100 if loss == 0 else round(100.0 - 100.0 / (1.0 + gain / loss), 4)
    for i in range(period + 1, n):
        delta = values[i] - values[i - 1]
        gain = (gain * p_minus_1 + (delta if delta > 0 else 0.0)) * inv_p
        loss = (loss * p_minus_1 + (-delta if delta < 0 else 0.0)) * inv_p
        result[i] = 100 if loss == 0 else round(100.0 - 100.0 / (1.0 + gain / loss), 4)
    return result


def _macd_vals(values, fast=12, slow=26, signal_period=9):
    a = _ema_vals(values, fast)
    b = _ema_vals(values, slow)
    n = len(values)
    line = [None] * n
    compact_in = []
    for i in range(n):
        f, s = a[i], b[i]
        if f is not None and s is not None:
            v = round(f - s, 4)
            line[i] = v
            compact_in.append(v)
    compact = _ema_vals(compact_in, signal_period)
    signal = [None] * n
    histogram = [None] * n
    idx = 0
    for i in range(n):
        m = line[i]
        if m is not None:
            sig = compact[idx]
            idx += 1
            signal[i] = sig
            if sig is not None:
                histogram[i] = round(m - sig, 4)
    return {"macd": line, "signal": signal, "histogram": histogram}


def sma(candles, period):
    return _sma_vals(closes(candles, period), period)


def ema(candles, period):
    return _ema_vals(closes(candles, period), period)


def rsi(candles, period=14):
    return _rsi_vals(closes(candles, period), period)


def macd(candles, fast=12, slow=26, signal_period=9):
    for p in (fast, slow, signal_period):
        if not isinstance(p, int) or isinstance(p, bool) or not 1 <= p <= 500:
            raise ValueError("invalid_indicator_period")
    return _macd_vals(closes(candles, fast), fast, slow, signal_period)

def latest_crossover(fast, slow):
    count = len(fast)
    if count < 2 or len(slow) < count:
        return None
    f0, f1, s0, s1 = fast[count-2], fast[count-1], slow[count-2], slow[count-1]
    if any(v is None for v in (f0, f1, s0, s1)):
        return None
    if f0 <= s0 and f1 > s1:
        return "bullish"
    if f0 >= s0 and f1 < s1:
        return "bearish"
    return None
