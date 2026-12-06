import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { CalendarDays, ChevronLeft, ChevronRight, TrendingDown, TrendingUp } from "lucide-react";
import { RollingNumber } from "@/components/shared/RollingNumber";
import { usePortfolioHistory } from "@/hooks/usePortfolioHistory";

export interface PnlHolding {
  id: string;
  symbol: string;
  name: string;
  shares: number;
  value: number;
  cost: number;
  gain: number;
  gainPct: number;
  weight: number;
  dayChangePct: number;
}

interface PortfolioPnlDeskProps {
  holdings: PnlHolding[];
  showValues: boolean;
}

interface DayDelta {
  date: string; // YYYY-MM-DD
  value: number;
  delta: number;
  deltaPct: number;
}

const WEEKDAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];

function formatKes(value: number, showValues: boolean, signed = true): string {
  if (!showValues) return "••••";
  const prefix = signed ? (value >= 0 ? "+" : "−") : value < 0 ? "−" : "";
  const abs = Math.abs(value);
  if (abs >= 1_000_000) return `${prefix}KES ${(abs / 1_000_000).toFixed(2)}M`;
  if (abs >= 10_000) return `${prefix}KES ${(abs / 1_000).toFixed(1)}k`;
  return `${prefix}KES ${abs.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function PortfolioPnlDesk({ holdings, showValues }: PortfolioPnlDeskProps) {
  const navigate = useNavigate();
  const [rankTab, setRankTab] = useState<"winners" | "losers" | "all">("winners");
  const [monthOffset, setMonthOffset] = useState(0); // 0 = current month, -1 = previous, -2 = two months ago
  const [selectedDate, setSelectedDate] = useState<string | null>(null);

  const replayHoldings = useMemo(
    () =>
      holdings.map((h) => ({
        symbol: h.symbol,
        shares: h.shares,
        avg_cost: h.shares > 0 ? h.cost / h.shares : 0,
      })),
    [holdings],
  );

  const history = usePortfolioHistory(replayHoldings, "3M", holdings.length > 0);

  // Compute genuine day-over-day KES and % deltas strictly from real observed history points.
  const dailyMap = useMemo(() => {
    const map = new Map<string, DayDelta>();
    const pts = history.points;
    for (let i = 1; i < pts.length; i += 1) {
      const prev = pts[i - 1];
      const curr = pts[i];
      if (!prev || !curr || !Number.isFinite(prev.value) || !Number.isFinite(curr.value)) {
        continue;
      }
      const delta = curr.value - prev.value;
      const deltaPct = prev.value > 0 ? (delta / prev.value) * 100 : 0;
      map.set(curr.date.slice(0, 10), {
        date: curr.date.slice(0, 10),
        value: curr.value,
        delta,
        deltaPct,
      });
    }
    return map;
  }, [history.points]);

  // Month calendar matrix
  const calendarModel = useMemo(() => {
    const now = new Date();
    const target = new Date(now.getFullYear(), now.getMonth() + monthOffset, 1);
    const year = target.getFullYear();
    const month = target.getMonth();
    const firstDow = target.getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const monthLabel = target.toLocaleDateString("en-KE", {
      month: "long",
      year: "numeric",
    });

    const cells: (null | { day: number; iso: string; entry?: DayDelta })[] = [];
    for (let i = 0; i < firstDow; i += 1) cells.push(null);

    let winDays = 0;
    let lossDays = 0;
    let monthNet = 0;
    let observedDays = 0;

    for (let day = 1; day <= daysInMonth; day += 1) {
      const mm = String(month + 1).padStart(2, "0");
      const dd = String(day).padStart(2, "0");
      const iso = `${year}-${mm}-${dd}`;
      const entry = dailyMap.get(iso);
      if (entry) {
        observedDays += 1;
        monthNet += entry.delta;
        if (entry.delta > 0.005) winDays += 1;
        else if (entry.delta < -0.005) lossDays += 1;
      }
      cells.push({ day, iso, entry });
    }

    return {
      monthLabel,
      cells,
      winDays,
      lossDays,
      monthNet,
      observedDays,
    };
  }, [monthOffset, dailyMap]);

  const activeDay = selectedDate ? dailyMap.get(selectedDate) ?? null : null;

  // Winners / Losers P&L ranking
  const winners = useMemo(
    () =>
      [...holdings]
        .filter((h) => h.gain >= 0)
        .sort((a, b) => b.gain - a.gain),
    [holdings],
  );
  const losers = useMemo(
    () =>
      [...holdings]
        .filter((h) => h.gain < 0)
        .sort((a, b) => a.gain - b.gain),
    [holdings],
  );

  const rankedList = useMemo(() => {
    if (rankTab === "winners") return winners;
    if (rankTab === "losers") return losers;
    return [...holdings].sort((a, b) => b.gain - a.gain);
  }, [rankTab, winners, losers, holdings]);

  const maxAbsGain = useMemo(
    () => Math.max(...rankedList.map((h) => Math.abs(h.gain)), 1),
    [rankedList],
  );

  return (
    <div className="space-y-6 pt-2">
      {/* ── DAILY P&L CALENDAR ── */}
      <section className="border-t border-border/60 pt-4">
        <div className="flex items-center justify-between mb-3">
          <div>
            <p className="section-eyebrow flex items-center gap-1.5">
              <CalendarDays className="h-3.5 w-3.5 text-primary" />
              Daily P&amp;L Calendar
            </p>
            <p className="text-[0.6875rem] text-muted-foreground mt-0.5">
              {history.basis === "recorded"
                ? "Based on recorded daily portfolio snapshots"
                : "Based on observed NSE daily closing prices"}
            </p>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              data-small-target
              disabled={monthOffset <= -2}
              onClick={() => {
                setMonthOffset((m) => Math.max(-2, m - 1));
                setSelectedDate(null);
              }}
              aria-label="Previous month"
              className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted/60 disabled:opacity-30"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="min-w-[6.5rem] text-center text-xs font-semibold">
              {calendarModel.monthLabel}
            </span>
            <button
              type="button"
              data-small-target
              disabled={monthOffset >= 0}
              onClick={() => {
                setMonthOffset((m) => Math.min(0, m + 1));
                setSelectedDate(null);
              }}
              aria-label="Next month"
              className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted/60 disabled:opacity-30"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Monthly summary KPI strip */}
        <div className="grid grid-cols-3 gap-3 border-y border-border/50 py-2.5 mb-3">
          <div>
            <p className="text-[0.625rem] uppercase tracking-wider text-muted-foreground">
              Month Net
            </p>
            <p
              className={`mt-0.5 text-xs font-bold tabular-nums ${
                calendarModel.observedDays === 0
                  ? "text-muted-foreground"
                  : calendarModel.monthNet >= 0
                    ? "text-bull"
                    : "text-bear"
              }`}
            >
              {calendarModel.observedDays === 0
                ? "—"
                : formatKes(calendarModel.monthNet, showValues)}
            </p>
          </div>
          <div>
            <p className="text-[0.625rem] uppercase tracking-wider text-muted-foreground">
              Up / Down Days
            </p>
            <p className="mt-0.5 text-xs font-bold tabular-nums">
              <span className="text-bull">{calendarModel.winDays}</span>
              <span className="text-muted-foreground mx-1">/</span>
              <span className="text-bear">{calendarModel.lossDays}</span>
            </p>
          </div>
          <div>
            <p className="text-[0.625rem] uppercase tracking-wider text-muted-foreground">
              Sessions
            </p>
            <p className="mt-0.5 text-xs font-bold tabular-nums text-foreground">
              {calendarModel.observedDays} recorded
            </p>
          </div>
        </div>

        {/* Calendar weekday header */}
        <div className="grid grid-cols-7 gap-1 mb-1 text-center text-[0.625rem] font-semibold uppercase tracking-wider text-muted-foreground">
          {WEEKDAYS.map((day) => (
            <div key={day} className="py-1">
              {day}
            </div>
          ))}
        </div>

        {/* Calendar cells */}
        <div className="grid grid-cols-7 gap-1">
          {calendarModel.cells.map((cell, idx) => {
            if (!cell) {
              return <div key={`empty-${idx}`} className="h-11" />;
            }
            const entry = cell.entry;
            const isSelected = selectedDate === cell.iso;
            const isPos = entry && entry.delta > 0.005;
            const isNeg = entry && entry.delta < -0.005;
            const bgClass = !entry
              ? "bg-muted/20 text-muted-foreground/60"
              : isPos
                ? "bg-bull/14 text-bull"
                : isNeg
                  ? "bg-bear/14 text-bear"
                  : "bg-muted/40 text-foreground";

            return (
              <button
                key={cell.iso}
                type="button"
                disabled={!entry}
                onClick={() =>
                  setSelectedDate((prev) => (prev === cell.iso ? null : cell.iso))
                }
                className={`flex h-11 flex-col items-center justify-center rounded-md px-0.5 transition-all ${bgClass} ${
                  isSelected
                    ? "ring-1 ring-primary font-bold"
                    : entry
                      ? "hover:ring-1 hover:ring-primary/50"
                      : "cursor-default"
                }`}
              >
                <span className="text-[0.65rem] font-semibold tabular-nums leading-none">
                  {cell.day}
                </span>
                {entry && (
                  <span className="mt-1 text-[0.55rem] font-bold tabular-nums leading-none truncate max-w-full">
                    {entry.deltaPct >= 0 ? "+" : ""}
                    {entry.deltaPct.toFixed(1)}%
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {activeDay && (
          <div className="mt-3 flex items-center justify-between border-t border-border/50 pt-2.5 text-xs">
            <div>
              <p className="font-semibold text-foreground">{activeDay.date}</p>
              <p className="text-[0.6875rem] text-muted-foreground tabular-nums">
                Close:{" "}
                {showValues
                  ? `KES ${activeDay.value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                  : "••••"}
              </p>
            </div>
            <div className="text-right tabular-nums">
              <p
                className={`font-bold ${activeDay.delta >= 0 ? "text-bull" : "text-bear"}`}
              >
                {formatKes(activeDay.delta, showValues)}
              </p>
              <p
                className={`text-[0.6875rem] ${activeDay.deltaPct >= 0 ? "text-bull" : "text-bear"}`}
              >
                {activeDay.deltaPct >= 0 ? "+" : ""}
                {activeDay.deltaPct.toFixed(2)}%
              </p>
            </div>
          </div>
        )}
      </section>

      {/* ── TOP WINNERS & LOSERS RANKING ── */}
      <section className="border-t border-border/60 pt-4">
        <div className="flex items-center justify-between gap-2 mb-3">
          <p className="section-eyebrow">P&amp;L Ranking by Position</p>
          <div className="flex items-center gap-1">
            {(
              [
                { id: "winners", label: `Winners (${winners.length})` },
                { id: "losers", label: `Losers (${losers.length})` },
                { id: "all", label: "All" },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                data-small-target
                onClick={() => setRankTab(tab.id)}
                className={`h-6 rounded-full px-2.5 text-[0.65rem] font-semibold transition-colors ${
                  rankTab === tab.id
                    ? "bg-primary text-primary-foreground"
                    : "bg-muted/50 text-muted-foreground hover:text-foreground"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {rankedList.length === 0 ? (
          <p className="py-6 text-center text-xs text-muted-foreground">
            {rankTab === "winners"
              ? "No positions in profit yet."
              : "No losing positions right now."}
          </p>
        ) : (
          <div className="divide-y divide-border/50">
            {rankedList.map((item) => {
              const positive = item.gain >= 0;
              const barPct = Math.max(
                4,
                Math.min(100, (Math.abs(item.gain) / maxAbsGain) * 100),
              );
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigate(`/stock/${item.symbol}`)}
                  className="block w-full py-2.5 text-left transition-colors active:bg-muted/25"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0 flex items-center gap-2">
                      {positive ? (
                        <TrendingUp className="h-3.5 w-3.5 text-bull shrink-0" />
                      ) : (
                        <TrendingDown className="h-3.5 w-3.5 text-bear shrink-0" />
                      )}
                      <div className="min-w-0">
                        <p className="text-xs font-bold leading-tight">
                          {item.symbol}
                          <span className="ml-1.5 font-normal text-[0.65rem] text-muted-foreground">
                            {item.weight.toFixed(1)}% wt
                          </span>
                        </p>
                        <p className="truncate text-[0.6875rem] text-muted-foreground">
                          {item.name}
                        </p>
                      </div>
                    </div>

                    <div className="shrink-0 text-right tabular-nums">
                      <p
                        className={`text-xs font-bold ${positive ? "text-bull" : "text-bear"}`}
                      >
                        {formatKes(item.gain, showValues)}
                      </p>
                      <p
                        className={`text-[0.6875rem] font-semibold ${positive ? "text-bull" : "text-bear"}`}
                      >
                        {positive ? "+" : ""}
                        <RollingNumber value={item.gainPct.toFixed(2)} />%
                      </p>
                    </div>
                  </div>
                  <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-muted/50">
                    <div
                      className={`h-full rounded-full ${positive ? "bg-bull" : "bg-bear"}`}
                      style={{ width: `${barPct}%` }}
                    />
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
