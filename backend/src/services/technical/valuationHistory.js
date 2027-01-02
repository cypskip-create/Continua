const isPositive = (n) => typeof n === 'number' && Number.isFinite(n) && n > 0;
const isFiniteNum = (n) => typeof n === 'number' && Number.isFinite(n);

function computeDenominators(p) {
    const eps = isPositive(p.eps)
        ? p.eps
        : (isPositive(p.sharesOutstanding) && isFiniteNum(p.netIncome) ? p.netIncome / p.sharesOutstanding : null);
    const shares = isPositive(p.sharesOutstanding)
        ? p.sharesOutstanding
        : (isPositive(p.netIncome) && isPositive(eps) ? p.netIncome / eps : null);
    const equity = isFiniteNum(p.totalEquity)
        ? p.totalEquity
        : (isFiniteNum(p.totalAssets) && isFiniteNum(p.totalLiabilities) ? p.totalAssets - p.totalLiabilities : null);
    const pb = isPositive(shares) && isFiniteNum(equity) ? equity / shares : null;
    const ps = isPositive(shares) && isFiniteNum(p.revenue) ? p.revenue / shares : null;
    return {
        pe: isPositive(eps) ? eps : null,
        pb: isPositive(pb) ? pb : null,
        ps: isPositive(ps) ? ps : null,
    };
}

function isNewerPeriod(cand, best) {
    if (!best) return true;
    if (cand.fiscalYear !== best.fiscalYear) return cand.fiscalYear > best.fiscalYear;
    if (cand.reportedAtStr === best.reportedAtStr) return false;
    return cand.reportedAtStr.localeCompare(best.reportedAtStr) > 0;
}

export function prepareAnnualPeriods(periods) {
    const prepared = [];
    if (!Array.isArray(periods)) return prepared;
    for (let i = 0; i < periods.length; i++) {
        const p = periods[i];
        if (!p || typeof p.fiscalYear !== 'number') continue;
        const endDate = p.periodEnd ? String(p.periodEnd).slice(0, 10) : `${p.fiscalYear}-12-31`;
        const availableDate = p.reportedAt
            ? String(p.reportedAt).slice(0, 10)
            : `${p.fiscalYear + 1}-04-01`;
        const effectiveDate = endDate > availableDate ? endDate : availableDate;
        prepared.push({
            effectiveDate,
            fiscalYear: p.fiscalYear,
            reportedAt: p.reportedAt ?? null,
            reportedAtStr: String(p.reportedAt ?? ''),
            sourceUrls: p.sourceUrls ?? [],
            denominators: computeDenominators(p),
        });
    }
    prepared.sort((a, b) => (a.effectiveDate < b.effectiveDate ? -1 : a.effectiveDate > b.effectiveDate ? 1 : 0));
    return prepared;
}

export function lookupPreparedRatio(prepared, price, at, ratio) {
    const date = at.slice(0, 10);
    let best = null;
    for (let i = 0; i < prepared.length; i++) {
        const cand = prepared[i];
        if (cand.effectiveDate > date) break;
        if (isNewerPeriod(cand, best)) best = cand;
    }
    const denom = best ? best.denominators[ratio] : null;
    return {
        ratio: best && isPositive(price) && denom !== null ? price / denom : null,
        price,
        fiscalYear: best?.fiscalYear ?? null,
        reportedAt: best?.reportedAt ?? null,
        denominator: denom,
        sourceUrls: best?.sourceUrls ?? [],
    };
}

export function sweepValuationSeries(prepared, dailyEntries, ratio) {
    const n = dailyEntries.length;
    const points = new Array(n);
    let pIdx = 0;
    const pLen = prepared.length;
    let best = null;
    for (let i = 0; i < n; i++) {
        const entry = dailyEntries[i];
        const date = entry.date;
        while (pIdx < pLen && prepared[pIdx].effectiveDate <= date) {
            const cand = prepared[pIdx++];
            if (isNewerPeriod(cand, best)) best = cand;
        }
        const denom = best ? best.denominators[ratio] : null;
        const price = entry.close;
        points[i] = {
            date,
            time: entry.time,
            ratio: best && price > 0 && denom !== null ? price / denom : null,
            price,
            fiscalYear: best?.fiscalYear ?? null,
            reportedAt: best?.reportedAt ?? null,
            denominator: denom,
            sourceUrls: best?.sourceUrls ?? [],
        };
    }
    return points;
}

export function sweepValuationRatiosOnly(prepared, dailyEntries, ratios) {
    const n = dailyEntries.length;
    const pLen = prepared.length;
    const out = {};
    for (let r = 0; r < ratios.length; r++) out[ratios[r]] = [];
    let pIdx = 0;
    let best = null;
    for (let i = 0; i < n; i++) {
        const entry = dailyEntries[i];
        const date = entry.date;
        while (pIdx < pLen && prepared[pIdx].effectiveDate <= date) {
            const cand = prepared[pIdx++];
            if (isNewerPeriod(cand, best)) best = cand;
        }
        if (!best) continue;
        const price = entry.close;
        if (!(price > 0)) continue;
        const denoms = best.denominators;
        for (let r = 0; r < ratios.length; r++) {
            const key = ratios[r];
            const denom = denoms[key];
            if (denom !== null) out[key].push(price / denom);
        }
    }
    return out;
}

export function annualRatioAt(periods, price, at, ratio) {
    const date = at.slice(0, 10);
    let best = null;
    let bestReportedStr = '';
    if (Array.isArray(periods)) {
        for (let i = 0; i < periods.length; i++) {
            const p = periods[i];
            if (!p || typeof p.fiscalYear !== 'number') continue;
            const endDate = p.periodEnd ? String(p.periodEnd).slice(0, 10) : `${p.fiscalYear}-12-31`;
            if (endDate > date) continue;
            const availableDate = p.reportedAt
                ? String(p.reportedAt).slice(0, 10)
                : `${p.fiscalYear + 1}-04-01`;
            if (availableDate > date) continue;
            const repStr = String(p.reportedAt ?? '');
            if (
                !best ||
                p.fiscalYear > best.fiscalYear ||
                (p.fiscalYear === best.fiscalYear && repStr !== bestReportedStr && repStr.localeCompare(bestReportedStr) > 0)
            ) {
                best = p;
                bestReportedStr = repStr;
            }
        }
    }
    const denominator = best ? computeDenominators(best)[ratio] : null;
    return {
        ratio: best && isPositive(price) && denominator !== null ? price / denominator : null,
        price,
        fiscalYear: best?.fiscalYear ?? null,
        reportedAt: best?.reportedAt ?? null,
        denominator,
        sourceUrls: best?.sourceUrls ?? [],
    };
}

