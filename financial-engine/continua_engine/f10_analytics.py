"""Clean-room Moomoo F10 Deep Fundamentals Engine
(inspired by f10_svc, F10_figure_svr, morningstar_rating_svr & shikiho_svc).

Computes DuPont 3/5-factor ROE decomposition, operational efficiency ratios,
historical PE/PB/PS valuation bands & percentiles, and evidence-gated financial
health / economic moat indicators strictly from recorded filings.
"""
import math
from .numbers import divide, finite, positive, round4


def _pct(v):
    return round4(v * 100.0) if finite(v) else None


def _resolve_equity(p):
    eq = p.get("totalEquity")
    if finite(eq):
        return eq
    assets, liab = p.get("totalAssets"), p.get("totalLiabilities")
    if finite(assets) and finite(liab):
        return assets - liab
    return None


def dupont_analysis(periods):
    """Computes annual DuPont 3-factor and 5-factor ROE decomposition per fiscal year."""
    if not isinstance(periods, list):
        return []
    ordered = sorted(periods, key=lambda p: (p.get("fiscalYear") or 0, p.get("periodEnd") or ""))
    out = []
    for p in ordered:
        rev = p.get("revenue")
        ni = p.get("netIncome")
        ebit = p.get("operatingIncome") or p.get("ebit")
        ebt = p.get("profitBeforeTax") or p.get("pretaxIncome")
        assets = p.get("totalAssets")
        equity = _resolve_equity(p)

        net_margin = divide(ni, rev)
        asset_turnover = divide(rev, assets)
        equity_multiplier = divide(assets, equity) if positive(equity) else None
        roe_3f = (
            net_margin * asset_turnover * equity_multiplier
            if None not in (net_margin, asset_turnover, equity_multiplier)
            else divide(ni, equity) if positive(equity) else None
        )

        # 5-factor when EBIT and EBT are observed
        tax_burden = divide(ni, ebt) if positive(ebt) else None
        interest_burden = divide(ebt, ebit) if positive(ebit) else None
        ebit_margin = divide(ebit, rev) if positive(rev) else None

        out.append({
            "fiscalYear": p.get("fiscalYear"),
            "periodEnd": p.get("periodEnd"),
            "currency": p.get("currency"),
            "roePercent": _pct(roe_3f),
            "netMarginPercent": _pct(net_margin),
            "assetTurnover": round4(asset_turnover) if finite(asset_turnover) else None,
            "equityMultiplier": round4(equity_multiplier) if finite(equity_multiplier) else None,
            "taxBurden": round4(tax_burden) if finite(tax_burden) else None,
            "interestBurden": round4(interest_burden) if finite(interest_burden) else None,
            "ebitMarginPercent": _pct(ebit_margin),
        })
    return out


def operational_efficiency(periods):
    """Moomoo F10_figure_svr Operational Efficiency & Cash Quality series."""
    if not isinstance(periods, list):
        return []
    ordered = sorted(periods, key=lambda p: (p.get("fiscalYear") or 0, p.get("periodEnd") or ""))
    out = []
    for p in ordered:
        rev = p.get("revenue")
        ni = p.get("netIncome")
        ocf = p.get("operatingCashFlow")
        capex = p.get("capex")
        fcf = p.get("freeCashFlow")
        if fcf is None and finite(ocf) and finite(capex):
            fcf = ocf - abs(capex)
        equity = _resolve_equity(p)
        assets = p.get("totalAssets")
        debt = p.get("totalDebt")
        cash = p.get("cash")
        divs = p.get("dividendsPaid")

        cash_conversion = divide(ocf, ni) if positive(ni) else None
        fcf_margin = divide(fcf, rev) if positive(rev) else None
        roe = divide(ni, equity) if positive(equity) else None
        payout = divide(abs(divs), ni) if finite(divs) and positive(ni) else None
        retention = (1.0 - payout) if finite(payout) else None
        sgr = (roe * retention) if finite(roe) and finite(retention) else None
        net_debt = (debt - cash) if finite(debt) and finite(cash) else None
        debt_to_assets = divide(debt, assets) if positive(assets) else None

        out.append({
            "fiscalYear": p.get("fiscalYear"),
            "periodEnd": p.get("periodEnd"),
            "cashConversionRatio": round4(cash_conversion) if finite(cash_conversion) else None,
            "fcfMarginPercent": _pct(fcf_margin),
            "sustainableGrowthRatePercent": _pct(sgr),
            "retentionRatioPercent": _pct(retention),
            "debtToAssetsPercent": _pct(debt_to_assets),
            "netDebt": round4(net_debt) if finite(net_debt) else None,
        })
    return out


