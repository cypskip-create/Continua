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
        equity = p.get("totalEquity")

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
        equity = p.get("totalEquity")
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
    mean, std, and current percentile rank) from historical ratio observations.
    """
    vals = sorted(p["ratio"] for p in (points or []) if isinstance(p, dict) and positive(p.get("ratio")))
    n = len(vals)
    if n < 3:
        return None

    def percentile(q):
        pos = q * (n - 1)
        lo = int(math.floor(pos))
        hi = int(math.ceil(pos))
        if lo == hi:
            return vals[lo]
        return vals[lo] + (vals[hi] - vals[lo]) * (pos - lo)

    current = next((p["ratio"] for p in reversed(points) if isinstance(p, dict) and positive(p.get("ratio"))), None)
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


def moat_and_health_summary(periods, *, sector_kind="general"):
    """Clean-room evidence-gated Economic Moat & Financial Health assessment
    (inspired by morningstar_rating_svr). Withholds verdicts when history is sparse.
    """
    dupont = dupont_analysis(periods)
    eff = operational_efficiency(periods)
    roes = [d["roePercent"] for d in dupont if finite(d.get("roePercent"))]
    margins = [d["netMarginPercent"] for d in dupont if finite(d.get("netMarginPercent"))]
    cash_convs = [e["cashConversionRatio"] for e in eff if finite(e.get("cashConversionRatio"))]

    avg_roe = round4(sum(roes[-5:]) / len(roes[-5:])) if roes else None
    avg_margin = round4(sum(margins[-5:]) / len(margins[-5:])) if margins else None
    avg_cash_conv = round4(sum(cash_convs[-3:]) / len(cash_convs[-3:])) if cash_convs else None

    moat_rating = None
    if len(roes) >= 3 and avg_roe is not None:
        consistency = sum(1 for r in roes[-5:] if r >= 15.0) / len(roes[-5:])
        if avg_roe >= 20.0 and consistency >= 0.8:
            moat_rating = "Wide"
        elif avg_roe >= 12.0 and consistency >= 0.6:
            moat_rating = "Narrow"
        else:
            moat_rating = "None"

    return {
        "sectorKind": sector_kind,
        "yearsObserved": len(dupont),
        "economicMoat": moat_rating,
        "averageRoePercent": avg_roe,
        "averageNetMarginPercent": avg_margin,
        "averageCashConversion": avg_cash_conv,
        "dupont": dupont,
        "efficiency": eff,
        "basis": "Derived strictly from recorded annual statements; moat label requires >=3 observed ROE years and is withheld when history is incomplete.",
    }
