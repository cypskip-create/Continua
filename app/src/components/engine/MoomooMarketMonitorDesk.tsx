import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Activity,
  Bookmark,
  Filter,
  Flame,
  Loader2,
  NotebookPen,
  Trash2,
} from "lucide-react";
import { continuaFetch } from "@/api/client";
import { fetchScreenerPresets } from "@/api/moomooEngine";
import { RollingNumber } from "@/components/shared/RollingNumber";

interface AnomalySignal {
  code: string;
  label: string;
  bias: "bullish" | "bearish" | "neutral";
}

interface MarketIntelResponse {
  coverage?: number;
  advancing?: number;
  declining?: number;
  unchanged?: number;
  breadth?: {
    advanceDeclineDiff?: number;
    advanceDeclineRatio?: number | null;
    advancePercent?: number | null;
  };
  anomalies?: Array<{
    symbol: string;
    sector?: string | null;
    lastPrice?: number | null;
    changePercent?: number | null;
    signals?: AnomalySignal[];
  }>;
  methodology?: string;
}

interface ScreenerItem {
  symbol: string;
  companyName?: string;
  sector?: string;
  lastPrice?: number | string | null;
  changePercent?: number | string | null;
  pe?: number | string | null;
  roe?: number | string | null;
  dividendYield?: number | string | null;
  afriScore?: number | string | null;
}

interface StockNote {
  symbol: string;
  sentiment: "bullish" | "neutral" | "bearish";
  targetPrice: string;
  text: string;
  updatedAt: string;
}

const NOTES_STORAGE_KEY = "continua.moomoo.stockNotes.v1";