def valuation_bands(points):
    """Computes Moomoo-style PE/PB/PS valuation bands (min, p20, median, p80, max,
    mean, std, and current percentile rank) from historical ratio observations
    (either dicts with 'ratio' or compact numeric lists).
    """
    vals = []
    current = None
    for p in (points or ()):
        r = p.get("ratio") if isinstance(p, dict) else p
        if positive(r):
            rf = float(r)
            vals.append(rf)
            current = rf
    n = len(vals)
    if n < 2:
        return None
    vals.sort()

    def percentile(q):
        pos = q * (n - 1)
        lo = int(math.floor(pos))
        hi = int(math.ceil(pos))
        if lo == hi:
            return vals[lo]
        return vals[lo] + (vals[hi] - vals[lo]) * (pos - lo)

    mean = sum(vals) / n
    sd = math.sqrt(sum((x - mean) ** 2 for x in vals) / n)
    rank = (sum(1 for x in vals if x <= current) / n * 100.0) if current is not None else None
    zone = (
        "Deep Value" if rank is not None and rank <= 20 else
        "Below Median" if rank is not None and rank <= 45 else
        "Fair Range" if rank is not None and rank <= 65 else
        "Above Median" if rank is not None and rank <= 85 else
        "Elevated" if rank is not None else None
    )
    return {
        "observations": n,
        "current": round4(current) if current is not None else None,
        "percentileRank": round4(rank) if rank is not None else None,
        "zone": zone,
        "min": round4(vals[0]),
        "p20": round4(percentile(0.20)),
        "median": round4(percentile(0.50)),
        "p80": round4(percentile(0.80)),
        "max": round4(vals[-1]),
        "mean": round4(mean),
        "plusOneStd": round4(mean + sd),
        "minusOneStd": round4(max(0.0, mean - sd)),
    }


