"""Clean-room Moomoo Quant Signal Detectors (26 QuantPB.dll signals), Pattern Recognition
(F3CChart CChartKlinePatternLayer) & Technical Rating Gauge.
"""
from . import indicators as base_ind
from . import moomoo_indicators as mi
from .numbers import round4


def _pivot_highs(series, lookback=3):
    pts = []
    n = len(series)
    for i in range(lookback, n - lookback):
        v = series[i]
        if v is None:
            continue
        window = [series[j] for j in range(i - lookback, i + lookback + 1) if series[j] is not None]
        if len(window) == 2 * lookback + 1 and v == max(window) and v > series[i - 1] and v >= series[i + 1]:
            pts.append((i, v))
    return pts


def _pivot_lows(series, lookback=3):
    pts = []
    n = len(series)
    for i in range(lookback, n - lookback):
        v = series[i]
        if v is None:
            continue
        window = [series[j] for j in range(i - lookback, i + lookback + 1) if series[j] is not None]
        if len(window) == 2 * lookback + 1 and v == min(window) and v < series[i - 1] and v <= series[i + 1]:
            pts.append((i, v))
    return pts


def _divergence(prices, osc, window=45):
    """Detects recent top (bearish) or bottom (bullish) divergence within the trailing window."""
    n = len(prices)
    if n < 15:
        return False, False
    start = max(0, n - window)
    p_slice = prices[start:]
    o_slice = osc[start:]
    ph = _pivot_highs(p_slice, lookback=2)
    pl = _pivot_lows(p_slice, lookback=2)
    top_div = False
    bot_div = False
    if len(ph) >= 2:
        (i1, p1), (i2, p2) = ph[-2], ph[-1]
        if o_slice[i1] is not None and o_slice[i2] is not None and p2 > p1 and o_slice[i2] < o_slice[i1]:
            top_div = True
    if len(pl) >= 2:
        (i1, p1), (i2, p2) = pl[-2], pl[-1]
        if o_slice[i1] is not None and o_slice[i2] is not None and p2 < p1 and o_slice[i2] > o_slice[i1]:
            bot_div = True
    return top_div, bot_div


