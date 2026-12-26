export function annualRatioAt(periods, price, at, ratio) {
    const date = at.slice(0, 10);
    const eligible = (periods || []).filter(p => {
        if (!p || typeof p.fiscalYear !== 'number') return false;
        const endDate = p.periodEnd ? String(p.periodEnd).slice(0, 10) : `${p.fiscalYear}-12-31`;
        if (endDate > date) return false;
        if (p.reportedAt) {
            return String(p.reportedAt).slice(0, 10) <= date;
        }
        // Undated scraped annual statement: eligible once the post-year reporting window (Apr 1 next year) has passed.
        return `${p.fiscalYear + 1}-04-01` <= date;
    });
    const p = eligible.sort((a, b) => b.fiscalYear - a.fiscalYear || String(b.reportedAt ?? '').localeCompare(String(a.reportedAt ?? '')))[0];
    const positive = (n) => typeof n === 'number' && Number.isFinite(n) && n > 0;
    const finite = (n) => typeof n === 'number' && Number.isFinite(n);
    const eps = positive(p?.eps)
        ? p.eps
        : (positive(p?.sharesOutstanding) && finite(p?.netIncome) ? p.netIncome / p.sharesOutstanding : null);
    const shares = positive(p?.sharesOutstanding)
        ? p.sharesOutstanding
        : (positive(p?.netIncome) && positive(eps) ? p.netIncome / eps : null);
    const equity = finite(p?.totalEquity)
        ? p.totalEquity
        : (finite(p?.totalAssets) && finite(p?.totalLiabilities) ? p.totalAssets - p.totalLiabilities : null);
    const denominator = ratio === 'pe'
        ? eps
        : positive(shares)
            ? (ratio === 'pb' ? equity : p?.revenue) / shares
            : null;
    return { ratio: p && positive(price) && positive(denominator) ? price / denominator : null, price,
        fiscalYear: p?.fiscalYear ?? null, reportedAt: p?.reportedAt ?? null, denominator: positive(denominator) ? denominator : null,
        sourceUrls: p?.sourceUrls ?? [] };
}
