"""Clean-room Moomoo Algo Visual Condition-Card Strategy Builder & Backtester.

Evaluates user-composed Entry & Exit Condition Cards against recorded NSE daily
OHLCV bars with explicit risk controls (Stop-Loss %, Take-Profit %, Position Size %,
and realistic NSE transaction costs). Deterministic, zero external network calls.
"""
import math
from . import indicators as base_ind
from . import moomoo_indicators as mi
from .numbers import finite, round4

ALLOWED_FIELDS = {
    "PRICE", "OPEN", "HIGH", "LOW", "VOLUME",
    "SMA", "EMA", "RSI", "MACD", "MACDSIGNAL", "MACDHIST",
    "KDJ_K", "KDJ_D", "KDJ_J",
    "BOLL_UPPER", "BOLL_MID", "BOLL_LOWER",
    "SUPERTREND", "VWAP", "AVG_VOL", "ATR",
}

ALLOWED_OPS = {"<", "<=", ">", ">=", "crosses_above", "crosses_below"}


def _resolve_series(candles, cache, spec, n):
    """Resolves either a numeric constant or an indicator spec `{field, period}`."""
    if isinstance(spec, (int, float)) and not isinstance(spec, bool):
        if not finite(spec):
            raise ValueError("nonfinite_condition_value")
        return [float(spec)] * n
    if not isinstance(spec, dict):
        raise ValueError("invalid_condition_operand")
    if "value" in spec and spec.get("field") in (None, "VALUE"):
        val = float(spec["value"])
        if not finite(val):
            raise ValueError("nonfinite_condition_value")
        return [val] * n
    field = str(spec.get("field") or "").upper()
    if field not in ALLOWED_FIELDS:
        raise ValueError(f"unsupported_strategy_field:{field}")
    period = int(spec.get("period") or 14)
    period = max(2, min(200, period))
    key = (field, period)
    if key in cache:
        return cache[key]

    o, h, l, c, v = cache["_ohlcv"]
    if field == "PRICE":
        series = c
    elif field == "OPEN":
        series = o
    elif field == "HIGH":
        series = h
    elif field == "LOW":
        series = l
    elif field == "VOLUME":
        series = v
    elif field == "SMA":
        series = base_ind.sma(candles, period)
    elif field == "EMA":
        series = base_ind.ema(candles, period)
    elif field == "RSI":
        series = base_ind.rsi(candles, period)
    elif field in ("MACD", "MACDSIGNAL", "MACDHIST"):
        m = cache.setdefault(("_macd", 12, 26, 9), base_ind.macd(candles, 12, 26, 9))
        series = m["macd"] if field == "MACD" else m["signal"] if field == "MACDSIGNAL" else m["histogram"]
    elif field in ("KDJ_K", "KDJ_D", "KDJ_J"):
        k = cache.setdefault(("_kdj", period), mi.kdj(candles, period, 3, 3))
        series = k["k"] if field == "KDJ_K" else k["d"] if field == "KDJ_D" else k["j"]
    elif field in ("BOLL_UPPER", "BOLL_MID", "BOLL_LOWER"):
        b = cache.setdefault(("_boll", period), mi.boll(candles, period, 2.0))
        series = b["upper"] if field == "BOLL_UPPER" else b["middle"] if field == "BOLL_MID" else b["lower"]
    elif field == "SUPERTREND":
        st = cache.setdefault(("_st", period), mi.supertrend(candles, period, 3.0))
        series = st["supertrend"]
    elif field == "VWAP":
        series = cache.setdefault(("_vwap",), mi.vwap(candles))
    elif field == "AVG_VOL":
        series = mi._sma_series(v, period)
    elif field == "ATR":
        series = mi.atr(candles, period)["atr"]
    else:
        raise ValueError(f"unsupported_strategy_field:{field}")

    cache[key] = series
    return series


