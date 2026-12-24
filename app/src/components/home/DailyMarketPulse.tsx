import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { CheckCircle2, Circle, Flame, TrendingDown, TrendingUp, ArrowUpRight } from "lucide-react";
import type { Quote } from "@/api/types";
import { RollingNumber } from "@/components/shared/RollingNumber";

const STREAK_KEY = "continua:daily-checkin:v1";

interface CheckinState {
  lastDate: string;
  streak: number;
  doneToday: string[];
}

function todayIsoNairobi(): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Nairobi" });
}

function yesterdayIsoNairobi(): string {
  return new Date(Date.now() - 86_400_000).toLocaleDateString("en-CA", { timeZone: "Africa/Nairobi" });
}

function readCheckin(): CheckinState {
  const today = todayIsoNairobi();
  const yesterday = yesterdayIsoNairobi();
  try {
    const raw = typeof window !== "undefined" ? window.localStorage.getItem(STREAK_KEY) : null;
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<CheckinState>;
      if (parsed.lastDate === today) {
        return {
          lastDate: today,
          streak: Math.max(1, Number(parsed.streak) || 1),
          doneToday: Array.isArray(parsed.doneToday) ? parsed.doneToday : [],
        };
      }
      const continued = parsed.lastDate === yesterday ? Math.max(1, Number(parsed.streak) || 1) + 1 : 1;
      const next = { lastDate: today, streak: continued, doneToday: [] };
      window.localStorage.setItem(STREAK_KEY, JSON.stringify(next));
      return next;
    }
  } catch { /* ignore storage restrictions */ }
  const initial = { lastDate: today, streak: 1, doneToday: [] };
  try { window.localStorage.setItem(STREAK_KEY, JSON.stringify(initial)); } catch { /* ignore */ }
  return initial;
}

const DAILY_TASKS = [
  { id: "markets", label: "Scan NSE movers", route: "/markets" },
  { id: "engine", label: "Check a stock in Engine", route: "/engine" },
  { id: "community", label: "See TradersHub sentiment", route: "/traders-hub" },
] as const;

/**
 * High-utility daily market pulse + productive research checklist for Home.
 * Displays real advancing/declining breadth and top movers computed strictly
 * from loaded NSE quotes (never fabricated), plus a calm daily research streak.
 */
