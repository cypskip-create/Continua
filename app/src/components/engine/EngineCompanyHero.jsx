import { RollingNumber } from "@/components/shared/RollingNumber";
import { Link } from "react-router-dom";
import { ArrowUpRight, ArrowDownRight, BarChart3, Bell, ChevronRight, GitCompare } from "lucide-react";
import { financialNumber } from "@/lib/financialPresentation";

const compactNum = (v) => {
  if (v == null || !Number.isFinite(Number(v))) return "—";
  return Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 2 }).format(Number(v));
};

export function EngineCompanyHero({ data, sector, onAlert }) {
  const q = data.quote;
  const change = q?.changePercent;
  const isUp = Number.isFinite(change) ? change >= 0 : true;
  const toneText = !Number.isFinite(change)
    ? "text-foreground"
    : isUp
      ? "text-bull"
      : "text-bear";
  const toneBadge = !Number.isFinite(change)
    ? "bg-muted text-muted-foreground"
    : isUp
      ? "bg-bull/12 text-bull"
      : "bg-bear/12 text-bear";

  return (
    <section
      className="engine-company-hero rounded-2xl border border-border/70 bg-card p-4 space-y-3.5"
      aria-label="Company overview"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="rounded-md bg-primary/12 px-1.5 py-0.5 text-[0.625rem] font-bold uppercase tracking-wider text-primary">
              {data.exchange}
            </span>
            {sector && (
              <span className="rounded-md bg-muted/70 px-2 py-0.5 text-[0.625rem] font-semibold text-muted-foreground">
                {sector}
              </span>
            )}
          </div>
          <h2 className="mt-1.5 text-2xl font-extrabold tracking-tight leading-none">
            {data.symbol}
          </h2>
          <p className="mt-1 text-xs font-medium text-muted-foreground truncate">
            {data.companyName}
          </p>
        </div>

        <div className="shrink-0 text-right">
          <p className={`engine-quote text-2xl font-extrabold tabular-nums tracking-tight leading-none ${toneText}`}>
            <RollingNumber
              value={
                q
                  ? `${data.currency} ${q.lastPrice.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                  : "Price unavailable"
              }
            />
          </p>
          {Number.isFinite(change) && (
            <div className={`mt-1.5 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[0.6875rem] font-bold tabular-nums ${toneBadge}`}>
              {isUp ? <ArrowUpRight className="h-3 w-3" /> : <ArrowDownRight className="h-3 w-3" />}
              <span>
                {change >= 0 ? "+" : ""}
                <RollingNumber value={financialNumber(q.change, data.currency)} /> ({change >= 0 ? "+" : ""}
                <RollingNumber value={change.toFixed(2)} />%)
              </span>
            </div>
          )}
          <p className="mt-1 text-[0.625rem] text-muted-foreground tabular-nums">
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

      {/* Moomoo-style 4-column intraday quote summary bar */}
      {q && (
        <dl className="grid grid-cols-4 gap-2 border-y border-border/50 py-2.5 text-[0.6875rem] tabular-nums">
          <div>
            <dt className="text-[0.6rem] uppercase tracking-wide text-muted-foreground">Open</dt>
            <dd className="mt-0.5 font-bold">{q.open != null ? Number(q.open).toFixed(2) : "—"}</dd>
          </div>
          <div>
            <dt className="text-[0.6rem] uppercase tracking-wide text-muted-foreground">High / Low</dt>
            <dd className="mt-0.5 font-bold truncate">
              {q.high != null && q.low != null ? `${Number(q.high).toFixed(2)} / ${Number(q.low).toFixed(2)}` : "—"}
            </dd>
          </div>
          <div>
            <dt className="text-[0.6rem] uppercase tracking-wide text-muted-foreground">Volume</dt>
            <dd className="mt-0.5 font-bold">{compactNum(q.volume)}</dd>
          </div>
          <div>
            <dt className="text-[0.6rem] uppercase tracking-wide text-muted-foreground">Mkt Cap</dt>
            <dd className="mt-0.5 font-bold">{q.marketCap != null ? compactNum(q.marketCap) : "—"}</dd>
          </div>
        </dl>
      )}

      {/* Quick Terminal Action Strip (Research & Tracking Only — No Trading) */}
      <div className="flex flex-wrap items-center gap-2">
        <Link
          className="inline-flex items-center gap-1 rounded-full bg-primary/12 px-3 py-1 text-[0.6875rem] font-semibold text-primary hover:bg-primary/20 transition-colors"
          to={`/stock/${encodeURIComponent(data.symbol)}`}
        >
          <BarChart3 className="h-3 w-3" />
          Stock Chart &amp; Detail
          <ChevronRight className="h-3 w-3" />
        </Link>
        <Link
          className="inline-flex items-center gap-1 rounded-full border border-border/70 bg-muted/30 px-3 py-1 text-[0.6875rem] font-semibold text-foreground hover:bg-muted/60 transition-colors"
          to={`/compare?stock=${encodeURIComponent(data.symbol)}`}
        >
          <GitCompare className="h-3 w-3 text-muted-foreground" />
          Compare Peers
        </Link>
        {typeof onAlert === "function" && (
          <button
            type="button"
            onClick={onAlert}
            className="inline-flex items-center gap-1 rounded-full border border-border/70 bg-muted/30 px-3 py-1 text-[0.6875rem] font-semibold text-foreground hover:bg-muted/60 transition-colors"
          >
            <Bell className="h-3 w-3 text-muted-foreground" />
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
      className="engine-headline-metrics rounded-2xl border border-border/70 bg-card p-4"
    >
      <div className="flex items-center justify-between gap-2 mb-3">
        <p className="text-xs font-bold uppercase tracking-wider text-primary">
          F10 Financial Highlights · FY{latest.fiscalYear}
        </p>
        <p className="engine-metric-basis text-[0.625rem] text-muted-foreground">
          {latest.basis === "publisher_observation"
            ? "Mapped publisher filings"
            : "Reported statements"}
          {latest.currency ? ` · ${latest.currency}` : ""}
        </p>
      </div>
      <dl className="grid grid-cols-3 gap-2.5">
        {[
          ["Revenue", "revenue"],
          ["Net Income", "netIncome"],
          ["EPS", "eps"],
        ].map(([label, key]) => (
          <div key={key} className="min-w-0 rounded-xl bg-muted/30 px-3 py-2.5">
            <dt className="text-[0.625rem] uppercase tracking-wider text-muted-foreground">
              {label}
            </dt>
            <dd className="mt-1 text-sm font-extrabold tabular-nums truncate">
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