def _detect_quant_signals_core(candles, o, h, l, c, v, pre=None):
    n = len(c)
    if n < 5:
        return {"activeSignals": [], "signals": {}, "timestamp": candles[-1].get("timestamp") if candles else None}

    pre = pre or {}
    ma5 = pre.get("ma5") if "ma5" in pre else base_ind._sma_vals(c, 5)
    ma10 = pre.get("ma10") if "ma10" in pre else base_ind._sma_vals(c, 10)
    ma20 = pre.get("ma20") if "ma20" in pre else base_ind._sma_vals(c, 20)
    ema5 = pre.get("ema5") if "ema5" in pre else base_ind._ema_vals(c, 5)
    ema10 = pre.get("ema10") if "ema10" in pre else base_ind._ema_vals(c, 10)
    ema20 = pre.get("ema20") if "ema20" in pre else base_ind._ema_vals(c, 20)
    macd_r = pre.get("macd") if "macd" in pre else base_ind._macd_vals(c, 12, 26, 9)
    kdj_r = pre.get("kdj") if "kdj" in pre else mi._kdj_hlc(h, l, c, 9, 3, 3)
    rsi6, rsi12 = base_ind._rsi_vals(c, 6), base_ind._rsi_vals(c, 12)
    boll_r = mi._boll_c(c, 20, 2.0)
    sar_r = mi.parabolic_sar(candles, 0.02, 0.2)
    nine_r = mi._td_nine_c(c)

    def cross_up(a, b):
        return (
            n >= 2
            and None not in (a[-2], a[-1], b[-2], b[-1])
            and a[-2] <= b[-2]
            and a[-1] > b[-1]
        )

    def cross_dn(a, b):
        return (
            n >= 2
            and None not in (a[-2], a[-1], b[-2], b[-1])
            and a[-2] >= b[-2]
            and a[-1] < b[-1]
        )

    macd_top, macd_bot = _divergence(c, macd_r["macd"])
    kdj_top, kdj_bot = _divergence(c, kdj_r["k"])
    rsi_top, rsi_bot = _divergence(c, rsi6)

    signals = {
        "ma_bullish_alignment": None not in (ma5[-1], ma10[-1], ma20[-1]) and ma5[-1] > ma10[-1] > ma20[-1],
        "ma_bearish_alignment": None not in (ma5[-1], ma10[-1], ma20[-1]) and ma5[-1] < ma10[-1] < ma20[-1],
        "ema_bullish_alignment": None not in (ema5[-1], ema10[-1], ema20[-1]) and ema5[-1] > ema10[-1] > ema20[-1],
        "ema_bearish_alignment": None not in (ema5[-1], ema10[-1], ema20[-1]) and ema5[-1] < ema10[-1] < ema20[-1],
        "macd_golden_cross": cross_up(macd_r["macd"], macd_r["signal"]),
        "macd_death_cross": cross_dn(macd_r["macd"], macd_r["signal"]),
        "macd_top_divergence": macd_top,
        "macd_bottom_divergence": macd_bot,
        "kdj_golden_cross": cross_up(kdj_r["k"], kdj_r["d"]),
        "kdj_death_cross": cross_dn(kdj_r["k"], kdj_r["d"]),
        "kdj_top_divergence": kdj_top,
        "kdj_bottom_divergence": kdj_bot,
        "rsi_golden_cross": cross_up(rsi6, rsi12),
        "rsi_death_cross": cross_dn(rsi6, rsi12),
        "rsi_top_divergence": rsi_top,
        "rsi_bottom_divergence": rsi_bot,
        "boll_cross_above_upper": cross_up(c, boll_r["upper"]),
        "boll_cross_above_middle": cross_up(c, boll_r["middle"]),
        "boll_cross_below_middle": cross_dn(c, boll_r["middle"]),
        "boll_cross_below_lower": cross_dn(c, boll_r["lower"]),
        "sar_bullish_reversal": n >= 2 and sar_r["trend"][-2] == -1 and sar_r["trend"][-1] == 1,
        "sar_bearish_reversal": n >= 2 and sar_r["trend"][-2] == 1 and sar_r["trend"][-1] == -1,
        "sar_up_trend": sar_r["trend"][-1] == 1,
        "sar_down_trend": sar_r["trend"][-1] == -1,
        "nine_up_structure": nine_r["upCount"][-1] == 9,
        "nine_down_structure": nine_r["downCount"][-1] == 9,
    }

    CATALOG = {
        "ma_bullish_alignment": ("MA Bullish Alignment", "bullish", "MA5 > MA10 > MA20"),
        "ma_bearish_alignment": ("MA Bearish Alignment", "bearish", "MA5 < MA10 < MA20"),
        "ema_bullish_alignment": ("EMA Bullish Alignment", "bullish", "EMA5 > EMA10 > EMA20"),
        "ema_bearish_alignment": ("EMA Bearish Alignment", "bearish", "EMA5 < EMA10 < EMA20"),
        "macd_golden_cross": ("MACD Golden Cross", "bullish", "DIF crossed above DEA"),
        "macd_death_cross": ("MACD Death Cross", "bearish", "DIF crossed below DEA"),
        "macd_top_divergence": ("MACD Bearish Divergence", "bearish", "Price higher high with lower MACD high"),
        "macd_bottom_divergence": ("MACD Bullish Divergence", "bullish", "Price lower low with higher MACD low"),
        "kdj_golden_cross": ("KDJ Golden Cross", "bullish", "K crossed above D"),
        "kdj_death_cross": ("KDJ Death Cross", "bearish", "K crossed below D"),
        "kdj_top_divergence": ("KDJ Bearish Divergence", "bearish", "Price higher high with lower K high"),
        "kdj_bottom_divergence": ("KDJ Bullish Divergence", "bullish", "Price lower low with higher K low"),
        "rsi_golden_cross": ("RSI Golden Cross", "bullish", "RSI(6) crossed above RSI(12)"),
        "rsi_death_cross": ("RSI Death Cross", "bearish", "RSI(6) crossed below RSI(12)"),
        "rsi_top_divergence": ("RSI Bearish Divergence", "bearish", "Price higher high with lower RSI high"),
        "rsi_bottom_divergence": ("RSI Bullish Divergence", "bullish", "Price lower low with higher RSI low"),
        "boll_cross_above_upper": ("BOLL Upper Breakout", "bullish", "Close crossed above upper Bollinger Band"),
        "boll_cross_above_middle": ("BOLL Middle Breakout", "bullish", "Close crossed above middle Bollinger Band"),
        "boll_cross_below_middle": ("BOLL Middle Breakdown", "bearish", "Close crossed below middle Bollinger Band"),
        "boll_cross_below_lower": ("BOLL Lower Breakdown", "bearish", "Close crossed below lower Bollinger Band"),
        "sar_bullish_reversal": ("SAR Bullish Reversal", "bullish", "Parabolic SAR flipped below price"),
        "sar_bearish_reversal": ("SAR Bearish Reversal", "bearish", "Parabolic SAR flipped above price"),
        "sar_up_trend": ("SAR Uptrend", "bullish", "Parabolic SAR trailing below price"),
        "sar_down_trend": ("SAR Downtrend", "bearish", "Parabolic SAR trailing above price"),
        "nine_up_structure": ("TD9 Exhaustion High", "bearish", "9 consecutive closes above close 4 bars prior"),
        "nine_down_structure": ("TD9 Exhaustion Low", "bullish", "9 consecutive closes below close 4 bars prior"),
    }

    active = [
        {"id": key, "label": CATALOG[key][0], "bias": CATALOG[key][1], "description": CATALOG[key][2]}
        for key, fired in signals.items()
        if fired
    ]
    return {
        "timestamp": candles[-1].get("timestamp"),
        "activeSignals": active,
        "signals": signals,
        "bullishCount": sum(1 for s in active if s["bias"] == "bullish"),
        "bearishCount": sum(1 for s in active if s["bias"] == "bearish"),
    }


