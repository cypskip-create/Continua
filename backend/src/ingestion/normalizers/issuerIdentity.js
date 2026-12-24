/** Legal suffix differences are not entity changes. Never drop Group,
 * country or subsidiary names, and never use fuzzy/substring matching. */
export function legalIssuerIdentity(value) {
    return value.toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9 ]/g, ' ').trim()
        .replace(/\s+(?:public limited company|plc|limited|ltd)$/, '').replace(/\s+/g, '');
}
export function issuerMastheadMatches(text, name) {
    const target = legalIssuerIdentity(name);
    return !!target && text.slice(0, 4000).split(/\r?\n/).some(line => {
        const trimmed = line.trim();
        const cut = trimmed.search(/\s+(?:audited|unaudited|consolidated|condensed|annual|financial|results)\b/i);
        const masthead = cut >= 0 ? trimmed.slice(0, cut) : trimmed;
        return legalIssuerIdentity(masthead) === target;
    });
}
