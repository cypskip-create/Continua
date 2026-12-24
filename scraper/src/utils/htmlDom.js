/**
 * Lightweight cheerio-compatible DOM facade backed by node-html-parser (css-select v7).
 * Eliminates vulnerable cheerio/domutils v3/parse5 v7 transitive chains while preserving
 * identical HTML and RSS/Atom XML parsing semantics.
 */
import { parse, HTMLElement } from "node-html-parser";

function unescapeSelector(selector) {
    return String(selector ?? "").trim().replace(/\\:/g, ":");
}

function splitSelectors(selector) {
    const out = [];
    let current = "";
    let bracket = 0;
    let quote = "";
    for (let i = 0; i < selector.length; i++) {
        const ch = selector[i];
        if (quote) {
            current += ch;
            if (ch === quote && selector[i - 1] !== "\\") quote = "";
            continue;
        }
        if (ch === "'" || ch === '"') {
            quote = ch;
            current += ch;
            continue;
        }
        if (ch === "[" || ch === "(") bracket++;
        else if (ch === "]" || ch === ")") bracket = Math.max(0, bracket - 1);
        if (ch === "," && bracket === 0) {
            if (current.trim()) out.push(current.trim());
            current = "";
            continue;
        }
        current += ch;
    }
    if (current.trim()) out.push(current.trim());
    return out;
}

function matchSingleSelector(el, sel, xmlMode) {
    if (!el || !(el instanceof HTMLElement)) return false;
    const raw = unescapeSelector(sel);
    if (!raw) return false;
    if (xmlMode) {
        const attrMatch = /^([a-z0-9_:-]+)\[([a-z0-9_:-]+)(?:([\^$*]?)=['"]?([^'"\]]+)['"]?)?\]$/i.exec(raw);
        if (attrMatch) {
            const [, tag, attr, op, val] = attrMatch;
            if ((el.rawTagName ?? "").toLowerCase() !== tag.toLowerCase()) return false;
            const actual = el.getAttribute(attr);
            if (actual == null) return false;
            if (!op) return true;
            if (op === "=") return actual === val;
            if (op === "^") return actual.startsWith(val);
            if (op === "$") return actual.endsWith(val);
            if (op === "*") return actual.includes(val);
            return false;
        }
        if (/^[a-z0-9_:-]+$/i.test(raw)) {
            return (el.rawTagName ?? "").toLowerCase() === raw.toLowerCase();
        }
    }
    try {
        return el.matches(raw);
    } catch {
        return false;
    }
}

function queryElements(rootNodes, selector, xmlMode) {
    const parts = splitSelectors(selector);
    const seen = new Set();
    const results = [];
    const add = (node) => {
        if (node && node instanceof HTMLElement && !seen.has(node)) {
            seen.add(node);
            results.push(node);
        }
    };
    const walk = (node, fn) => {
        if (!node || !Array.isArray(node.childNodes)) return;
        for (const child of node.childNodes) {
            if (child instanceof HTMLElement) {
                fn(child);
                walk(child, fn);
            }
        }
    };
    for (const root of rootNodes) {
        if (!root) continue;
        for (const rawPart of parts) {
            const part = unescapeSelector(rawPart);
            if (xmlMode && (part.includes(":") || /[A-Z]/.test(part))) {
                walk(root, (child) => {
                    if (matchSingleSelector(child, part, true)) add(child);
                });
                continue;
            }
            try {
                for (const match of root.querySelectorAll(part)) {
                    add(match);
                }
            } catch {
                walk(root, (child) => {
                    if (matchSingleSelector(child, part, xmlMode)) add(child);
                });
            }
        }
    }
    return results;
}

