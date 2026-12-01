import { RollingNumber } from "@/components/shared/RollingNumber";
import { Link } from "react-router-dom";
import { ChevronRight } from "lucide-react";
import { financialNumber } from "@/lib/financialPresentation";

export function EngineCompanyHero({ data, sector }) {
  const q = data.quote;
  const change = q?.changePercent;
  return (
    <section
      className="engine-company-hero flex items-start justify-between gap-4 border-b border-border/70 pb-4"
      aria-label="Company overview"
    >
      <div className="min-w-0">
        <p className="engine-kicker text-[0.6875rem] font-bold uppercase tracking-wider text-primary">
          {data.symbol} · {data.exchange}
        </p>
        <h2 className="mt-0.5 text-2xl font-bold tracking-tight leading-none">
          {data.symbol}
        </h2>
        <p className="mt-1 text-xs font-medium text-muted-foreground truncate">
          {data.companyName}
        </p>
        {sector && (
          <span className="mt-2 inline-block rounded-full bg-muted/60 px-2 py-0.5 text-[0.625rem] font-medium text-muted-foreground">
            {sector}
          </span>
        )}
      </div>
      <div className="shrink-0 text-right">
        <p className="engine-quote text-xl font-bold tabular-nums tracking-tight">
          <RollingNumber
            value={
              q
                ? `${data.currency} ${q.lastPrice.toLocaleString(undefined, { maximumFractionDigits: 2 })}`
                : "Price unavailable"
            }
          />
        </p>
        {Number.isFinite(change) && (
          <p
            className={`mt-1 text-xs font-semibold tabular-nums ${change >= 0 ? "text-bull" : "text-bear"}`}
          >
            {change >= 0 ? "+" : ""}
            <RollingNumber value={financialNumber(q.change, data.currency)} /> (
            {change >= 0 ? "+" : ""}
            <RollingNumber value={change.toFixed(2)} />%)
          </p>
        )}
        <p className="mt-1.5 text-[0.625rem] text-muted-foreground tabular-nums">
          Quote{" "}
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
        <Link
          className="mt-2 inline-flex items-center gap-0.5 rounded-full bg-primary/12 px-2.5 py-1 text-[0.6875rem] font-semibold text-primary hover:bg-primary/20 transition-colors"
          to={`/stock/${encodeURIComponent(data.symbol)}`}
        >
          Stock details
          <ChevronRight className="h-3 w-3" />
        </Link>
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
      <p className="engine-metric-basis text-[0.6875rem] text-muted-foreground mb-2.5">
        FY{latest.fiscalYear} ·{" "}
        {latest.basis === "publisher_observation"
          ? "Mapped publisher observations"
          : "Reported financial statements"}
        {!latest.currency
          ? " · Currency not specified by source"
          : ` · ${latest.currency}`}
      </p>
      <dl className="grid grid-cols-3 gap-3">
        {[
          ["Revenue", "revenue"],
          ["Net income", "netIncome"],
          ["EPS", "eps"],
        ].map(([label, key]) => (
          <div key={key} className="min-w-0">
            <dt className="text-[0.625rem] uppercase tracking-wider text-muted-foreground">
              {label}
            </dt>
            <dd className="mt-0.5 text-sm font-bold tabular-nums truncate">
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