def detect_quant_signals(candles):
    """Evaluates all 26 Moomoo QuantPB technical signals on recorded OHLCV candles."""
    o, h, l, c, v = mi._extract_ohlcv(candles)
    return _detect_quant_signals_core(candles, o, h, l, c, v)


def _detect_chart_patterns_core(candles, o, h, l, c, lookback=60):
    n = len(c)
    patterns = []
    if n < 3:
        return {"patterns": [], "candlestickPatterns": [], "chartPatterns": []}

    # 1. Recent Candlestick Patterns (last 10 bars)
    candle_hits = []
    start = max(2, n - 10)
    for i in range(start, n):
        rng = h[i] - l[i]
        body = abs(c[i] - o[i])
        upper_wick = h[i] - max(o[i], c[i])
        lower_wick = min(o[i], c[i]) - l[i]
        ts = candles[i].get("timestamp")
        if rng <= 0:
            continue
        if body / rng <= 0.1:
            candle_hits.append({"id": "doji", "label": "Doji", "bias": "neutral", "index": i, "timestamp": ts})
        elif lower_wick >= 2.0 * body and upper_wick <= 0.3 * body:
            is_down = c[i] < c[max(0, i - 3)]
            candle_hits.append({
                "id": "hammer" if is_down else "hanging_man",
                "label": "Hammer" if is_down else "Hanging Man",
                "bias": "bullish" if is_down else "bearish",
                "index": i, "timestamp": ts,
            })
        elif upper_wick >= 2.0 * body and lower_wick <= 0.3 * body:
            is_down = c[i] < c[max(0, i - 3)]
            candle_hits.append({
                "id": "inverted_hammer" if is_down else "shooting_star",
                "label": "Inverted Hammer" if is_down else "Shooting Star",
                "bias": "bullish" if is_down else "bearish",
                "index": i, "timestamp": ts,
            })
        # Engulfing
        if c[i - 1] < o[i - 1] and c[i] > o[i] and o[i] <= c[i - 1] and c[i] >= o[i - 1] and body > abs(c[i - 1] - o[i - 1]):
            candle_hits.append({"id": "bullish_engulfing", "label": "Bullish Engulfing", "bias": "bullish", "index": i, "timestamp": ts})
        elif c[i - 1] > o[i - 1] and c[i] < o[i] and o[i] >= c[i - 1] and c[i] <= o[i - 1] and body > abs(c[i - 1] - o[i - 1]):
            candle_hits.append({"id": "bearish_engulfing", "label": "Bearish Engulfing", "bias": "bearish", "index": i, "timestamp": ts})
        # Three White Soldiers / Black Crows
        if i >= 2:
            if all(c[k] > o[k] for k in (i - 2, i - 1, i)) and c[i] > c[i - 1] > c[i - 2]:
                candle_hits.append({"id": "three_white_soldiers", "label": "Three White Soldiers", "bias": "bullish", "index": i, "timestamp": ts})
            elif all(c[k] < o[k] for k in (i - 2, i - 1, i)) and c[i] < c[i - 1] < c[i - 2]:
                candle_hits.append({"id": "three_black_crows", "label": "Three Black Crows", "bias": "bearish", "index": i, "timestamp": ts})
            # Morning / Evening Star
            b0, b1, b2 = abs(c[i - 2] - o[i - 2]), abs(c[i - 1] - o[i - 1]), abs(c[i] - o[i])
            if c[i - 2] < o[i - 2] and b1 < b0 * 0.35 and c[i] > o[i] and c[i] > (o[i - 2] + c[i - 2]) / 2.0:
                candle_hits.append({"id": "morning_star", "label": "Morning Star", "bias": "bullish", "index": i, "timestamp": ts})
            elif c[i - 2] > o[i - 2] and b1 < b0 * 0.35 and c[i] < o[i] and c[i] < (o[i - 2] + c[i - 2]) / 2.0:
                candle_hits.append({"id": "evening_star", "label": "Evening Star", "bias": "bearish", "index": i, "timestamp": ts})

    # 2. Structural Chart Patterns over trailing lookback window
    chart_hits = []
    win_start = max(0, n - lookback)
    hs = h[win_start:]
    ls = l[win_start:]
    ph = _pivot_highs(hs, lookback=3)
    pl = _pivot_lows(ls, lookback=3)

    if len(ph) >= 2:
        (i1, v1), (i2, v2) = ph[-2], ph[-1]
        if i2 - i1 >= 5 and abs(v1 - v2) / max(v1, v2) <= 0.03:
            neckline = min(ls[i1 : i2 + 1])
            chart_hits.append({
                "id": "double_top", "label": "Double Top", "bias": "bearish",
                "startTimestamp": candles[win_start + i1].get("timestamp"),
                "endTimestamp": candles[win_start + i2].get("timestamp"),
                "neckline": round4(neckline),
            })
    if len(pl) >= 2:
        (i1, v1), (i2, v2) = pl[-2], pl[-1]
        if i2 - i1 >= 5 and abs(v1 - v2) / max(v1, v2) <= 0.03:
            neckline = max(hs[i1 : i2 + 1])
            chart_hits.append({
                "id": "double_bottom", "label": "Double Bottom", "bias": "bullish",
                "startTimestamp": candles[win_start + i1].get("timestamp"),
                "endTimestamp": candles[win_start + i2].get("timestamp"),
                "neckline": round4(neckline),
            })
    if len(ph) >= 3:
        (i1, s1), (i2, hd), (i3, s2) = ph[-3], ph[-2], ph[-1]
        if hd > s1 * 1.02 and hd > s2 * 1.02 and abs(s1 - s2) / max(s1, s2) <= 0.04:
            chart_hits.append({
                "id": "head_and_shoulders_top", "label": "Head & Shoulders Top", "bias": "bearish",
                "startTimestamp": candles[win_start + i1].get("timestamp"),
                "endTimestamp": candles[win_start + i3].get("timestamp"),
                "neckline": round4(min(ls[i1 : i3 + 1])),
            })
    if len(pl) >= 3:
        (i1, s1), (i2, hd), (i3, s2) = pl[-3], pl[-2], pl[-1]
        if hd < s1 * 0.98 and hd < s2 * 0.98 and abs(s1 - s2) / max(s1, s2) <= 0.04:
            chart_hits.append({
                "id": "head_and_shoulders_bottom", "label": "Inverse Head & Shoulders", "bias": "bullish",
                "startTimestamp": candles[win_start + i1].get("timestamp"),
                "endTimestamp": candles[win_start + i3].get("timestamp"),
                "neckline": round4(max(hs[i1 : i3 + 1])),
            })
    # Triangles (converging highs & lows)
    if len(ph) >= 2 and len(pl) >= 2:
        (_, h1), (_, h2) = ph[-2], ph[-1]
        (_, l1), (_, l2) = pl[-2], pl[-1]
        high_flat = abs(h2 - h1) / max(h1, h2) <= 0.015
        low_flat = abs(l2 - l1) / max(l1, l2) <= 0.015
        if high_flat and l2 > l1 * 1.015:
            chart_hits.append({"id": "ascending_triangle", "label": "Ascending Triangle", "bias": "bullish", "resistance": round4(h2), "support": round4(l2)})
        elif low_flat and h2 < h1 * 0.985:
            chart_hits.append({"id": "descending_triangle", "label": "Descending Triangle", "bias": "bearish", "resistance": round4(h2), "support": round4(l2)})
        elif h2 < h1 * 0.985 and l2 > l1 * 1.015:
            chart_hits.append({"id": "symmetrical_triangle", "label": "Symmetrical Triangle", "bias": "neutral", "resistance": round4(h2), "support": round4(l2)})

    patterns = [*chart_hits, *candle_hits[-8:]]
    return {"patterns": patterns, "candlestickPatterns": candle_hits[-8:], "chartPatterns": chart_hits}


