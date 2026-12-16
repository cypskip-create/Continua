const prefix = 'continua:private-snapshot:';
const maxAge = 24 * 60 * 60_000;
type SnapshotKind = 'watchlist' | 'watchlist-folders';
// Display snapshots only: never credentials, subscription grants or API results
// that bypass authorization. Callers wait for the verified current user first.
export function readPrivateSnapshotEntry<T>(kind: SnapshotKind, owner: string, storage: Pick<Storage, "getItem" | "setItem"> | undefined = undefined, now = Date.now()): { data: T; savedAt: number } | undefined {
  try {
    const entry = JSON.parse((storage ?? localStorage).getItem(`${prefix}${kind}:${owner}`) ?? 'null');
    if (!entry || !Number.isFinite(entry.savedAt) || entry.savedAt > now || now - entry.savedAt >= maxAge || !Array.isArray(entry.data) || entry.data.some((row: {user_id?: string}) => row?.user_id !== owner)) return undefined;
    return { data: entry.data as T, savedAt: entry.savedAt };
  } catch { return undefined; }
}
export function readPrivateSnapshot<T>(kind: SnapshotKind, owner: string, storage: Pick<Storage, "getItem" | "setItem"> | undefined = undefined, now = Date.now()): T | undefined {
  return readPrivateSnapshotEntry<T>(kind, owner, storage, now)?.data;
}
export function writePrivateSnapshot(kind: SnapshotKind, owner: string, data: unknown, storage: Pick<Storage, "getItem" | "setItem"> | undefined = undefined, now = Date.now()) {
  if (!Array.isArray(data) || data.some(row => row?.user_id !== owner)) return;
  try {
    const clean = kind === 'watchlist-folders'
      ? data.map(row => ({id: row.id, user_id: row.user_id, name: row.name, is_default: row.is_default, sort_order: row.sort_order, created_at: row.created_at, updated_at: row.updated_at}))
      : data.map(row => ({id: row.id, user_id: row.user_id, folder_id: row.folder_id, symbol: row.symbol, name: row.name, created_at: row.created_at}));
    (storage ?? localStorage).setItem(`${prefix}${kind}:${owner}`, JSON.stringify({savedAt: now, data: clean}));
  } catch { /* Storage is optional. */ }
}
