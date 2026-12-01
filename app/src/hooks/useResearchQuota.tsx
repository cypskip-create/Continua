import { useCallback, useState } from "react";
import { supabase } from "@/integrations/continua/browserClient";
import { useAuth } from "./useAuth";

export interface ResearchQuotaResult {
  allowed: boolean;
  already_counted: boolean;
  is_premium: boolean;
  limit: number | null;
  remaining: number | null;
}

// Session-scoped memory cache so revisiting or scrolling back to an already-verified
// stock renders Fundamentals instantly with zero wait and zero extra Neon RPC calls.
const quotaSessionCache = new Map<string, ResearchQuotaResult>();

if (typeof window !== "undefined") {
  window.addEventListener("continua:session-cleared", () => {
    quotaSessionCache.clear();
  });
}

export function getCachedResearchQuota(userId: string | undefined, symbol: string): ResearchQuotaResult | null {
  if (!userId || !symbol) return null;
  return quotaSessionCache.get(`${userId}:${symbol.toUpperCase()}`) ?? null;
}

/**
 * Free-tier limit: 5 different stocks' full research report per calendar month.
 * Re-opening a stock already counted this month is free; Premium is unlimited.
 */
export function useResearchQuota() {
  const { user } = useAuth();
  const [checking, setChecking] = useState(false);

  const peek = useCallback(async (symbol: string): Promise<ResearchQuotaResult | null> => {
    if (!user) return null;
    const key = `${user.id}:${symbol.toUpperCase()}`;
    const cached = quotaSessionCache.get(key);
    if (cached) return cached;
    const { data, error } = await supabase.rpc("get_research_quota", { p_symbol: symbol });
    if (error) {
      console.error("get_research_quota failed", error);
      return null;
    }
    const result = data as unknown as ResearchQuotaResult;
    if (result?.allowed || result?.is_premium) quotaSessionCache.set(key, result);
    return result;
  }, [user]);

  const recordView = useCallback(async (symbol: string): Promise<ResearchQuotaResult | null> => {
    if (!user) return null;
    const key = `${user.id}:${symbol.toUpperCase()}`;
    const cached = quotaSessionCache.get(key);
    if (cached && (cached.allowed || cached.is_premium)) return cached;
    setChecking(true);
    const { data, error } = await supabase.rpc("record_research_view", { p_symbol: symbol });
    setChecking(false);
    if (error) {
      console.error("record_research_view failed", error);
      return null;
    }
    const result = data as unknown as ResearchQuotaResult;
    if (result?.allowed || result?.is_premium) quotaSessionCache.set(key, result);
    return result;
  }, [user]);

  return { peek, recordView, checking };
}