def _eval_card(candles, cache, card, n):
    if not isinstance(card, dict):
        raise ValueError("invalid_condition_card")
    op = str(card.get("op") or "").strip()
    if op not in ALLOWED_OPS:
        raise ValueError(f"unsupported_strategy_op:{op}")
    left = _resolve_series(candles, cache, card.get("left"), n)
    right = _resolve_series(candles, cache, card.get("right"), n)
    out = [False] * n
    for i in range(n):
        a, b = left[i], right[i]
        if a is None or b is None:
            continue
        if op == "<":
            out[i] = a < b
        elif op == "<=":
            out[i] = a <= b
        elif op == ">":
            out[i] = a > b
        elif op == ">=":
            out[i] = a >= b
        elif op == "crosses_above":
            if i > 0 and left[i - 1] is not None and right[i - 1] is not None:
                out[i] = left[i - 1] <= right[i - 1] and a > b
        elif op == "crosses_below":
            if i > 0 and left[i - 1] is not None and right[i - 1] is not None:
                out[i] = left[i - 1] >= right[i - 1] and a < b
    return out


def _combine_cards(candles, cache, cards, mode, n):
    if not cards:
        return [False] * n
    if len(cards) > 8:
        raise ValueError("too_many_condition_cards")
    evaluated = [_eval_card(candles, cache, c, n) for c in cards]
    use_any = str(mode or "ALL").upper() == "ANY"
    out = [False] * n
    for i in range(n):
        out[i] = any(series[i] for series in evaluated) if use_any else all(series[i] for series in evaluated)
    return out


