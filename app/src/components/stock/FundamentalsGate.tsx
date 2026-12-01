import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import { useProfile } from "@/hooks/useProfile";
import { researchAccessState } from "@/lib/accountAccess";
import {
  useResearchQuota,
  getCachedResearchQuota,
  type ResearchQuotaResult,
} from "@/hooks/useResearchQuota";
import { usePageRefresh } from "@/hooks/usePageRefresh";

export function FundamentalsGate({ symbol, children }: { symbol: string; children: ReactNode }) {
  const { user } = useAuth();
  const { profile, loading, error, refetch } = useProfile();
  const access = researchAccessState({
    signedIn: !!user,
    loading,
    plan: profile?.subscription_plan,
    expiresAt: profile?.subscription_expires_at,
    hasProfile: !!profile,
    error,
  });
  const { recordView } = useResearchQuota();
  const container = useRef<HTMLDivElement>(null);
  const cachedQuota = getCachedResearchQuota(user?.id, symbol);

  // Paid users and previously-unlocked symbols activate immediately without waiting for scroll
  const [active, setActive] = useState(access === "paid" || Boolean(cachedQuota?.allowed));
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<ResearchQuotaResult | null>(cachedQuota);
  const [failed, setFailed] = useState(false);
  const [owner, setOwner] = useState<string | null>(cachedQuota ? user?.id ?? null : null);

  useEffect(() => {
    if (access === "paid" || active) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setActive(true);
          observer.disconnect();
        }
      },
      // Pre-warm 450px before scrolling into view so content is ready before user reaches it
      { rootMargin: "450px 0px", threshold: 0.01 },
    );
    if (container.current) observer.observe(container.current);
    return () => observer.disconnect();
  }, [access, active]);

  useEffect(() => {
    if (!active || !user || access !== "free") return;
    if (getCachedResearchQuota(user.id, symbol)?.allowed) return;
    let cancelled = false;
    void recordView(symbol)
      .then((quota) => {
        if (!cancelled) {
          setResult(quota);
          setOwner(user.id);
          setFailed(!quota);
        }
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [active, user, symbol, attempt, recordView, access]);

  const effectiveResult = cachedQuota ?? result;
  const effectiveOwner = cachedQuota ? user?.id ?? null : owner;

  usePageRefresh(async () => {
    if (!active || !user || access !== "free") return;
    const quota = await recordView(symbol);
    setResult(quota);
    setOwner(user.id);
    setFailed(!quota);
  });

  return (
    <div ref={container} className="min-h-52">
      {access === "paid" ? (
        <>
          <div className="border-b border-border/70 py-3 text-xs text-muted-foreground">
            {profile?.subscription_plan === "premium_plus" ? "Premium Plus" : "Premium"} · unlimited Fundamentals
          </div>
          {children}
        </>
      ) : access === "unavailable" ? (
        <div className="py-10 space-y-3">
          <p className="text-sm text-muted-foreground">Your account access could not be refreshed. Please try again.</p>
          <button className="text-sm font-semibold text-primary" onClick={() => void refetch()}>
            Retry account access
          </button>
        </div>
      ) : access === "loading" ? (
        <p role="status" className="py-10 text-sm text-muted-foreground">
          Preparing Fundamentals…
        </p>
      ) : effectiveResult?.allowed && effectiveOwner === user?.id ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 py-3 text-xs">
            <span className="text-muted-foreground">
              {effectiveResult.is_premium
                ? "Premium · unlimited Fundamentals"
                : `${effectiveResult.remaining ?? 0} of ${effectiveResult.limit ?? 5} new stocks left this month · revisit this stock anytime`}
            </span>
            {!effectiveResult.is_premium && (
              <Link to="/upgrade" className="font-semibold text-primary">
                Upgrade
              </Link>
            )}
          </div>
          {children}
        </>
      ) : failed ? (
        <div className="py-10 space-y-3">
          <p className="text-sm text-muted-foreground">Unable to check your Fundamentals allowance.</p>
          <button
            className="text-sm font-semibold text-primary"
            onClick={() => {
              setFailed(false);
              setAttempt((value) => value + 1);
            }}
          >
            Try again
          </button>
        </div>
      ) : effectiveResult ? (
        <div className="py-10 space-y-3">
          <h3 className="text-lg font-semibold">Your monthly Fundamentals allowance is used</h3>
          <p className="text-sm text-muted-foreground">
            Free includes five different stocks each calendar month. Stocks you already opened remain available.
            Premium includes unlimited Fundamentals and Continua Engine.
          </p>
          <Link
            className="inline-block rounded-full bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground"
            to="/upgrade"
          >
            Explore Premium
          </Link>
        </div>
      ) : (
        <p role="status" className="py-10 text-sm text-muted-foreground">
          Loading Fundamentals…
        </p>
      )}
    </div>
  );
}
