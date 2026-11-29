"""Moomoo-inspired AI Market Monitor & Snapshot Breadth Engine
(CAIMonitorMarketStrategy + ADD/ADR breadth + anomaly detection).

Uses recorded latest quotes and optional prior stats only — never fabricates
order-book prints or intraday volume anomalies without recorded volume.
"""
from .numbers import finite, round4


def _detect_anomalies(row):
    signals = []
    chg = row.get("changePercent")
    if finite(chg):
        if chg >= 7.0:
            signals.append({"code": "LIMIT_OR_SURGE", "label": "Strong Surge (>=7%)", "bias": "bullish"})
        elif chg >= 4.0:
            signals.append({"code": "RAPID_RALLY", "label": "Rapid Rally (>=4%)", "bias": "bullish"})
        elif chg <= -7.0:
            signals.append({"code": "SHARP_SELLOFF", "label": "Sharp Selloff (<=-7%)", "bias": "bearish"})
        elif chg <= -4.0:
            signals.append({"code": "RAPID_DROP", "label": "Rapid Drop (<=-4%)", "bias": "bearish"})

    # Amplitude = (High - Low) / PrevClose * 100
    high, low, prev, open_p, last = (
        row.get("high"), row.get("low"), row.get("previousClose"), row.get("open"), row.get("lastPrice")
    )
    if all(finite(x) and x > 0 for x in (high, low, prev)) and high >= low:
        amp = (high - low) / prev * 100.0
        if amp >= 6.0:
            signals.append({"code": "HIGH_AMPLITUDE", "label": f"High Amplitude ({round4(amp)}%)", "bias": "neutral"})

    # Session Open Gap vs Previous Close
    if all(finite(x) and x > 0 for x in (open_p, prev)):
        gap = (open_p - prev) / prev * 100.0
        if gap >= 2.5:
            signals.append({"code": "GAP_UP", "label": f"Gap Up (+{round4(gap)}%)", "bias": "bullish"})
        elif gap <= -2.5:
            signals.append({"code": "GAP_DOWN", "label": f"Gap Down ({round4(gap)}%)", "bias": "bearish"})

    # Relative Volume Spike (when avgVolume20d is provided)
    vol, avg_vol = row.get("volume"), row.get("avgVolume20d")
    if finite(vol) and finite(avg_vol) and avg_vol > 0 and vol / avg_vol >= 2.0:
        signals.append({"code": "VOLUME_SURGE", "label": f"Volume Surge ({round4(vol / avg_vol)}x)", "bias": "neutral"})

    # 52-Week Breakout / Breakdown
    hi52, lo52 = row.get("week52High"), row.get("week52Low")
    if finite(last) and finite(hi52) and hi52 > 0 and last >= hi52 * 0.995:
        signals.append({"code": "HIGH_52W", "label": "52-Week High", "bias": "bullish"})
    if finite(last) and finite(lo52) and lo52 > 0 and last <= lo52 * 1.005:
        signals.append({"code": "LOW_52W", "label": "52-Week Low", "bias": "bearish"})

    return signals


def analyse_market(rows):
    if not isinstance(rows, list) or len(rows) > 2000:
        raise ValueError("market snapshot limit")
    valid = [r for r in rows if finite(r.get("changePercent"))]
    labels = ["≤−7%", "−7–−5%", "−5–−3%", "−3–0%", "0%", "0–3%", "3–5%", "5–7%", "≥7%"]
    counts = [0] * 9
    for r in valid:
        v = r["changePercent"]
        index = (
            4 if v == 0 else
            next(i for i, b in enumerate([-7, -5, -3, 0]) if v <= b) if v < 0 else
            5 if v < 3 else 6 if v < 5 else 7 if v < 7 else 8
        )
        counts[index] += 1

    advancing = sum(r["changePercent"] > 0 for r in valid)
    declining = sum(r["changePercent"] < 0 for r in valid)
    unchanged = sum(r["changePercent"] == 0 for r in valid)
    add = advancing - declining
    adr = round4(advancing / declining) if declining > 0 else (None if advancing == 0 else float(advancing))

    names = list(dict.fromkeys(r.get("sector") if r.get("sector") is not None else "Other" for r in valid))
    sectors = []
    for name in names:
        members = [r for r in valid if (r.get("sector") if r.get("sector") is not None else "Other") == name]
        total = sum(r["changePercent"] for r in members)
        cap_members = [r for r in members if finite(r.get("marketCap")) and r["marketCap"] > 0]
        cap_sum = sum(r["marketCap"] for r in cap_members)
        cap_weighted = (
            round4(sum(r["changePercent"] * r["marketCap"] for r in cap_members) / cap_sum)
            if cap_sum > 0 else None
        )
        sectors.append({
            "name": name,
            "changePercent": total / len(members),
            "capWeightedChangePercent": cap_weighted,
            "coverage": len(members),
            "advancing": sum(r["changePercent"] > 0 for r in members),
            "declining": sum(r["changePercent"] < 0 for r in members),
            "symbols": [r["symbol"] for r in members],
        })
    sectors.sort(key=lambda r: -r["changePercent"])

    monitor_items = []
    anomalies = []
    for r in sorted(valid, key=lambda x: -abs(x["changePercent"]))[:20]:
        sigs = _detect_anomalies(r)
        primary = "Large session move" if abs(r["changePercent"]) >= 5 else "Session movement"
        monitor_items.append({**r, "signal": primary, "anomalies": sigs})
    for r in valid:
        sigs = _detect_anomalies(r)
        if sigs:
            anomalies.append({
                "symbol": r.get("symbol"),
                "sector": r.get("sector"),
                "lastPrice": r.get("lastPrice"),
                "changePercent": r.get("changePercent"),
                "signals": sigs,
            })
    anomalies.sort(key=lambda a: (-len(a["signals"]), -abs(a["changePercent"])))

    return {
        "coverage": len(valid),
        "advancing": advancing,
        "declining": declining,
        "unchanged": unchanged,
        "breadth": {
            "advanceDeclineDiff": add,
            "advanceDeclineRatio": adr,
            "advancePercent": round4(advancing / len(valid) * 100.0) if valid else None,
        },
        "distribution": [{"label": label, "count": counts[i]} for i, label in enumerate(labels)],
        "sectors": sectors,
        "monitor": monitor_items,
        "anomalies": anomalies[:30],
        "methodology": "Equal-weight and market-cap-weighted sector returns plus Moomoo-style session breadth/anomaly detection from latest published quotes; not tick-level block-trade tape.",
    }