def detect_chart_patterns(candles, lookback=60):
    """Detects Moomoo-style candlestick patterns and classical chart structures."""
    o, h, l, c, _ = mi._extract_ohlcv(candles)
    return _detect_chart_patterns_core(candles, o, h, l, c, lookback)


def technical_summary(candles):
    """Moomoo-style Technical Analysis Gauge combining Moving Averages & Oscillators."""
    o, h, l, c, v = mi._extract_ohlcv(candles)
    n = len(c)
    if n < 5:
        return None
    price = c[-1]
    ma_votes = []
    pre = {}
    for p in (5, 10, 20, 50, 100, 200):
        if p in (5, 10, 20):
            sma_s = base_ind._sma_vals(c, p)
            ema_s = base_ind._ema_vals(c, p)
            pre[f"ma{p}"] = sma_s
            pre[f"ema{p}"] = ema_s
            sma_last, ema_last = sma_s[-1], ema_s[-1]
        else:
            sma_last = round(sum(c[n - p :]) / p, 4) if n >= p else None
            ema_last = base_ind._ema_vals(c, p)[-1]
        for kind, val in (("SMA", sma_last), ("EMA", ema_last)):
            if val is None:
                continue
            action = "buy" if price > val else "sell" if price < val else "neutral"
            ma_votes.append({"name": f"{kind}({p})", "value": val, "action": action})

    osc_votes = []
    rsi14 = base_ind._rsi_vals(c, 14)[-1]
    if rsi14 is not None:
        osc_votes.append({"name": "RSI(14)", "value": rsi14, "action": "buy" if rsi14 < 30 else "sell" if rsi14 > 70 else "neutral"})
    macd_r = base_ind._macd_vals(c, 12, 26, 9)
    pre["macd"] = macd_r
    if macd_r["histogram"][-1] is not None:
        hval = macd_r["histogram"][-1]
        osc_votes.append({"name": "MACD(12,26,9)", "value": macd_r["macd"][-1], "action": "buy" if hval > 0 else "sell" if hval < 0 else "neutral"})
    kdj_r = mi._kdj_hlc(h, l, c, 9, 3, 3)
    pre["kdj"] = kdj_r
    if kdj_r["k"][-1] is not None and kdj_r["d"][-1] is not None:
        kv, dv = kdj_r["k"][-1], kdj_r["d"][-1]
        if kv > 80:
            act = "sell"
        elif kv < 20:
            act = "buy"
        elif kv > dv:
            act = "buy"
        elif kv < dv:
            act = "sell"
        else:
            act = "neutral"
        osc_votes.append({"name": "KDJ(9,3,3)", "value": kv, "action": act})
    cci14 = mi._cci_hlc(h, l, c, 14)[-1]
    if cci14 is not None:
        osc_votes.append({"name": "CCI(14)", "value": cci14, "action": "buy" if cci14 < -100 else "sell" if cci14 > 100 else "neutral"})
    wr14 = mi._williams_r_hlc(h, l, c, 14)[-1]
    if wr14 is not None:
        osc_votes.append({"name": "Williams %R(14)", "value": wr14, "action": "buy" if wr14 < -80 else "sell" if wr14 > -20 else "neutral"})
    dmi_r = mi._dmi_hlc(h, l, c, 14, 14)
    if dmi_r["pdi"][-1] is not None and dmi_r["mdi"][-1] is not None:
        pdi, mdi = dmi_r["pdi"][-1], dmi_r["mdi"][-1]
        osc_votes.append({"name": "DMI(14)", "value": dmi_r["adx"][-1], "action": "buy" if pdi > mdi else "sell" if mdi > pdi else "neutral"})
    roc12 = mi._roc_c(c, 12)[-1]
    if roc12 is not None:
        osc_votes.append({"name": "ROC(12)", "value": roc12, "action": "buy" if roc12 > 0 else "sell" if roc12 < 0 else "neutral"})
    mfi14 = mi._mfi_hlcv(h, l, c, v, 14)[-1]
    if mfi14 is not None:
        osc_votes.append({"name": "MFI(14)", "value": mfi14, "action": "buy" if mfi14 < 20 else "sell" if mfi14 > 80 else "neutral"})

    def tally(items):
        buy = sum(1 for x in items if x["action"] == "buy")
        sell = sum(1 for x in items if x["action"] == "sell")
        neutral = sum(1 for x in items if x["action"] == "neutral")
        total = buy + sell + neutral
        score = round4((buy - sell) / total) if total else 0.0
        rating = (
            "Strong Buy" if score >= 0.5 else
            "Buy" if score >= 0.15 else
            "Strong Sell" if score <= -0.5 else
            "Sell" if score <= -0.15 else
            "Neutral"
        )
        return {"buy": buy, "sell": sell, "neutral": neutral, "score": score, "rating": rating, "items": items}

    all_items = [*ma_votes, *osc_votes]
    overall = tally(all_items)
    return {
        "timestamp": candles[-1].get("timestamp"),
        "close": round4(price),
        "rating": overall["rating"],
        "score": overall["score"],
        "counts": {"buy": overall["buy"], "sell": overall["sell"], "neutral": overall["neutral"]},
        "movingAverages": tally(ma_votes),
        "oscillators": tally(osc_votes),
        "signals": _detect_quant_signals_core(candles, o, h, l, c, v, pre=pre),
        "patterns": _detect_chart_patterns_core(candles, o, h, l, c),
    }


