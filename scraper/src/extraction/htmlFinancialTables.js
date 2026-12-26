import * as cheerio from "../utils/htmlDom.js";
/** Preserve real table columns/period headers; never guess units or fiscal years. */
export function extractHtmlFinancialTables(html) {
    const $ = cheerio.load(html);
    const tables = [];
    $('table').each((_, table) => {
        const rows = [];
        const headers = [];
        $(table).find('tr').each((_, tr) => {
            const cells = $(tr).children('th,td').map((_, cell) => {
                const copy = $(cell).clone();
                copy.find('br').replaceWith(' ');
                return copy.text().replace(/\s+/g, ' ').trim();
            }).get();
            if (cells.length < 2)
                return;
            if ($(tr).children('th').length > 1 || cells.slice(1).every((cell) => /^(?:(?:FY|Q[1-4]|H[12]|Dec|Mar|Jun|Sep)\s*)?(?:3[01]\s+(?:Dec|Mar|Jun|Sep)\s+)?20\d{2}(?:\s*(?:Shs|KES|KShs)?['’]?(?:000|M|B))?$/i.test(cell))) {
                headers.push(cells.join(' | '));
                return;
            }
            if (cells[0] && /[a-z]/i.test(cells[0]) && cells.slice(1).some((cell) => /^\(?-?\d[\d, .]*\)?(?:\s*[KMBT%])?$/i.test(cell)))
                rows.push({ label: cells[0], values: cells.slice(1) });
        });
        if (rows.length < 2)
            return;
        const caption = $(table).find('caption').text().trim() || null;
        const contextText = `${caption ?? ''} ${headers.join(' ')}`.toLowerCase();
        let unitScale = null;
        if (/(?:kshs?|kes|shs?)\s*['’]?\s*(?:billion|bn\b)/.test(contextText)) unitScale = 1e9;
        else if (/(?:kshs?|kes|shs?)\s*['’]?\s*(?:million|mn\b)/.test(contextText)) unitScale = 1e6;
        else if (/(?:kshs?|kes|shs?)\s*['’]?\s*000\b/.test(contextText) || /\bin\s+thousands\b/.test(contextText)) unitScale = 1e3;
        const entry = { title: caption, headerLine: headers.join('\n') || null, rows, method: 'html_table_v1', confidence: 0.7 };
        if (unitScale != null) entry.unitScale = unitScale;
        tables.push(entry);
    });
    return tables;
}