def moat_and_health_summary(periods, sector_kind="general"):
    """Clean-room Economic Moat, Financial Health, Capital Allocation,
    and Uncertainty assessment (inspired by Moomoo morningstar_rating_svr).
    Computes ratings from 1+ years of recorded statements so low-data issuers still receive a clear profile.
    """
    sector_kind = "financial" if str(sector_kind or "").strip().lower() in ("financial", "banking", "bank", "insurance", "financial services") else "general"
    dupont = dupont_analysis(periods)
    eff = operational_efficiency(periods)
    roes = [d["roePercent"] for d in dupont if finite(d.get("roePercent"))]
    margins = [d["netMarginPercent"] for d in dupont if finite(d.get("netMarginPercent"))]
    cash_convs = [e["cashConversionRatio"] for e in eff if finite(e.get("cashConversionRatio"))]
    fcf_margins = [e["fcfMarginPercent"] for e in eff if finite(e.get("fcfMarginPercent"))]
    debt_ratios = [e["debtToAssetsPercent"] for e in eff if finite(e.get("debtToAssetsPercent"))]
    sgrs = [e["sustainableGrowthRatePercent"] for e in eff if finite(e.get("sustainableGrowthRatePercent"))]

    recent_roes = roes[-5:]
    recent_margins = margins[-5:]
    recent_cc = cash_convs[-3:]
    avg_roe = round4(sum(recent_roes) / len(recent_roes)) if recent_roes else None
    avg_margin = round4(sum(recent_margins) / len(recent_margins)) if recent_margins else None
    avg_cash_conv = round4(sum(recent_cc) / len(recent_cc)) if recent_cc else None
    latest_debt_assets = debt_ratios[-1] if debt_ratios else None
    latest_fcf_margin = fcf_margins[-1] if fcf_margins else None
    latest_sgr = sgrs[-1] if sgrs else None

    moat_rating = None
    if len(roes) >= 1 and avg_roe is not None:
        consistency = sum(1 for r in recent_roes if r >= 15.0) / len(recent_roes)
        if avg_roe >= 20.0 and consistency >= 0.8 and len(roes) >= 2:
            moat_rating = "Wide"
        elif avg_roe >= 12.0 and consistency >= 0.5:
            moat_rating = "Narrow"
        else:
            moat_rating = "None"
    elif avg_margin is not None:
        moat_rating = "Narrow" if avg_margin >= 15.0 else "None"

    # Financial Health: Strong / Moderate / Weak from profitability consistency,
    # cash conversion and balance-sheet leverage (bank-aware thresholds).
    financial_health = None
    health_signals = []
    if recent_margins:
        profitable_ratio = sum(1 for m in recent_margins if m > 0) / len(recent_margins)
        health_signals.append(2 if profitable_ratio >= 0.8 else 1 if profitable_ratio >= 0.5 else 0)
    if avg_cash_conv is not None:
        health_signals.append(2 if avg_cash_conv >= 0.9 else 1 if avg_cash_conv >= 0.5 else 0)
    if latest_debt_assets is not None:
        hi_limit = 92.0 if sector_kind == "financial" else 65.0
        lo_limit = 82.0 if sector_kind == "financial" else 40.0
        health_signals.append(2 if latest_debt_assets <= lo_limit else 1 if latest_debt_assets <= hi_limit else 0)
    if len(health_signals) >= 1:
        avg_h = sum(health_signals) / len(health_signals)
        financial_health = "Strong" if avg_h >= 1.5 else "Moderate" if avg_h >= 0.8 else "Weak"

    # Capital Allocation: Exemplary / Standard / Poor / Not Rated
    capital_allocation = "Not Rated"
    if len(roes) >= 1 and avg_roe is not None:
        cap_score = 0
        cap_checks = 0
        cap_score += 2 if avg_roe >= 18.0 else 1 if avg_roe >= 10.0 else 0
        cap_checks += 1
        if latest_fcf_margin is not None:
            cap_score += 2 if latest_fcf_margin >= 10.0 else 1 if latest_fcf_margin > 0 else 0
            cap_checks += 1
        if latest_sgr is not None:
            cap_score += 2 if latest_sgr >= 8.0 else 1 if latest_sgr > 0 else 0
            cap_checks += 1
        avg_cap = cap_score / cap_checks
        capital_allocation = "Exemplary" if avg_cap >= 1.6 else "Standard" if avg_cap >= 0.9 else "Poor"

    # Fair Value Uncertainty: Low / Medium / High / Very High from observed earnings & ROE volatility
    uncertainty = None
    if len(recent_margins) >= 2:
        m_mean = sum(recent_margins) / len(recent_margins)
        m_sd = math.sqrt(sum((x - m_mean) ** 2 for x in recent_margins) / len(recent_margins))
        r_sd = (
            math.sqrt(sum((x - avg_roe) ** 2 for x in recent_roes) / len(recent_roes))
            if len(recent_roes) >= 2 and avg_roe is not None
            else 0.0
        )
        dispersion = max(m_sd, r_sd * 0.6)
        if dispersion <= 3.0 and min(recent_margins) > 0:
            uncertainty = "Low"
        elif dispersion <= 7.0 and min(recent_margins) > 0:
            uncertainty = "Medium"
        elif dispersion <= 14.0:
            uncertainty = "High"
        else:
            uncertainty = "Very High"
    elif len(recent_margins) == 1:
        uncertainty = "Medium" if recent_margins[0] > 0 else "High"

    bulls_say = []
    bears_say = []
    if avg_roe is not None:
        if avg_roe >= 15.0:
            bulls_say.append(f"Consistent capital efficiency with {avg_roe:.1f}% average ROE across {len(recent_roes)} fiscal year(s).")
        elif avg_roe < 8.0:
            bears_say.append(f"Subdued average ROE of {avg_roe:.1f}% limits internal compounding.")
    if avg_margin is not None:
        if avg_margin >= 15.0:
            bulls_say.append(f"Strong profitability with {avg_margin:.1f}% average net margin.")
        elif avg_margin < 5.0:
            bears_say.append(f"Thin {avg_margin:.1f}% average net margin leaves limited cushion against cost shocks.")
    if avg_cash_conv is not None:
        if avg_cash_conv >= 0.95:
            bulls_say.append(f"Healthy earnings quality with {avg_cash_conv:.2f}× operating cash flow to net income.")
        elif avg_cash_conv < 0.6:
            bears_say.append(f"Weak cash conversion ({avg_cash_conv:.2f}× OCF/net income) warrants working-capital scrutiny.")
    if latest_fcf_margin is not None:
        if latest_fcf_margin >= 8.0:
            bulls_say.append(f"Positive free-cash-flow generation at {latest_fcf_margin:.1f}% of revenue.")
        elif latest_fcf_margin < 0:
            bears_say.append(f"Negative latest free-cash-flow margin ({latest_fcf_margin:.1f}%) increases external funding reliance.")
    if latest_debt_assets is not None and sector_kind != "financial":
        if latest_debt_assets <= 35.0:
            bulls_say.append(f"Conservative balance sheet with debt at {latest_debt_assets:.1f}% of total assets.")
        elif latest_debt_assets >= 65.0:
            bears_say.append(f"Elevated leverage with debt representing {latest_debt_assets:.1f}% of total assets.")
    if len(recent_margins) >= 2:
        delta = recent_margins[-1] - recent_margins[-2]
        if delta >= 1.5:
            bulls_say.append(f"Net margin expanded by +{delta:.1f} percentage points in the latest fiscal year.")
        elif delta <= -1.5:
            bears_say.append(f"Net margin compressed by {delta:.1f} percentage points in the latest fiscal year.")

    return {
        "sectorKind": sector_kind,
        "yearsObserved": len(dupont),
        "economicMoat": moat_rating,
        "financialHealth": financial_health,
        "capitalAllocation": capital_allocation,
        "uncertainty": uncertainty,
        "bullsSay": bulls_say,
        "bearsSay": bears_say,
        "averageRoePercent": avg_roe,
        "averageNetMarginPercent": avg_margin,
        "averageCashConversion": avg_cash_conv,
        "dupont": dupont,
        "efficiency": eff,
        "basis": "Derived strictly from recorded annual statements; ratings require multi-year filing coverage and are withheld when history is incomplete.",
    }


def f10_bundle(periods, prices=None, sector_kind="general"):
    """Single-RPC F10 bundle combining DuPont, efficiency, 5Y valuation bands
    (either a single list or a dict of ratio -> series), and sector-aware moat/health.
    """
    moat = moat_and_health_summary(periods, sector_kind=sector_kind)
    if isinstance(prices, dict):
        bands_by_ratio = {k: valuation_bands(v) for k, v in prices.items()}
        return {
            "dupont": moat["dupont"],
            "efficiency": moat["efficiency"],
            "valuationBands": bands_by_ratio.get("pe"),
            "valuationBandsByRatio": bands_by_ratio,
            "moatHealth": moat,
        }
    bands = valuation_bands(prices or [])
    return {
        "dupont": moat["dupont"],
        "efficiency": moat["efficiency"],
        "valuationBands": bands,
        "moatHealth": moat,
    }
