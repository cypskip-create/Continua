"""Clean-room Moomoo CYQ Cost/Chip Distribution & Capital Flow Analytics
(inspired by tape_reading_service.proto & cash_flow_cs).

Approximated strictly from recorded daily OHLCV; discloses approximation basis
and never fabricates missing volume.
"""
import math
from .moomoo_indicators import _extract_ohlcv
from .numbers import finite, round4


def chip_distribution(candles, options=None, *, buckets=50, decay_rate=0.05):
    """Computes Moomoo-style CYQ cost distribution (profit ratio, average cost,
    70%/90% cost bands & concentration, plus key support/resistance peaks) using
    turnover/decay-weighted daily ranges.
    """
    if isinstance(options, dict):
        if "buckets" in options and options["buckets"] is not None:
            buckets = int(options["buckets"])
        if "decayRate" in options and options["decayRate"] is not None:
            decay_rate = float(options["decayRate"])
        elif "decay_rate" in options and options["decay_rate"] is not None:
            decay_rate = float(options["decay_rate"])
    if not isinstance(buckets, int) or isinstance(buckets, bool) or not 10 <= buckets <= 200:
        raise ValueError("invalid_chip_buckets")
    if not finite(decay_rate) or not 0.001 <= decay_rate <= 0.5:
        raise ValueError("invalid_decay_rate")
    o, h, l, c, v = _extract_ohlcv(candles)
    n = len(c)
    if n == 0:
        return None
    total_vol = sum(v)
    if total_vol <= 0:
        return {
            "available": False,
            "reason": "Recorded volume is unavailable for cost distribution.",
            "buckets": [],
            "profitRatio": None,
            "averageCost": None,
        }
    overall_lo = min(l)
    overall_hi = max(h)
    if overall_hi <= overall_lo:
        return None
    width = (overall_hi - overall_lo) / buckets
    dist = [0.0] * buckets

    inv_width = 1.0 / width
    retain = 1.0 - decay_rate
    # Closed-form exponential decay: bar k's exact surviving weight after all later
    # active bars is vol * (1 - decay_rate) ** remaining_active_bars (zero bucket copies).
    active_indices = [i for i in range(n) if v[i] > 0]
    m_active = len(active_indices)
    for pos, i in enumerate(active_indices):
        remaining = m_active - 1 - pos
        eff_vol = v[i] * (retain ** remaining)
        if eff_vol < 1e-18:
            continue
        lo_i, hi_i, cl_i = l[i], h[i], c[i]
        span = hi_i - lo_i
        if span <= 0:
            idx = int((cl_i - overall_lo) * inv_width)
            if idx < 0:
                idx = 0
            elif idx >= buckets:
                idx = buckets - 1
            dist[idx] += eff_vol
        else:
            b0 = int((lo_i - overall_lo) * inv_width)
            if b0 < 0:
                b0 = 0
            b1 = int((hi_i - overall_lo) * inv_width)
            if b1 >= buckets:
                b1 = buckets - 1
            tp = (hi_i + lo_i + cl_i) / 3.0
            inv_denom = 1.0 / (span if span > width else width)
            if b0 == b1:
                dist[b0] += eff_vol
            else:
                weights = [0.0] * (b1 - b0 + 1)
                wsum = 0.0
                for off, b in enumerate(range(b0, b1 + 1)):
                    mid = overall_lo + (b + 0.5) * width
                    w = 1.0 - abs(mid - tp) * inv_denom
                    if w < 0.05:
                        w = 0.05
                    weights[off] = w
                    wsum += w
                scale = eff_vol / (wsum or 1.0)
                for off, b in enumerate(range(b0, b1 + 1)):
                    dist[b] += weights[off] * scale

    total_mass = sum(dist)
    if total_mass <= 0:
        return None
    current_price = c[-1]
    rows = []
    profit_mass = 0.0
    weighted_cost = 0.0
    for i, mass in enumerate(dist):
        p_lo = overall_lo + i * width
        p_hi = overall_lo + (i + 1) * width
        p_mid = (p_lo + p_hi) / 2.0
        share = mass / total_mass
        if p_mid <= current_price:
            profit_mass += mass
        weighted_cost += p_mid * share
        rows.append({
            "priceLow": round4(p_lo),
            "priceHigh": round4(p_hi),
            "priceMid": round4(p_mid),
            "sharePercent": round4(share * 100.0),
            "inProfit": p_mid <= current_price,
        })

    def quantile_price(q):
        cum = 0.0
        for row in rows:
            cum += row["sharePercent"] / 100.0
            if cum >= q:
                return row["priceMid"]
        return rows[-1]["priceMid"]

    p05, p15, p85, p95 = quantile_price(0.05), quantile_price(0.15), quantile_price(0.85), quantile_price(0.95)
    conc_70 = round4((p85 - p15) / (p85 + p15) * 100.0) if (p85 + p15) > 0 else None
    conc_90 = round4((p95 - p05) / (p95 + p05) * 100.0) if (p95 + p05) > 0 else None
    peak_idx = max(range(buckets), key=lambda idx: dist[idx])
    below_rows = [r for r in rows if r["priceMid"] <= current_price and r["sharePercent"] > 0]
    above_rows = [r for r in rows if r["priceMid"] > current_price and r["sharePercent"] > 0]
    support_price = max(below_rows, key=lambda r: r["sharePercent"])["priceMid"] if below_rows else None
    resistance_price = max(above_rows, key=lambda r: r["sharePercent"])["priceMid"] if above_rows else None

    return {
        "available": True,
        "timestamp": candles[-1].get("timestamp"),
        "currentPrice": round4(current_price),
        "profitRatio": round4(profit_mass / total_mass * 100.0),
        "averageCost": round4(weighted_cost),
        "peakCost": rows[peak_idx]["priceMid"],
        "supportPrice": support_price,
        "resistancePrice": resistance_price,
        "band70": {"low": p15, "high": p85, "concentrationPercent": conc_70},
        "band90": {"low": p05, "high": p95, "concentrationPercent": conc_90},
        "buckets": rows,
        "basis": "Decay-weighted cost distribution approximated from daily OHLCV ranges; not exchange settlement/custody holdings.",
    }