export function DailyMarketPulse({ quotes }: { quotes: Record<string, Quote> }) {
  const navigate = useNavigate();
  const [checkin, setCheckin] = useState<CheckinState>(() => readCheckin());

  useEffect(() => {
    try { window.localStorage.setItem(STREAK_KEY, JSON.stringify(checkin)); } catch { /* ignore */ }
  }, [checkin]);

  const pulse = useMemo(() => {
    const valid = Object.values(quotes).filter(
      (q) => q && typeof q.lastPrice === "number" && Number.isFinite(q.lastPrice) && q.lastPrice > 0 && typeof q.changePercent === "number" && Number.isFinite(q.changePercent),
    );
    if (valid.length === 0) return null;
    const up = valid.filter((q) => q.changePercent > 0).length;
    const down = valid.filter((q) => q.changePercent < 0).length;
    const flat = valid.length - up - down;
    const sorted = [...valid].sort((a, b) => b.changePercent - a.changePercent);
    const topGainer = sorted[0];
    const topLoser = sorted.at(-1);
    return {
      total: valid.length,
      up,
      down,
      flat,
      upPct: Math.round((up / valid.length) * 100),
      downPct: Math.round((down / valid.length) * 100),
      topGainer: topGainer && topGainer.changePercent > 0 ? topGainer : null,
      topLoser: topLoser && topLoser.changePercent < 0 ? topLoser : null,
    };
  }, [quotes]);

  const completeAndGo = (id: string, route: string) => {
    setCheckin((prev) =>
      prev.doneToday.includes(id)
        ? prev
        : { ...prev, doneToday: [...prev.doneToday, id] },
    );
    navigate(route);
  };

  return (
    <section aria-label="Daily NSE market pulse" className="rounded-2xl border border-border/70 bg-card p-4 space-y-3.5">
      <div className="flex items-center justify-between gap-2">
        <div>
          <p className="text-[0.625rem] font-bold uppercase tracking-wider text-primary">Today on the NSE</p>
          <h3 className="text-sm font-bold text-foreground mt-0.5">Daily Market Pulse</h3>
        </div>
        <span className="inline-flex items-center gap-1 rounded-full border border-border/70 bg-background px-2.5 py-1 text-[0.6875rem] font-semibold tabular-nums text-foreground">
          <Flame className="h-3.5 w-3.5 text-primary" />
          {checkin.streak}d streak
        </span>
      </div>

      {pulse && (
        <div className="space-y-2">
          <div className="flex h-2 w-full overflow-hidden rounded-full bg-muted">
            <div className="bg-bull h-full" style={{ width: `${pulse.upPct}%` }} />
            <div className="bg-muted-foreground/30 h-full" style={{ width: `${Math.max(0, 100 - pulse.upPct - pulse.downPct)}%` }} />
            <div className="bg-bear h-full" style={{ width: `${pulse.downPct}%` }} />
          </div>
          <div className="flex items-center justify-between text-[0.6875rem] tabular-nums text-muted-foreground">
            <span className="text-bull font-semibold">{pulse.up} rising</span>
            <span>{pulse.flat} unchanged</span>
            <span className="text-bear font-semibold">{pulse.down} falling</span>
          </div>

          {(pulse.topGainer || pulse.topLoser) && (
            <div className="grid grid-cols-2 gap-2 pt-1">
              {pulse.topGainer && (
                <button
                  type="button"
                  data-small-target
                  onClick={() => navigate(`/stock/${pulse.topGainer!.symbol}`)}
                  className="flex items-center justify-between gap-1.5 rounded-xl border border-border/60 bg-background px-2.5 py-2 text-left hover:border-border transition-colors"
                >
                  <div className="min-w-0">
                    <span className="inline-flex items-center gap-1 text-[0.625rem] font-semibold text-bull">
                      <TrendingUp className="h-3 w-3" /> Top gainer
                    </span>
                    <p className="text-xs font-bold text-foreground truncate">{pulse.topGainer.symbol}</p>
                  </div>
                  <span className="text-xs font-bold tabular-nums text-bull shrink-0">
                    +<RollingNumber value={pulse.topGainer.changePercent.toFixed(2)} />%
                  </span>
                </button>
              )}
              {pulse.topLoser && (
                <button
                  type="button"
                  data-small-target
                  onClick={() => navigate(`/stock/${pulse.topLoser!.symbol}`)}
                  className="flex items-center justify-between gap-1.5 rounded-xl border border-border/60 bg-background px-2.5 py-2 text-left hover:border-border transition-colors"
                >
                  <div className="min-w-0">
                    <span className="inline-flex items-center gap-1 text-[0.625rem] font-semibold text-bear">
                      <TrendingDown className="h-3 w-3" /> Pullback
                    </span>
                    <p className="text-xs font-bold text-foreground truncate">{pulse.topLoser.symbol}</p>
                  </div>
                  <span className="text-xs font-bold tabular-nums text-bear shrink-0">
                    <RollingNumber value={pulse.topLoser.changePercent.toFixed(2)} />%
                  </span>
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* Productive 3-step daily research routine */}
      <div className="border-t border-border/50 pt-3">
        <div className="flex items-center justify-between mb-2">
          <p className="text-[0.6875rem] font-semibold text-muted-foreground">Today's research routine</p>
          <span className="text-[0.6875rem] font-semibold tabular-nums text-primary">
            {checkin.doneToday.length}/{DAILY_TASKS.length} done
          </span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
          {DAILY_TASKS.map((task) => {
            const done = checkin.doneToday.includes(task.id);
            return (
              <button
                key={task.id}
                type="button"
                data-small-target
                onClick={() => completeAndGo(task.id, task.route)}
                className={`flex items-center justify-between gap-1.5 rounded-xl border px-2.5 py-2 text-left text-[0.72rem] font-semibold transition-colors ${
                  done
                    ? "border-primary/35 bg-primary/8 text-foreground"
                    : "border-border/60 bg-background text-muted-foreground hover:text-foreground hover:border-border"
                }`}
              >
                <span className="flex items-center gap-1.5 min-w-0">
                  {done ? (
                    <CheckCircle2 className="h-3.5 w-3.5 text-primary shrink-0" />
                  ) : (
                    <Circle className="h-3.5 w-3.5 text-muted-foreground/60 shrink-0" />
                  )}
                  <span className="truncate">{task.label}</span>
                </span>
                <ArrowUpRight className="h-3 w-3 shrink-0 opacity-60" />
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}
