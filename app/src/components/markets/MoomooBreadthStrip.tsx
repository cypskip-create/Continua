import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { Flame, Filter, Zap } from "lucide-react";
import { continuaFetch } from "@/api/client";
import { fetchScreenerPresets } from "@/api/moomooEngine";

interface MarketIntelMini {
  advancing?: number;
  declining?: number;
  unchanged?: number;
  breadth?: {
    advanceDeclineDiff?: number;
    advanceDeclineRatio?: number | null;
  };
  anomalies?: Array<{
    symbol: string;
    changePercent?: number | null;
    signals?: Array<{ label: string; bias: string }>;
  }>;
}

/**
 * Moomoo Mobile-style NSE Market Breadth, Live Anomaly Strip & Screener Preset Quick-Bar.
 * Powered by edge-cached `/market-research/intelligence` and `/screener/presets`.
 */
export function MoomooBreadthStrip() {
  const navigate = useNavigate();
  const [expanded, setExpanded] = useState(false);

  const intelQuery = useQuery({
    queryKey: ["continua", "moomoo-market-monitor", "NSE"],
    queryFn: () =>
      continuaFetch<MarketIntelMini>("/market-research/intelligence", {
        params: { exchange: "NSE" },
      }),
    staleTime: 60_000,
    retry: 1,
  });

  const presetsQuery = useQuery({
    queryKey: ["continua", "moomoo-screener-presets"],
    queryFn: fetchScreenerPresets,
    staleTime: 300_000,
    retry: 1,
  });

  const intel = intelQuery.data;
  const adv = intel?.advancing ?? 0;
  const dec = intel?.declining ?? 0;
  const flat = intel?.unchanged ?? 0;
  const total = adv + dec + flat;
  const anomalies = intel?.anomalies ?? [];
  const presets = presetsQuery.data ?? [];

  if (!total && !presets.length) return null;

  return (
    <section
      aria-label="NSE Market Breadth and Moomoo Quick Tools"
      className="space-y-3 rounded-2xl border border-border/60 bg-card/50 p-3.5"
    >
      {total > 0 && (
        <div>
          <div className="flex items-center justify-between text-[0.6875rem] font-semibold tabular-nums">
            <span className="text-bull">↑ {adv} Up</span>
            <span className="text-muted-foreground">
              {flat} Flat · ADD{" "}
              {(intel?.breadth?.advanceDeclineDiff ?? adv - dec) >= 0 ? "+" : ""}
              {intel?.breadth?.advanceDeclineDiff ?? adv - dec}
            </span>
            <span className="text-bear">↓ {dec} Down</span>
          </div>
          <div className="mt-1.5 flex h-2 w-full overflow-hidden rounded-full bg-muted">
            <div className="bg-bull transition-all" style={{ width: `${(adv / total) * 100}%` }} />
            <div className="bg-muted-foreground/35 transition-all" style={{ width: `${(flat / total) * 100}%` }} />
            <div className="bg-bear transition-all" style={{ width: `${(dec / total) * 100}%` }} />
          </div>
        </div>
      )}

      {anomalies.length > 0 && (
        <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-hide">
          <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-[#FF771C]/15 px-2 py-1 text-[0.625rem] font-bold text-[#FF771C]">
            <Flame className="h-3 w-3" /> Radar
          </span>
          {anomalies.slice(0, expanded ? 10 : 5).map((a, idx) => {
            const chg = Number(a.changePercent ?? 0);
            return (
              <button
                key={`${a.symbol}-${idx}`}
                type="button"
                onClick={() => navigate(`/stock/${encodeURIComponent(a.symbol)}`)}
                className="inline-flex shrink-0 items-center gap-1 rounded-full border border-border/60 bg-background px-2.5 py-1 text-[0.6875rem] font-semibold tabular-nums hover:border-[#FF771C]"
              >
                <span>{a.symbol}</span>
                <span className={chg >= 0 ? "text-bull" : "text-bear"}>
                  {chg >= 0 ? "+" : ""}
                  {chg.toFixed(1)}%
                </span>
              </button>
            );
          })}
          {anomalies.length > 5 && (
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              className="shrink-0 text-[0.625rem] font-semibold text-muted-foreground hover:text-foreground"
            >
              {expanded ? "Less" : `+${anomalies.length - 5}`}
            </button>
          )}
        </div>
      )}

      {presets.length > 0 && (
        <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-hide border-t border-border/40 pt-2.5">
          <span className="inline-flex shrink-0 items-center gap-1 text-[0.625rem] font-semibold uppercase tracking-wider text-muted-foreground">
            <Filter className="h-3 w-3 text-[#FF771C]" /> Presets
          </span>
          {presets.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => navigate(`/engine?tool=${encodeURIComponent("Market Monitor")}`)}
              className="shrink-0 rounded-full border border-border/70 bg-background/80 px-2.5 py-1 text-[0.6875rem] font-medium text-foreground transition-colors hover:border-[#FF771C] hover:text-[#FF771C]"
            >
              {p.name}
            </button>
          ))}
          <button
            type="button"
            onClick={() => navigate("/engine?tool=Technicals")}
            className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#FF771C] px-2.5 py-1 text-[0.6875rem] font-semibold text-white"
          >
            <Zap className="h-3 w-3" /> Engine Pro
          </button>
        </div>
      )}
    </section>
  );
}