def run_visual_strategy(candles, config):
    """Backtest a Moomoo-style visual Condition-Card strategy on recorded daily candles."""
    if not isinstance(config, dict):
        raise ValueError("invalid_strategy_config")
    o, h, l, c, v = mi._extract_ohlcv(candles)
    n = len(c)
    if n < 15:
        raise ValueError("insufficient_candles_for_strategy")

    entry_cards = config.get("entryConditions") or []
    exit_cards = config.get("exitConditions") or []
    if not entry_cards:
        raise ValueError("entry_conditions_required")

    initial_capital = float(config.get("initialCapital") or 100000.0)
    if not finite(initial_capital) or not 1000.0 <= initial_capital <= 100_000_000.0:
        raise ValueError("invalid_initial_capital")
    position_pct = float(config.get("positionSizePercent") or 95.0)
    position_pct = max(5.0, min(100.0, position_pct))
    fee_bps = float(config.get("feeBps") if config.get("feeBps") is not None else 210.0)
    fee_bps = max(0.0, min(500.0, fee_bps))
    fee_rate = fee_bps / 10000.0
    stop_loss_pct = config.get("stopLossPercent")
    take_profit_pct = config.get("takeProfitPercent")
    stop_loss = float(stop_loss_pct) / 100.0 if stop_loss_pct is not None and finite(stop_loss_pct) and float(stop_loss_pct) > 0 else None
    take_profit = float(take_profit_pct) / 100.0 if take_profit_pct is not None and finite(take_profit_pct) and float(take_profit_pct) > 0 else None

    cache = {"_ohlcv": (o, h, l, c, v)}
    entry_sig = _combine_cards(candles, cache, entry_cards, config.get("entryLogic", "ALL"), n)
    exit_sig = _combine_cards(candles, cache, exit_cards, config.get("exitLogic", "ANY"), n)

    cash = initial_capital
    shares = 0.0
    entry_price = None
    entry_date = None
    trades = []
    equity_curve = []
    peak_eq = initial_capital
    max_dd = 0.0

    for i in range(n):
        px = c[i]
        ts = candles[i].get("timestamp")
        if shares > 0 and entry_price is not None:
            ret = (px - entry_price) / entry_price
            exit_reason = None
            if stop_loss is not None and ret <= -stop_loss:
                exit_reason = "Stop Loss"
            elif take_profit is not None and ret >= take_profit:
                exit_reason = "Take Profit"
            elif exit_sig[i]:
                exit_reason = "Exit Rule"
            if exit_reason:
                gross = shares * px
                fee = gross * fee_rate
                cash += gross - fee
                pnl = (gross - fee) - (shares * entry_price * (1.0 + fee_rate))
                pnl_pct = (px - entry_price) / entry_price * 100.0
                trades.append({
                    "entryDate": entry_date,
                    "exitDate": ts,
                    "entryPrice": round4(entry_price),
                    "exitPrice": round4(px),
                    "shares": round4(shares),
                    "pnl": round4(pnl),
                    "returnPercent": round4(pnl_pct),
                    "reason": exit_reason,
                })
                shares = 0.0
                entry_price = None
                entry_date = None
        elif shares == 0 and entry_sig[i]:
            budget = cash * (position_pct / 100.0)
            affordable = budget / (px * (1.0 + fee_rate))
            if affordable > 0:
                cost = affordable * px * (1.0 + fee_rate)
                cash -= cost
                shares = affordable
                entry_price = px
                entry_date = ts

        eq = cash + shares * px
        if eq > peak_eq:
            peak_eq = eq
        dd = (peak_eq - eq) / peak_eq if peak_eq > 0 else 0.0
        if dd > max_dd:
            max_dd = dd
        equity_curve.append({
            "timestamp": ts,
            "equity": round4(eq),
            "drawdownPercent": round4(-dd * 100.0),
            "close": round4(px),
        })

    final_equity = cash + shares * c[-1]
    total_return = (final_equity - initial_capital) / initial_capital * 100.0
    bh_return = (c[-1] - c[0]) / c[0] * 100.0 if c[0] > 0 else 0.0
    years = max(n / 252.0, 1.0 / 252.0)
    cagr = ((final_equity / initial_capital) ** (1.0 / years) - 1.0) * 100.0 if final_equity > 0 else -100.0

    daily_rets = []
    for i in range(1, len(equity_curve)):
        prev_e = equity_curve[i - 1]["equity"]
        cur_e = equity_curve[i]["equity"]
        if prev_e > 0:
            daily_rets.append((cur_e - prev_e) / prev_e)
    mean_r = sum(daily_rets) / len(daily_rets) if daily_rets else 0.0
    var_r = sum((r - mean_r) ** 2 for r in daily_rets) / max(1, len(daily_rets) - 1) if len(daily_rets) > 1 else 0.0
    std_r = math.sqrt(var_r)
    sharpe = (mean_r / std_r) * math.sqrt(252.0) if std_r > 0 else 0.0
    down_rets = [r for r in daily_rets if r < 0]
    down_std = math.sqrt(sum(r * r for r in down_rets) / len(down_rets)) if down_rets else 0.0
    sortino = (mean_r / down_std) * math.sqrt(252.0) if down_std > 0 else 0.0
    calmar = (cagr / (max_dd * 100.0)) if max_dd > 0 else 0.0

    wins = [t for t in trades if t["pnl"] > 0]
    losses = [t for t in trades if t["pnl"] <= 0]
    win_rate = (len(wins) / len(trades) * 100.0) if trades else 0.0
    gross_profit = sum(t["pnl"] for t in wins)
    gross_loss = abs(sum(t["pnl"] for t in losses))
    profit_factor = (gross_profit / gross_loss) if gross_loss > 0 else (round4(gross_profit) if gross_profit > 0 else 0.0)

    return {
        "name": str(config.get("name") or "Custom Visual Strategy")[:80],
        "barsEvaluated": n,
        "initialCapital": round4(initial_capital),
        "finalEquity": round4(final_equity),
        "totalReturnPercent": round4(total_return),
        "buyAndHoldReturnPercent": round4(bh_return),
        "alphaPercent": round4(total_return - bh_return),
        "cagrPercent": round4(cagr),
        "maxDrawdownPercent": round4(max_dd * 100.0),
        "sharpeRatio": round4(sharpe),
        "sortinoRatio": round4(sortino),
        "calmarRatio": round4(calmar),
        "winRatePercent": round4(win_rate),
        "profitFactor": round4(profit_factor),
        "tradeCount": len(trades),
        "openPosition": {
            "shares": round4(shares),
            "entryPrice": round4(entry_price),
            "entryDate": entry_date,
            "unrealizedPnl": round4((c[-1] - entry_price) * shares),
        } if shares > 0 and entry_price is not None else None,
        "trades": trades[-50:],
        "equityCurve": equity_curve[-260:],
        "basis": f"Deterministic NSE daily-close replay with {fee_bps:.0f} bps round-trip/side transaction cost; historical simulation is not a guarantee of future returns.",
    }