def scan_market_signals(universe_candles):
    """Moomoo-style Market-Wide Signal & Pattern Scanner across NSE symbols.
    Accepts a dict mapping symbol -> list of OHLCV candles (or list of {symbol, name, candles}).
    """
    entries = []
    if isinstance(universe_candles, dict):
        items = [{"symbol": sym, "candles": bars} for sym, bars in universe_candles.items()]
    elif isinstance(universe_candles, list):
        items = universe_candles
    else:
        raise ValueError("invalid_scanner_input")

    for item in items[:120]:
        sym = str(item.get("symbol") or "").strip().upper()
        bars = item.get("candles") or []
        if not sym or len(bars) < 20:
            continue
        try:
            summary = technical_summary(bars)
        except Exception:
            continue
        if not summary:
            continue
        sig_obj = summary.get("signals") or {}
        raw_sigs = sig_obj.get("active") if isinstance(sig_obj.get("active"), list) else (list(sig_obj.get("signals").values()) if isinstance(sig_obj.get("signals"), dict) else [])
        sigs = [s for s in raw_sigs if isinstance(s, dict) and s.get("active", True)]
        pats = [p for p in ((summary.get("patterns") or {}).get("patterns") or []) if isinstance(p, dict)]
        bullish_sigs = [s for s in sigs if s.get("bias") == "bullish"]
        bearish_sigs = [s for s in sigs if s.get("bias") == "bearish"]
        entries.append({
            "symbol": sym,
            "name": item.get("name") or sym,
            "close": summary["close"],
            "timestamp": summary["timestamp"],
            "rating": summary["rating"],
            "score": summary["score"],
            "buyCount": summary["counts"]["buy"],
            "sellCount": summary["counts"]["sell"],
            "bullishSignals": bullish_sigs,
            "bearishSignals": bearish_sigs,
            "patterns": pats[:4],
            "signalCount": len(sigs),
            "patternCount": len(pats),
        })

    entries.sort(key=lambda x: (abs(x["score"]), x["signalCount"] + x["patternCount"]), reverse=True)
    return {
        "scanned": len(entries),
        "strongBuy": [e for e in entries if e["rating"] == "Strong Buy"][:12],
        "strongSell": [e for e in entries if e["rating"] == "Strong Sell"][:12],
        "activeSignals": [e for e in entries if e["signalCount"] > 0][:30],
        "activePatterns": [e for e in entries if e["patternCount"] > 0][:30],
        "all": entries,
    }
