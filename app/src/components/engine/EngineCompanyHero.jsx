import { RollingNumber } from "@/components/shared/RollingNumber";
import { Link } from "react-router-dom";
import { BarChart3, Bell, ChevronRight, GitCompare } from "lucide-react";
import { financialNumber } from "@/lib/financialPresentation";

const compactNum = (v) => {
  if (v == null || !Number.isFinite(Number(v))) return "—";
  return Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 2 }).format(Number(v));
};

export function EngineCompanyHero({ data, sector, onAlert }) {
  const q = data.quote;
  const change = q?.changePercent;
  const isUp = Number.isFinite(change) ? change >= 0 : true;
  const changeTone = !Number.isFinite(change)
    ? "text-muted-foreground"
    : change === 0
      ? "text-muted-foreground"
      : isUp
        ? "text-bull"
        : "text-bear";
  const showSector = sector && sector.toLowerCase() !== "unknown";

  return (
    <section
      className="engine-company-hero border-b border-border/70 pb-4 space-y-3.5"
      aria-label="Company overview"
    >
      {/* Top row: ticker identity on left, live price & change on right */}
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="rounded bg-muted px-1.5 py-0.5 text-[0.625rem] font-semibold uppercase tracking-wider text-muted-foreground">
              {data.exchange}
            </span>
            {showSector && (
              <span className="rounded bg-muted px-2 py-0.5 text-[0.625rem] font-medium text-muted-foreground truncate max-w-[160px]">
                {sector}
              </span>
            )}
          </div>
          <h2 className="mt-1.5 text-2xl font-bold tracking-tight leading-none text-foreground">
            {data.symbol}
          </h2>
          <p className="mt-1 text-xs text-muted-foreground truncate">
            {data.companyName}
          </p>
        </div>

        <div className="shrink-0 text-right">
          <p className="engine-quote text-2xl font-bold tabular-nums tracking-tight leading-none text-foreground">
            <RollingNumber
              value={
                q
                  ? `${data.currency} ${q.lastPrice.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                  : "Price unavailable"
              }
            />
          </p>
          {Number.isFinite(change) && (
            <p className={`mt-1 text-xs font-semibold tabular-nums whitespace-nowrap ${changeTone}`}>
              {change > 0 ? "+" : ""}
              <RollingNumber value={financialNumber(q.change, data.currency)} /> ({change > 0 ? "+" : ""}
              <RollingNumber value={change.toFixed(2)} />%)
            </p>
          )}
          <p className="mt-1 text-[0.625rem] text-muted-foreground tabular-nums whitespace-nowrap">
            Updated{" "}
            <RollingNumber
              value={
                q?.timestamp
                  ? new Date(q.timestamp).toLocaleString("en-KE", {
                      day: "numeric",
                      month: "short",
                      hour: "2-digit",
                      minute: "2-digit",
                      timeZone: "Africa/Nairobi",
                    })
                  : "date unavailable"
              }
            />
          </p>
        </div>
      </div>

      {/* Clean 2x2 / 4-column intraday quote strip — no cramped wrapping */}
      {q && (
        <dl className="grid grid-cols-2 sm:grid-cols-4 gap-x-4 gap-y-2.5 border-y border-border/50 py-2.5 text-xs tabular-nums">
          <div className="min-w-0">
            <dt className="text-[0.625rem] text-muted-foreground">Open</dt>
            <dd className="mt-0.5 font-semibold whitespace-nowrap">{q.open != null ? Number(q.open).toFixed(2) : "—"}</dd>
          </div>
          <div className="min-w-0">
            <dt className="text-[0.625rem] text-muted-foreground">Day Range</dt>
            <dd className="mt-0.5 font-semibold whitespace-nowrap">
              {q.low != null && q.high != null ? `${Number(q.low).toFixed(2)} – ${Number(q.high).toFixed(2)}` : "—"}
            </dd>
          </div>
          <div className="min-w-0">
            <dt className="text-[0.625rem] text-muted-foreground">Volume</dt>
            <dd className="mt-0.5 font-semibold whitespace-nowrap">{compactNum(q.volume)}</dd>
          </div>
          <div className="min-w-0">
            <dt className="text-[0.625rem] text-muted-foreground">Mkt Cap</dt>
            <dd className="mt-0.5 font-semibold whitespace-nowrap">{q.marketCap != null ? compactNum(q.marketCap) : "—"}</dd>
          </div>
        </dl>
      )}

      {/* Clean neutral action strip */}
      <div className="flex flex-wrap items-center gap-2">
        <Link
          className="inline-flex items-center gap-1.5 rounded-full border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground hover:bg-muted/60 transition-colors"
          to={`/stock/${encodeURIComponent(data.symbol)}`}
        >
          <BarChart3 className="h-3.5 w-3.5 text-muted-foreground" />
          Stock Chart
          <ChevronRight className="h-3 w-3 text-muted-foreground" />
        </Link>
        <Link
          className="inline-flex items-center gap-1.5 rounded-full border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground hover:bg-muted/60 transition-colors"
          to={`/compare?stock=${encodeURIComponent(data.symbol)}`}
        >
          <GitCompare className="h-3.5 w-3.5 text-muted-foreground" />
          Compare Peers
        </Link>
        {typeof onAlert === "function" && (
          <button
            type="button"
            onClick={onAlert}
            className="inline-flex items-center gap-1.5 rounded-full border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground hover:bg-muted/60 transition-colors"
          >
            <Bell className="h-3.5 w-3.5 text-muted-foreground" />
            Price Alert
          </button>
        )}
      </div>
    </section>
  );
}

export function EngineHeadlineMetrics({ data }) {
  const latest = [...data.history]
    .filter((r) => !r.fiscalQuarter)
    .sort((a, b) => a.fiscalYear - b.fiscalYear)
    .at(-1);
  if (!latest)
    return (
      <p className="text-xs text-muted-foreground">
        No annual financial observations are available yet.
      </p>
    );
  return (
    <section
      aria-label="Latest annual financial highlights"
      className="engine-headline-metrics border-b border-border/60 pb-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <p className="text-xs font-semibold text-foreground">
          FY{latest.fiscalYear} Financial Highlights
        </p>
        <p className="engine-metric-basis">
          {latest.basis === "publisher_observation"
            ? "Mapped publisher filings"
            : "Reported statements"}
          {latest.currency ? ` · ${latest.currency}` : ""}
        </p>
      </div>
      <dl className="grid grid-cols-3 gap-3">
        {[
          ["Revenue", "revenue"],
          ["Net Income", "netIncome"],
          ["EPS", "eps"],
        ].map(([label, key]) => (
          <div key={key} className="min-w-0 rounded-xl border border-border/60 bg-muted/20 px-3 py-2.5">
            <dt className="text-[0.625rem] text-muted-foreground">
              {label}
            </dt>
            <dd className="mt-1 text-sm font-bold tabular-nums truncate text-foreground">
              <RollingNumber
                value={
                  key === "eps" && Number.isFinite(latest[key])
                    ? `${latest.currency ? latest.currency + " " : ""}${latest[key].toFixed(2)}`
                    : financialNumber(latest[key], latest.currency ?? "")
                }
              />
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