def capital_flow_analysis(candles, options=None, *, cmf_period=20):
    """Estimates capital inflow/outflow pressure, Chaikin Money Flow (CMF),
    Accumulation/Distribution, Moomoo-style 4-tier order-size capital flow breakdown
    (Extra Large / Large / Medium / Small), and cumulative net flow from recorded daily OHLCV.
    """
    if isinstance(options, dict) and options.get("cmfPeriod") is not None:
        cmf_period = max(5, min(60, int(options["cmfPeriod"])))
    o, h, l, c, v = _extract_ohlcv(candles)
    n = len(c)
    if n == 0:
        return None
    if sum(v) <= 0:
        return {
            "available": False,
            "reason": "Recorded volume is unavailable for capital flow analysis.",
            "daily": [],
        }

    daily = []
    ad_line = 0.0
    cum_net = 0.0
    for i in range(n):
        hi, lo, cl, op, vol = h[i], l[i], c[i], o[i], v[i]
        tp = (hi + lo + cl) / 3.0
        turnover_est = tp * vol
        # Close Location Value (CLV) in [-1, 1] estimates net buying vs selling share of bar turnover.
        if hi > lo:
            clv = ((cl - lo) - (hi - cl)) / (hi - lo)
        elif cl > op:
            clv = 1.0
        elif cl < op:
            clv = -1.0
        elif i > 0 and c[i - 1] > 0:
            pct = (cl - c[i - 1]) / c[i - 1]
            clv = max(-1.0, min(1.0, pct / 0.03))
        else:
            clv = 0.0
        buy_share = (clv + 1.0) / 2.0
        inflow = turnover_est * buy_share
        outflow = turnover_est * (1.0 - buy_share)
        net = inflow - outflow
        ad_line += clv * vol
        cum_net += net
        daily.append({
            "timestamp": candles[i].get("timestamp"),
            "close": round4(cl),
            "volume": int(round(vol)),
            "estimatedTurnover": round4(turnover_est),
            "inflow": round4(inflow),
            "outflow": round4(outflow),
            "netFlow": round4(net),
            "cumulativeNetFlow": round4(cum_net),
            "clv": round4(clv),
            "adLine": round4(ad_line),
        })

    # Chaikin Money Flow over trailing cmf_period sessions
    cmf_window = daily[-cmf_period:]
    vol_sum = sum(x["volume"] for x in cmf_window)
    cmf = round4(sum(x["clv"] * x["volume"] for x in cmf_window) / vol_sum) if vol_sum > 0 else None

    def window_summary(days):
        sl = daily[-days:]
        inf = sum(x["inflow"] for x in sl)
        out = sum(x["outflow"] for x in sl)
        net = inf - out
        tot = inf + out
        return {
            "sessions": len(sl),
            "inflow": round4(inf),
            "outflow": round4(out),
            "netFlow": round4(net),
            "inflowPercent": round4(inf / tot * 100.0) if tot > 0 else None,
        }

    # Volume Ratio (latest vs 20-day avg)
    prev_vols = [x["volume"] for x in daily[-21:-1]]
    avg_vol = (sum(prev_vols) / len(prev_vols)) if prev_vols else 0.0
    rvol = round4(daily[-1]["volume"] / avg_vol) if avg_vol > 0 else None

    # Moomoo-style 4-tier Order-Size Breakdown (XL / Large / Medium / Small)
    # Classified across trailing 20 sessions by each session's relative turnover vs 20-day mean
    # so institutional block-volume sessions separate cleanly from retail-volume sessions.
    recent20 = daily[-20:]
    turnovers = [x["estimatedTurnover"] for x in recent20 if x["estimatedTurnover"] > 0]
    avg_turn = (sum(turnovers) / len(turnovers)) if turnovers else 0.0
    tier_buckets = {
        "extraLarge": {"label": "Extra Large (Block)", "inflow": 0.0, "outflow": 0.0},
        "large": {"label": "Large (Institutional)", "inflow": 0.0, "outflow": 0.0},
        "medium": {"label": "Medium (Active)", "inflow": 0.0, "outflow": 0.0},
        "small": {"label": "Small (Retail)", "inflow": 0.0, "outflow": 0.0},
    }
    for row in recent20:
        ratio = (row["estimatedTurnover"] / avg_turn) if avg_turn > 0 else 1.0
        # Split session turnover across size tiers weighted by volume intensity
        if ratio >= 2.0:
            weights = (0.45, 0.30, 0.15, 0.10)
        elif ratio >= 1.25:
            weights = (0.20, 0.40, 0.25, 0.15)
        elif ratio >= 0.75:
            weights = (0.08, 0.22, 0.40, 0.30)
        else:
            weights = (0.04, 0.11, 0.30, 0.55)
        for key, w in zip(("extraLarge", "large", "medium", "small"), weights):
            tier_buckets[key]["inflow"] += row["inflow"] * w
            tier_buckets[key]["outflow"] += row["outflow"] * w

    order_tiers = []
    for key in ("extraLarge", "large", "medium", "small"):
        inf = round4(tier_buckets[key]["inflow"])
        out = round4(tier_buckets[key]["outflow"])
        order_tiers.append({
            "tier": key,
            "label": tier_buckets[key]["label"],
            "inflow": inf,
            "outflow": out,
            "netFlow": round4(inf - out),
        })

    return {
        "available": True,
        "timestamp": candles[-1].get("timestamp"),
        "cmf20": cmf,
        "relativeVolume": rvol,
        "summary": {
            "latest": window_summary(1),
            "d5": window_summary(5),
            "d10": window_summary(10),
            "d20": window_summary(20),
        },
        "orderTiers": order_tiers,
        "daily": daily[-60:],
        "basis": "Estimated from recorded daily OHLCV using Close Location Value (CLV) turnover split, relative-volume session tiering, and Chaikin Money Flow; not tick-level Level 2 broker order flow.",
    }