function wrap(nodes, xmlMode) {
    const list = nodes.filter(Boolean);
    const api = {
        get length() {
            return list.length;
        },
        find(selector) {
            return wrap(queryElements(list, selector, xmlMode), xmlMode);
        },
        children(selector) {
            const out = [];
            for (const el of list) {
                for (const child of el.childNodes ?? []) {
                    if (!(child instanceof HTMLElement)) continue;
                    if (!selector || splitSelectors(selector).some((s) => matchSingleSelector(child, s, xmlMode))) {
                        out.push(child);
                    }
                }
            }
            return wrap(out, xmlMode);
        },
        contents() {
            const out = [];
            for (const el of list) {
                for (const child of el.childNodes ?? []) out.push(child);
            }
            return wrap(out, xmlMode);
        },
        each(fn) {
            for (let i = 0; i < list.length; i++) {
                if (fn.call(list[i], i, list[i]) === false) break;
            }
            return api;
        },
        map(fn) {
            const mapped = [];
            for (let i = 0; i < list.length; i++) {
                const value = fn.call(list[i], i, list[i]);
                if (value !== undefined && value !== null) {
                    if (Array.isArray(value)) mapped.push(...value);
                    else mapped.push(value);
                }
            }
            return {
                get: () => mapped,
                toArray: () => mapped,
                filter: (pred) => mapped.filter(pred),
                map: (mapper) => mapped.map(mapper),
                slice: (a, b) => mapped.slice(a, b),
                length: mapped.length,
            };
        },
        get(index) {
            if (index === undefined) return [...list];
            return index < 0 ? list[list.length + index] : list[index];
        },
        toArray() {
            return [...list];
        },
        first() {
            return wrap(list.length ? [list[0]] : [], xmlMode);
        },
        last() {
            return wrap(list.length ? [list[list.length - 1]] : [], xmlMode);
        },
        eq(index) {
            const item = index < 0 ? list[list.length + index] : list[index];
            return wrap(item ? [item] : [], xmlMode);
        },
        slice(start, end) {
            return wrap(list.slice(start, end), xmlMode);
        },
        filter(selectorOrFn) {
            if (typeof selectorOrFn === "function") {
                return wrap(list.filter((el, i) => selectorOrFn.call(el, i, el)), xmlMode);
            }
            const parts = splitSelectors(selectorOrFn);
            return wrap(list.filter((el) => parts.some((p) => matchSingleSelector(el, p, xmlMode))), xmlMode);
        },
        closest(selector) {
            const parts = splitSelectors(selector);
            const out = [];
            const seen = new Set();
            for (const el of list) {
                let cur = el;
                while (cur) {
                    if (cur instanceof HTMLElement && parts.some((p) => matchSingleSelector(cur, p, xmlMode))) {
                        if (!seen.has(cur)) {
                            seen.add(cur);
                            out.push(cur);
                        }
                        break;
                    }
                    cur = cur.parentNode;
                }
            }
            return wrap(out, xmlMode);
        },
        next(selector) {
            const parts = selector ? splitSelectors(selector) : null;
            const out = [];
            for (const el of list) {
                const siblings = (el.parentNode?.childNodes ?? []).filter((n) => n instanceof HTMLElement);
                const idx = siblings.indexOf(el);
                const candidate = idx >= 0 ? siblings[idx + 1] : null;
                if (candidate && (!parts || parts.some((p) => matchSingleSelector(candidate, p, xmlMode)))) {
                    out.push(candidate);
                }
            }
            return wrap(out, xmlMode);
        },
        prev(selector) {
            const parts = selector ? splitSelectors(selector) : null;
            const out = [];
            for (const el of list) {
                const siblings = (el.parentNode?.childNodes ?? []).filter((n) => n instanceof HTMLElement);
                const idx = siblings.indexOf(el);
                const candidate = idx > 0 ? siblings[idx - 1] : null;
                if (candidate && (!parts || parts.some((p) => matchSingleSelector(candidate, p, xmlMode)))) {
                    out.push(candidate);
                }
            }
            return wrap(out, xmlMode);
        },
        parent() {
            const out = [];
            const seen = new Set();
            for (const el of list) {
                if (el.parentNode instanceof HTMLElement && !seen.has(el.parentNode)) {
                    seen.add(el.parentNode);
                    out.push(el.parentNode);
                }
            }
            return wrap(out, xmlMode);
        },
        attr(name) {
            if (!list.length) return undefined;
            const val = list[0].getAttribute?.(name);
            return val === undefined ? undefined : val;
        },
        hasClass(className) {
            if (!list.length || !className) return false;
            const cls = list[0].getAttribute?.("class") ?? "";
            return cls.split(/\s+/).includes(className);
        },
        text() {
            return list
                .map((el) => {
                    const raw = el.text ?? "";
                    return xmlMode ? raw.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1") : raw;
                })
                .join("");
        },
        html() {
            return list.length ? (list[0].innerHTML ?? "") : null;
        },
        remove() {
            for (const el of list) {
                if (typeof el.remove === "function") el.remove();
            }
            return api;
        },
        replaceWith(content) {
            for (const el of list) {
                if (typeof el.replaceWith === "function") {
                    el.replaceWith(typeof content === "string" ? content : String(content ?? ""));
                }
            }
            return api;
        },
        clone() {
            return wrap(
                list.map((el) => {
                    const cloned = el.clone?.() ?? parse(el.outerHTML ?? "", { parseNoneClosedTags: true });
                    return cloned;
                }),
                xmlMode,
            );
        },
        [Symbol.iterator]() {
            return list[Symbol.iterator]();
        },
    };
    for (let i = 0; i < list.length; i++) {
        api[i] = list[i];
    }
    return api;
}

export function loadHtml(source, options = {}) {
    const xmlMode = Boolean(options?.xmlMode);
    const input = xmlMode && typeof source === "string"
        ? source.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, (_, inner) =>
            inner.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"),
        )
        : source;
    const root = typeof input === "string"
        ? parse(input, {
            lowerCaseTagName: xmlMode,
            comment: false,
            parseNoneClosedTags: true,
            ...(xmlMode ? { voidTag: { tags: [], closingSlash: true } } : {}),
            blockTextElements: xmlMode
                ? { script: false, noscript: false, style: false, pre: false }
                : { script: true, noscript: true, style: true, pre: true },
        })
        : input;

    const $ = (selectorOrNode) => {
        if (selectorOrNode == null) return wrap([], xmlMode);
        if (typeof selectorOrNode === "string") {
            return wrap(queryElements([root], selectorOrNode, xmlMode), xmlMode);
        }
        if (Array.isArray(selectorOrNode)) {
            return wrap(selectorOrNode, xmlMode);
        }
        return wrap([selectorOrNode], xmlMode);
    };
    $.text = () => root?.text ?? "";
    $.html = () => root?.innerHTML ?? "";
    $.root = () => wrap([root], xmlMode);
    return $;
}

export const load = loadHtml;