function toNum(v: number | string | null | undefined): number | null {
  if (v == null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function loadNotes(): Record<string, StockNote> {
  try {
    const raw = localStorage.getItem(NOTES_STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function MoomooMarketMonitorDesk({
  symbol,
  exchange = "NSE",
  onSelectSymbol,
}: {
  symbol: string;
  exchange?: string;
  onSelectSymbol: (sym: string) => void;
}) {
  const [selectedPreset, setSelectedPreset] = useState<string>("value_gems");

  const intelQuery = useQuery({
    queryKey: ["continua", "moomoo-market-monitor", exchange],
    queryFn: () =>
      continuaFetch<MarketIntelResponse>("/market-research/intelligence", {
        params: { exchange },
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

  const screenerQuery = useQuery({
    queryKey: ["continua", "moomoo-screener-run", exchange, selectedPreset],
    queryFn: () =>
      continuaFetch<ScreenerItem[]>("/screener", {
        params: { exchange, preset: selectedPreset, limit: 15 },
      }),
    staleTime: 60_000,
    retry: 1,
  });

  const intel = intelQuery.data;
  const advancing = intel?.advancing ?? 0;
  const declining = intel?.declining ?? 0;
  const unchanged = intel?.unchanged ?? 0;
  const totalBreadth = advancing + declining + unchanged;
  const anomalies = intel?.anomalies ?? [];
  const screenerRows = Array.isArray(screenerQuery.data) ? screenerQuery.data : [];

  return (
    <div className="divide-y divide-border/50">
      {/* Market Breadth & Session Anomaly Radar */}
      <section className="space-y-4 py-4" aria-label="Market Radar">
        <div>
          <p className="text-[0.625rem] font-semibold uppercase tracking-[0.12em] text-primary">
            Market Radar
          </p>
          <h3 className="flex items-center gap-2 text-base font-bold tracking-tight">
            <Flame className="h-4 w-4 text-primary" />
            {exchange} Market Breadth &amp; Session Anomalies
          </h3>
        </div>

        {intelQuery.isLoading ? (
          <div className="flex items-center gap-2 py-4 text-xs text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin text-primary" />
            Scanning {exchange} session breadth and price anomalies…
          </div>
        ) : (
          <>
            {totalBreadth > 0 && (
              <div className="py-1">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold tabular-nums">
                  <span className="text-bull">Advancers {advancing}</span>
                  <span className="text-muted-foreground">
                    Flat {unchanged} · ADD{" "}
                    {(intel?.breadth?.advanceDeclineDiff ?? advancing - declining) >= 0 ? "+" : ""}
                    {intel?.breadth?.advanceDeclineDiff ?? advancing - declining}
                    {intel?.breadth?.advanceDeclineRatio != null
                      ? ` · ADR ${intel.breadth.advanceDeclineRatio.toFixed(2)}`
                      : ""}
                  </span>
                  <span className="text-bear">Decliners {declining}</span>
                </div>
                <div className="mt-2 flex h-2 w-full overflow-hidden rounded-full bg-muted">
                  <div className="bg-bull" style={{ width: `${(advancing / totalBreadth) * 100}%` }} />
                  <div className="bg-muted-foreground/40" style={{ width: `${(unchanged / totalBreadth) * 100}%` }} />
                  <div className="bg-bear" style={{ width: `${(declining / totalBreadth) * 100}%` }} />
                </div>
              </div>
            )}

            <div>
              <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold">
                <Activity className="h-3.5 w-3.5 text-primary" />
                Session Anomalies ({anomalies.length})
              </p>
              {anomalies.length ? (
                <div className="divide-y divide-border/40 border-t border-border/50">
                  {anomalies.slice(0, 9).map((a, idx) => {
                    const chg = toNum(a.changePercent);
                    const last = toNum(a.lastPrice);
                    const positive = (chg ?? 0) >= 0;
                    const primaryLabel = a.signals?.[0]?.label ?? a.sector ?? "Session move";
                    return (
                      <button
                        key={`${a.symbol}-${idx}`}
                        type="button"
                        onClick={() => onSelectSymbol(a.symbol)}
                        className="flex w-full items-center justify-between py-2.5 text-left transition-colors hover:bg-muted/25"
                      >
                        <div className="min-w-0 pr-2">
                          <p className="text-xs font-bold">{a.symbol}</p>
                          <p className="truncate text-[0.6875rem] text-muted-foreground">
                            {primaryLabel}
                          </p>
                        </div>
                        <div className="shrink-0 text-right tabular-nums">
                          {last != null && <p className="text-xs font-semibold">{last.toFixed(2)}</p>}
                          {chg != null && (
                            <p className={`text-[0.6875rem] font-bold ${positive ? "text-bull" : "text-bear"}`}>
                              {positive ? "+" : ""}
                              {chg.toFixed(2)}%
                            </p>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">
                  No extreme surge, plunge, or volume breakout alerts triggered on the latest {exchange} quotes.
                </p>
              )}
            </div>
          </>
        )}
      </section>

      {/* Quantitative Screener Presets */}
      <section className="space-y-4 py-4" aria-label="Strategy Screener Presets">
        <div>
          <p className="text-[0.625rem] font-semibold uppercase tracking-[0.12em] text-primary">
            Quantitative Stock Screener
          </p>
          <h3 className="flex items-center gap-2 text-base font-bold tracking-tight">
            <Filter className="h-4 w-4 text-primary" />
            Strategy Presets
          </h3>
        </div>

        <div className="flex gap-1.5 overflow-x-auto scrollbar-hide">
          {(presetsQuery.data ?? []).map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => setSelectedPreset(preset.id)}
              title={preset.description}
              className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold transition-colors ${
                selectedPreset === preset.id
                  ? "bg-primary text-primary-foreground"
                  : "bg-muted/60 text-muted-foreground hover:text-foreground"
              }`}
            >
              {preset.name}
            </button>
          ))}
        </div>

        {screenerQuery.isLoading ? (
          <div className="flex items-center gap-2 py-4 text-xs text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin text-primary" />
            Screening {exchange} listings…
          </div>
        ) : screenerRows.length > 0 ? (
          <div
            tabIndex={0}
            role="region"
            aria-label="Screener preset results"
            className="overflow-x-auto border-t border-border/50"
          >
            <table className="w-full text-xs tabular-nums" style={{ minWidth: "560px" }}>
              <thead className="text-[0.625rem] uppercase text-muted-foreground">
                <tr className="border-b border-border/50">
                  <th className="py-2 pr-3 text-left font-medium">Ticker</th>
                  <th className="px-2 py-2 text-left font-medium">Sector</th>
                  <th className="px-2 py-2 text-right font-medium">Price</th>
                  <th className="px-2 py-2 text-right font-medium">Day %</th>
                  <th className="px-2 py-2 text-right font-medium">P/E</th>
                  <th className="px-2 py-2 text-right font-medium">ROE</th>
                  <th className="px-2 py-2 text-right font-medium">Div Yield</th>
                  <th className="py-2 pl-2 text-right font-medium">AfriScore</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/40">
                {screenerRows.map((row) => {
                  const px = toNum(row.lastPrice);
                  const chg = toNum(row.changePercent);
                  const pe = toNum(row.pe);
                  const roe = toNum(row.roe);
                  const div = toNum(row.dividendYield);
                  const score = toNum(row.afriScore);
                  return (
                    <tr key={row.symbol} className="hover:bg-muted/25">
                      <th className="py-2 pr-3 text-left">
                        <button
                          type="button"
                          onClick={() => onSelectSymbol(row.symbol)}
                          className="font-bold text-primary hover:underline"
                        >
                          {row.symbol}
                        </button>
                      </th>
                      <td className="px-2 py-2 text-muted-foreground">{row.sector ?? "—"}</td>
                      <td className="px-2 py-2 text-right font-semibold">
                        {px != null ? <RollingNumber value={px.toFixed(2)} /> : "—"}
                      </td>
                      <td
                        className={`px-2 py-2 text-right font-semibold ${
                          (chg ?? 0) >= 0 ? "text-bull" : "text-bear"
                        }`}
                      >
                        {chg != null ? `${chg >= 0 ? "+" : ""}${chg.toFixed(2)}%` : "—"}
                      </td>
                      <td className="px-2 py-2 text-right">{pe != null ? pe.toFixed(1) : "—"}</td>
                      <td className="px-2 py-2 text-right">{roe != null ? `${roe.toFixed(1)}%` : "—"}</td>
                      <td className="px-2 py-2 text-right">{div != null ? `${div.toFixed(1)}%` : "—"}</td>
                      <td className="py-2 pl-2 text-right font-bold">
                        {score != null ? score.toFixed(0) : "—"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">
            No {exchange} stocks currently match this strict preset filter. Try another preset above.
          </p>
        )}
      </section>

      {/* Personal Stock Notes */}
      <StockNotesCard symbol={symbol} />
    </div>
  );
}

export function StockNotesCard({ symbol }: { symbol: string }) {
  const [notesMap, setNotesMap] = useState<Record<string, StockNote>>(() => loadNotes());
  const existing = notesMap[symbol];
  const [draft, setDraft] = useState<{
    symbol: string;
    sentiment: "bullish" | "neutral" | "bearish";
    targetPrice: string;
    text: string;
    saved: boolean;
  } | null>(null);

  const activeDraft =
    draft && draft.symbol === symbol
      ? draft
      : {
          symbol,
          sentiment: existing?.sentiment ?? ("neutral" as const),
          targetPrice: existing?.targetPrice ?? "",
          text: existing?.text ?? "",
          saved: false,
        };
  const { sentiment, targetPrice, text, saved: savedNotice } = activeDraft;
  const updateDraft = (patch: Partial<Omit<NonNullable<typeof draft>, "symbol">>) =>
    setDraft({ ...activeDraft, ...patch, symbol });

  const persist = (next: Record<string, StockNote>) => {
    setNotesMap(next);
    try {
      localStorage.setItem(NOTES_STORAGE_KEY, JSON.stringify(next));
    } catch {
      /* ignore quota errors */
    }
  };

  const handleSave = () => {
    const next = {
      ...notesMap,
      [symbol]: {
        symbol,
        sentiment,
        targetPrice: targetPrice.trim(),
        text: text.trim(),
        updatedAt: new Date().toISOString(),
      },
    };
    persist(next);
    updateDraft({ saved: true });
  };

  const handleDelete = () => {
    const next = { ...notesMap };
    delete next[symbol];
    persist(next);
    setDraft({ symbol, sentiment: "neutral", targetPrice: "", text: "", saved: false });
  };

  return (
    <section className="space-y-3 py-4" aria-label="Personal Stock Notes">
      <div className="flex items-center justify-between gap-2">
        <div>
          <p className="text-[0.625rem] font-semibold uppercase tracking-[0.12em] text-primary">
            Personal Thesis Pad
          </p>
          <h3 className="flex items-center gap-2 text-sm font-bold">
            <NotebookPen className="h-4 w-4 text-primary" />
            Stock Note · {symbol}
          </h3>
        </div>
        {existing && (
          <button
            type="button"
            onClick={handleDelete}
            aria-label={`Clear note for ${symbol}`}
            className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-muted-foreground hover:text-bear"
          >
            <Trash2 className="h-3.5 w-3.5" /> Clear
          </button>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {(["bullish", "neutral", "bearish"] as const).map((tag) => (
          <button
            key={tag}
            type="button"
            onClick={() => updateDraft({ sentiment: tag, saved: false })}
            className={`rounded-full px-3 py-1 text-xs font-semibold capitalize ${
              sentiment === tag
                ? tag === "bullish"
                  ? "bg-bull/15 text-bull"
                  : tag === "bearish"
                    ? "bg-bear/15 text-bear"
                    : "bg-primary/15 text-primary"
                : "bg-muted/50 text-muted-foreground"
            }`}
          >
            {tag}
          </button>
        ))}
        <label className="ml-auto flex items-center gap-1.5 text-xs text-muted-foreground">
          Target KES
          <input
            type="number"
            step="any"
            value={targetPrice}
            onChange={(e) => updateDraft({ targetPrice: e.target.value, saved: false })}
            placeholder="e.g. 42.50"
            className="h-8 w-24 rounded-lg border border-border bg-background px-2 text-xs text-foreground tabular-nums"
          />
        </label>
      </div>

      <textarea
        rows={3}
        value={text}
        onChange={(e) => updateDraft({ text: e.target.value, saved: false })}
        placeholder={`Record catalysts, entry zone, or dividend thesis for ${symbol}…`}
        className="w-full rounded-lg border border-border bg-muted/20 p-3 text-xs leading-relaxed text-foreground focus:border-primary focus:outline-none"
      />

      <div className="flex items-center justify-between">
        <button
          type="button"
          onClick={handleSave}
          className="inline-flex items-center gap-1.5 rounded-full bg-primary px-4 py-1.5 text-xs font-semibold text-primary-foreground"
        >
          <Bookmark className="h-3.5 w-3.5" /> Save Note
        </button>
        {savedNotice && <span className="text-xs font-medium text-bull">Saved locally for {symbol}</span>}
      </div>
    </section>
  );
}
