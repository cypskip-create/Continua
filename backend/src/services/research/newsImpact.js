/** Explain a linked article's topic without claiming a price forecast. */
export function newsImpact(headline, excerpt, symbols) {
    if (!symbols.length)
        return null;
    const text = `${headline} ${excerpt ?? ""}`;
    const topics = [
        [/\b(passenger dies|safety incident|flight disruption|flight cancellation|fleet grounded)\b/i, "Operational risk", "Reported airline operations or safety event. Relevance to the named issuer is established; a financial or price effect is not established by the headline alone."],
        [/\b(cbk|regulat\w*|compliance|fraud|cyber\w*|court|lawsuit)\b/i, "Regulation & risk", "May affect compliance obligations, operating risk or costs."],
        [/\b(dividend|payout|ex-dividend)\b/i, "Shareholder income", "May affect dividend income; verify the company's confirmed payment terms."],
        [/\b(earnings|profit|revenue|results|loss)\b/i, "Financial performance", "May change the financial inputs used in profitability and valuation analysis."],
        [/\b(acquisition|merger|expansion|partnership|stake|rights issue)\b/i, "Company development", "May affect the company's growth, ownership or capital requirements."],
    ];
    const match = topics.find(([pattern]) => pattern.test(text));
    const posHits = (text.match(/\b(surge|soar|rally|record profit|profit jumps?|profit rises?|dividend hike|higher dividend|upgrade|expansion|growth|beats?|strong earnings|outperform)\b/gi) ?? []).length;
    const negHits = (text.match(/\b(plunge|slump|loss|profit warns?|profit warning|drops?|falls?|declines?|cuts? dividend|default|fraud|lawsuit|grounded|downgrade|deficit|layoffs?)\b/gi) ?? []).length;
    const sentiment = posHits > negHits ? "positive" : negHits > posHits ? "negative" : "neutral";
    return { topic: match?.[1] ?? "Company news", sentiment, reason: match?.[2] ?? "The article mentions this holding or a known company brand; assess the source before drawing conclusions.", symbols, methodology: "Issuer/brand matching and rule-based topic/tone classification. Relevance is not a directional price prediction." };
}
