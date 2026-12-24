import { useEffect } from 'react';
import { useQuery, type QueryClient } from '@tanstack/react-query';
import { engineApi } from '@/api/engineApi';
import { engineReadRetry } from '@/api/engineRetry';
import { useAuth } from './useAuth';
import { useProfile } from './useProfile';
import { ContinuaApiError } from '@/api/client';

export const ENGINE_BUNDLE_STALE_MS = 3 * 60_000;
export const ENGINE_BUNDLE_GC_MS = 30 * 60_000;

export function engineBundleQueryKey(
  owner: string | undefined,
  plan: string | null | undefined,
  exchange: string,
  symbol: string,
) {
  return ['continua', 'engine', owner, plan, exchange, symbol] as const;
}

export function prefetchEngineBundle(
  queryClient: QueryClient,
  opts: { owner?: string; plan?: string | null; exchange: string; symbol: string },
) {
  if (!opts.owner || (opts.plan !== 'premium' && opts.plan !== 'premium_plus')) return;
  void queryClient.prefetchQuery({
    queryKey: engineBundleQueryKey(opts.owner, opts.plan, opts.exchange, opts.symbol),
    queryFn: () => engineApi.get(opts.symbol, opts.exchange),
    staleTime: ENGINE_BUNDLE_STALE_MS,
  });
}

export function useEngineBundle(symbol: string, exchange: string, enabled: boolean, refreshNews: boolean) {
  const { user } = useAuth();
  const { profile, loading, refetch: refreshAccount } = useProfile();
  const plan = profile?.subscription_plan;
  const paid = plan === 'premium' || plan === 'premium_plus';
  const owner = user?.id;
  const query = useQuery({
    queryKey: engineBundleQueryKey(owner, plan, exchange, symbol),
    queryFn: () => engineApi.get(symbol, exchange),
    enabled: enabled && paid && !!owner && !loading,
    staleTime: ENGINE_BUNDLE_STALE_MS,
    gcTime: ENGINE_BUNDLE_GC_MS,
    refetchOnMount: false,
    retry: engineReadRetry,
    refetchInterval: refreshNews ? 60_000 : false,
    refetchOnReconnect: true,
  });
  useEffect(() => {
    if (query.error instanceof ContinuaApiError && [401, 403].includes(query.error.status)) {
      void refreshAccount();
      return;
    }
  }, [query.error, refreshAccount]);
  return query;
}
