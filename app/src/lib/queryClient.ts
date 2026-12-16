import { QueryClient, dehydrate, hydrate } from '@tanstack/react-query';
import { freshCacheTime, isPublishedQuery, RESEARCH_CACHE_KEY } from './researchCache';

export const queryClient = new QueryClient({ defaultOptions: { queries: {
  staleTime: 30_000,
  gcTime: 24 * 60 * 60_000,
  refetchOnWindowFocus: false,
  refetchOnReconnect: true,
  retry: 1,
} } });

// Hydrate synchronously before rendering: stale data remains visible while
// React Query refreshes it. Original dataUpdatedAt is retained, never reset.
try {
  const stored = JSON.parse(localStorage.getItem(RESEARCH_CACHE_KEY) ?? 'null');
  if (stored?.version === 1 && Array.isArray(stored.queries)) {
    hydrate(queryClient, { mutations: [], queries: stored.queries.filter((q: any) =>
      Array.isArray(q.queryKey) && isPublishedQuery(q.queryKey) &&
      q.state?.status === 'success' && freshCacheTime(q.state?.dataUpdatedAt)) });
  }
} catch { /* Storage disabled, quota or old malformed cache: use live queries. */ }

let saveTimer: ReturnType<typeof setTimeout> | undefined;
queryClient.getQueryCache().subscribe(event => {
  // Observer/fetch/status events and private queries do not change persisted
  // public data. Avoid serializing the whole cache for every mounted observer.
  if(!isPublishedQuery(event.query.queryKey)||!(event.type==='removed'||event.type==='updated'&&event.action.type==='success'))return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      const state = dehydrate(queryClient, { shouldDehydrateQuery: q =>
        isPublishedQuery(q.queryKey) && q.state.data !== undefined && freshCacheTime(q.state.dataUpdatedAt) });
      // Bounded cache. Estimate size once and trim cleanly instead of repeated JSON.stringify loops.
      const queries = state.queries.sort((a,b) => b.state.dataUpdatedAt-a.state.dataUpdatedAt).slice(0,100)
        .map(q=>({...q,state:{...q.state,status:'success',error:null,fetchStatus:'idle'}}));
      let payload = JSON.stringify({ version:1, queries });
      while (queries.length > 1 && payload.length > 2_000_000) {
        queries.length = Math.max(1, Math.floor(queries.length * 0.75));
        payload = JSON.stringify({ version:1, queries });
      }
      if (payload.length <= 2_000_000) localStorage.setItem(RESEARCH_CACHE_KEY, payload);
    } catch { /* A full/private browser storage must never break the app. */ }
  }, 300);
});
