/**
 * Financial table extraction from plain extracted text (§6, §34-35 of the
 * original spec). This does NOT use pdf-parse v2's built-in `getTable()`
 * — tested against several synthetic table PDFs (bordered and borderless)
 * and it returned empty results for both, so it isn't something to
 * depend on here. This heuristic instead works off the plain text
 * extractPdfText() already produces.
 *
 * The heuristic: a financial statement row is reliably "a label followed
 * by one or more numeric-looking values" (e.g. "Revenue 359,433
 * 340,120", "Cost of sales (101,216) (95,400)"). Consecutive rows
 * matching that shape are grouped into a table. The line immediately
 * above the first row is captured as context (`headerLine`) but
 * deliberately NOT split into per-column headers — without real x/y
 * character positions (which this text-based approach doesn't have),
 * confidently mapping header words to columns isn't possible, and
 * guessing would violate §37 ("do NOT silently fix/assume — flag
 * instead"). Downstream (continua-data) can do proper column alignment
 * against the raw row values if needed.
 */
// Matches financial-style numeric tokens: optional leading '(' or '-'
// (negative/loss notation), digits with optional thousands separators
// and decimals, optional trailing ')' or '%'. Deliberately does NOT
// require a currency symbol — most rows in these PDFs are bare numbers
// under a currency/unit heading stated once above the table (§35).
const NUMERIC_TOKEN = /^\(?-?\d[\d,]*(\.\d+)?\)?%?$/;
const VALUE_CELL_TOKEN = /^(?:\(?-?\d[\d,]*(\.\d+)?\)?%?|[-–—])$/;
const MIN_ROWS_TO_COUNT_AS_TABLE = 2;
const TOC_LEADER = /\.\s*\.\s*\./;

function detectUnitScale(contextLines) {
    const joined = contextLines.join(" ").toLowerCase();
    if (/(?:kshs?|kes|shs?)\s*['’]?\s*(?:billion|bn|b\b)/.test(joined) || /\bin\s+billions\b/.test(joined)) return 1e9;
    if (/(?:kshs?|kes|shs?)\s*['’]?\s*(?:million|mn|m\b)/.test(joined) || /\bin\s+millions\b/.test(joined)) return 1e6;
    if (/(?:kshs?|kes|shs?)\s*['’]?\s*000\b/.test(joined) || /\bin\s+thousands\b/.test(joined) || /\(\s*(?:kes|kshs?|shs?)?\s*['’]?000\s*\)/.test(joined)) return 1e3;
    return null;
}

function detectYears(contextLines) {
    const found = [];
    for (const line of contextLines) {
        const matches = line.match(/\b20[0-3]\d\b/g);
        if (matches && matches.length >= 1) {
            for (const m of matches) {
                const yr = Number(m);
                if (!found.includes(yr)) found.push(yr);
            }
            if (found.length >= 2) break;
        }
    }
    return found.length ? found : null;
}

function parseRowCandidate(line) {
    if (TOC_LEADER.test(line))
        return null;
    const tokens = line.trim().split(/\s+/);
    if (tokens.length < 2)
        return null;
    // Peel numeric/placeholder tokens off the end; everything before them is the label.
    let splitIndex = tokens.length;
    for (let i = tokens.length - 1; i >= 0; i--) {
        if (VALUE_CELL_TOKEN.test(tokens[i])) {
            splitIndex = i;
        }
        else {
            break;
        }
    }
    const values = tokens.slice(splitIndex);
    const labelTokens = tokens.slice(0, splitIndex);
    if (values.length === 0 || labelTokens.length === 0)
        return null;
    // Require at least one genuine numeric value (not all dashes).
    if (!values.some((v) => NUMERIC_TOKEN.test(v)))
        return null;
    // A genuine row label shouldn't itself contain numeric-looking tokens
    // (e.g. a bare year). If it does, this is more likely a header line
    // that happens to end in something matching NUMERIC_TOKEN (like a unit
    // label "(KES 000)") than an actual data row.
    if (labelTokens.some((t) => NUMERIC_TOKEN.test(t)))
        return null;
    return { label: labelTokens.join(" "), values };
}
export function extractTablesFromText(text) {
    const lines = text.split("\n").map((l) => l.trim());
    const tables = [];
    let currentRows = [];
    let blockStartIndex = -1;
    const flush = (endIndex) => {
        if (currentRows.length >= MIN_ROWS_TO_COUNT_AS_TABLE) {
            const precedingLine = blockStartIndex > 0 ? lines[blockStartIndex - 1] : "";
            const isPrecedingLineARow = precedingLine ? parseRowCandidate(precedingLine) !== null : true;
            const headerLine = precedingLine && !isPrecedingLineARow ? precedingLine : null;
            const contextLines = [];
            let title = null;
            for (let i = blockStartIndex - 1; i >= Math.max(0, blockStartIndex - 4); i--) {
                const candidate = lines[i];
                if (!candidate)
                    continue;
                if (parseRowCandidate(candidate))
                    break;
                contextLines.push(candidate);
                if (!title && /[A-Z]{4,}/.test(candidate) && candidate.length < 120) {
                    title = candidate;
                }
            }
            const columnCounts = new Set(currentRows.map((r) => r.values.length));
            const consistentColumns = columnCounts.size === 1;
            const confidence = Math.min(0.85, (consistentColumns ? 0.5 : 0.3) + currentRows.length * 0.03);
            const unitScale = detectUnitScale(contextLines);
            const detectedYears = detectYears(contextLines);
            const entry = { title, headerLine, rows: currentRows, method: "line_heuristic_v1", confidence };
            if (unitScale != null) entry.unitScale = unitScale;
            if (detectedYears != null) entry.detectedYears = detectedYears;
            tables.push(entry);
        }
        currentRows = [];
        blockStartIndex = -1;
    };
    lines.forEach((line, index) => {
        const row = parseRowCandidate(line);
        if (row) {
            if (currentRows.length === 0)
                blockStartIndex = index;
            currentRows.push(row);
        }
        else {
            flush(index);
        }
    });
    flush(lines.length);
    return tables;
}
