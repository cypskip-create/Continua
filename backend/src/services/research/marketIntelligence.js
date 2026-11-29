/** Moomoo-inspired AI Market Monitor & Snapshot Breadth Engine.
 *  Uses recorded latest quotes only; missing/nonfinite observations never count as flat. */
function round4(n) {
    return Math.round(n * 10_000) / 10_000;
}
function detectAnomalies(r) {
    const signals = [];
    const chg = r.changePercent;
    if (Number.isFinite(chg)) {
        if (chg >= 7) signals.push({ code: "LIMIT_OR_SURGE", label: "Strong Surge (>=7%)", bias: "bullish" });
        else if (chg >= 4) signals.push({ code: "RAPID_RALLY", label: "Rapid Rally (>=4%)", bias: "bullish" });
        else if (chg <= -7) signals.push({ code: "SHARP_SELLOFF", label: "Sharp Selloff (<=-7%)", bias: "bearish" });
        else if (chg <= -4) signals.push({ code: "RAPID_DROP", label: "Rapid Drop (<=-4%)", bias: "bearish" });
    }
    if (Number.isFinite(r.high) && Number.isFinite(r.low) && Number.isFinite(r.previousClose) && r.previousClose > 0 && r.high >= r.low) {
        const amp = ((r.high - r.low) / r.previousClose) * 100;
        if (amp >= 6) signals.push({ code: "HIGH_AMPLITUDE", label: `High Amplitude (${round4(amp)}%)`, bias: "neutral" });
    }
    if (Number.isFinite(r.open) && Number.isFinite(r.previousClose) && r.previousClose > 0) {
        const gap = ((r.open - r.previousClose) / r.previousClose) * 100;
        if (gap >= 2.5) signals.push({ code: "GAP_UP", label: `Gap Up (+${round4(gap)}%)`, bias: "bullish" });
        else if (gap <= -2.5) signals.push({ code: "GAP_DOWN", label: `Gap Down (${round4(gap)}%)`, bias: "bearish" });
    }
    if (Number.isFinite(r.volume) && Number.isFinite(r.avgVolume20d) && r.avgVolume20d > 0 && r.volume / r.avgVolume20d >= 2) {
        signals.push({ code: "VOLUME_SURGE", label: `Volume Surge (${round4(r.volume / r.avgVolume20d)}x)`, bias: "neutral" });
    }
    if (Number.isFinite(r.lastPrice) && Number.isFinite(r.week52High) && r.week52High > 0 && r.lastPrice >= r.week52High * 0.995) {
        signals.push({ code: "HIGH_52W", label: "52-Week High", bias: "bullish" });
    }
    if (Number.isFinite(r.lastPrice) && Number.isFinite(r.week52Low) && r.week52Low > 0 && r.lastPrice <= r.week52Low * 1.005) {
        signals.push({ code: "LOW_52W", label: "52-Week Low", bias: "bearish" });
    }
    return signals;
}
export function analyseMarket(rows) {
    const valid = rows.filter((r) => r.changePercent != null && Number.isFinite(r.changePercent));
    const boundaries = [-7, -5, -3, 0, 3, 5, 7];
    const labels = ["≤−7%", "−7–−5%", "−5–−3%", "−3–0%", "0%", "0–3%", "3–5%", "5–7%", "≥7%"];
    const counts = labels.map(() => 0);
    for (const r of valid) {
        const value = r.changePercent;
        const index = value === 0
            ? 4
            : value < 0
                ? boundaries.slice(0, 4).findIndex((b) => value <= b)
                : value < 3 ? 5 : value < 5 ? 6 : value < 7 ? 7 : 8;
        counts[index] = (counts[index] ?? 0) + 1;
    }
    const advancing = valid.filter((r) => r.changePercent > 0).length;
    const declining = valid.filter((r) => r.changePercent < 0).length;
    const unchanged = valid.filter((r) => r.changePercent === 0).length;
    const sectors = [...new Set(valid.map((r) => r.sector ?? "Other"))]
        .map((name) => {
            const members = valid.filter((r) => (r.sector ?? "Other") === name);
            const capMembers = members.filter((r) => Number.isFinite(r.marketCap) && r.marketCap > 0);
            const capSum = capMembers.reduce((s, r) => s + r.marketCap, 0);
            return {
                name,
                changePercent: members.reduce((s, r) => s + r.changePercent, 0) / members.length,
                capWeightedChangePercent: capSum > 0 ? round4(capMembers.reduce((s, r) => s + r.changePercent * r.marketCap, 0) / capSum) : null,
                coverage: members.length,
                advancing: members.filter((r) => r.changePercent > 0).length,
                declining: members.filter((r) => r.changePercent < 0).length,
                symbols: members.map((r) => r.symbol),
            };
        })
        .sort((a, b) => b.changePercent - a.changePercent);
    const anomalies = valid
        .map((r) => ({ symbol: r.symbol, sector: r.sector ?? null, lastPrice: r.lastPrice ?? null, changePercent: r.changePercent, signals: detectAnomalies(r) }))
        .filter((a) => a.signals.length > 0)
        .sort((a, b) => (b.signals.length - a.signals.length) || (Math.abs(b.changePercent) - Math.abs(a.changePercent)))
        .slice(0, 30);
    return {
        coverage: valid.length,
        advancing,
        declining,
        unchanged,
        breadth: {
            advanceDeclineDiff: advancing - declining,
            advanceDeclineRatio: declining > 0 ? round4(advancing / declining) : (advancing > 0 ? advancing : null),
            advancePercent: valid.length > 0 ? round4((advancing / valid.length) * 100) : null,
        },
        distribution: labels.map((label, i) => ({ label, count: counts[i] })),
        sectors,
        monitor: [...valid]
            .sort((a, b) => Math.abs(b.changePercent) - Math.abs(a.changePercent))
            .slice(0, 20)
            .map((r) => {
                const sigs = detectAnomalies(r);
                return {
                    ...r,
                    signal: Math.abs(r.changePercent) >= 5 ? "Large session move" : "Session movement",
                    anomalies: sigs,
                };
            }),
        anomalies,
        methodology: "Equal-weight and market-cap-weighted sector returns plus Moomoo-style session breadth/anomaly detection from latest published quotes; not tick-level block-trade tape.",
    };
}
