/**
 * Lightweight localStorage Stale-While-Revalidate (SWR) cache for instant chart
 * plotting and instant Stock Detail rendering (Moomoo-style warm open).
 * Fails silently when localStorage is unavailable or quota-limited.
 */
const PREFIX = "continua:swr:v1:";
const MAX_ENTRIES = 45;

interface CacheEnvelope<T> {
  t: number;
  d: T;
}

function getStorage(): Storage | null {
  try {
    if (typeof window === "undefined" || !window.localStorage) return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

export function readSwrCacheEntry<T>(key: string, maxAgeMs: number): { data: T; savedAt: number } | undefined {
  const storage = getStorage();
  if (!storage) return undefined;
  try {
    const raw = storage.getItem(`${PREFIX}${key}`);
    if (!raw) return undefined;
    const parsed = JSON.parse(raw) as CacheEnvelope<T>;
    if (!parsed || typeof parsed.t !== "number" || Date.now() - parsed.t > maxAgeMs) {
      return undefined;
    }
    return { data: parsed.d, savedAt: parsed.t };
  } catch {
    return undefined;
  }
}

export function readSwrCache<T>(key: string, maxAgeMs: number): T | undefined {
  return readSwrCacheEntry<T>(key, maxAgeMs)?.data;
}

function pruneOldest(storage: Storage, keep: number) {
  try {
    const entries: Array<{ k: string; t: number }> = [];
    for (let i = 0; i < storage.length; i++) {
      const k = storage.key(i);
      if (!k || !k.startsWith(PREFIX)) continue;
      let t = 0;
      try {
        const parsed = JSON.parse(storage.getItem(k) ?? "{}");
        if (typeof parsed?.t === "number") t = parsed.t;
      } catch {
        // corrupt entry -> evict first
      }
      entries.push({ k, t });
    }
    if (entries.length <= keep) return;
    entries.sort((a, b) => a.t - b.t);
    for (const entry of entries.slice(0, entries.length - keep)) {
      storage.removeItem(entry.k);
    }
  } catch {
    // Ignore storage enumeration errors
  }
}

export function writeSwrCache<T>(key: string, data: T): void {
  const storage = getStorage();
  if (!storage) return;
  const fullKey = `${PREFIX}${key}`;
  const serialized = JSON.stringify({ t: Date.now(), d: data } satisfies CacheEnvelope<T>);
  try {
    storage.setItem(fullKey, serialized);
    pruneOldest(storage, MAX_ENTRIES);
  } catch {
    // Quota exceeded -> evict oldest half and retry once
    pruneOldest(storage, Math.floor(MAX_ENTRIES / 2));
    try {
      storage.setItem(fullKey, serialized);
    } catch {
      // Give up silently
    }
  }
}
