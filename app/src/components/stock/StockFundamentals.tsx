import { RollingNumber } from "@/components/shared/RollingNumber";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ChevronRight, Download, FileSpreadsheet, GitCompare, Zap } from "lucide-react";
import { useStockFinancials } from "@/hooks/useStockFinancials";
import { useDividendHistory } from "@/hooks/useDividendHistory";
import { useCompanyProfile } from "@/hooks/useCompanyProfile";
import { useCorporateActions } from "@/hooks/useCorporateActions";
import { useResearch } from "@/hooks/useResearch";
import type { FiscalPeriodType } from "@/api/types";
import { EarningsFundamentals } from "./EarningsFundamentals";
import { PastPerformanceSection } from "./report/PastPerformanceSection";
import { FinancialHealthSection } from "./report/FinancialHealthSection";
import { ManagementSection } from "./report/ManagementSection";
import { FinancialStatementExplorer } from "./FinancialStatementExplorer";
import { ResearchPreview, ValuationPreview } from "./FundamentalResearch";
import { MoomooF10Desk } from "@/components/engine/MoomooF10Desk";
import { CompanyForecast } from "@/components/engine/CompanyFocus";
import { OperationalEfficiency, SegmentDisclosure, ShareholderDisclosures } from "./FundamentalDisclosures";
import { PublisherFinancialTables, usePublisherFinancialCharts } from "./PublisherFinancialTables";
import { investmentThemes } from "@/data/investmentThemes";
import { industryChains } from "@/data/industryChains";

type Panel = "financials" | "shareholders" | "dividends" | "profile" | "forecast";

function compact(value: number, currency = "KES") {
  if (!Number.isFinite(value)) return "—";
  const abs = Math.abs(value);
  const scale = abs >= 1e12 ? 1e12 : abs >= 1e9 ? 1e9 : abs >= 1e6 ? 1e6 : abs >= 1e3 ? 1e3 : 1;
  const suffix = scale === 1e12 ? "T" : scale === 1e9 ? "B" : scale === 1e6 ? "M" : scale === 1e3 ? "K" : "";
  return `${currency} ${(value / scale).toFixed(scale === 1 ? 2 : 1)}${suffix}`;
}
const pct = (value: number) => `${value >= 0 ? "+" : ""}${value.toFixed(2)}%`;
const subTabClass = (active: boolean) =>
  `shrink-0 px-3 py-1.5 text-xs font-semibold rounded-lg whitespace-nowrap border transition-colors ${
    active
      ? "border-primary/45 bg-primary/14 text-primary"
      : "border-border/60 bg-card text-muted-foreground hover:text-foreground"
  }`;

export function StockFundamentals({
  symbol,
  currency,
  price = 0,
  name = symbol,
  sector = "",
  marketCap = "—",
  onExportCsv,
}: {
  symbol: string;
  currency: string;
  price?: number;
  name?: string;
  sector?: string;
  marketCap?: string;
  onExportCsv?: () => void;
}) {
  const navigate = useNavigate();
  const [panel, setPanel] = useState<Panel>("financials");
  const panelRoot = useRef<HTMLDivElement>(null);
  const previousPanel = useRef(panel);
  useLayoutEffect(() => {
    if (previousPanel.current !== panel) panelRoot.current?.scrollIntoView({ block: "start", behavior: "instant" });
    previousPanel.current = panel;
  }, [panel]);
  const [periodType, setPeriodType] = useState<FiscalPeriodType>("annual");
  const { history, isLoading, historyError, refetchHistory } = useStockFinancials(symbol, { periodType, limit: 20 });
  const { history: dividends } = useDividendHistory(symbol);
  const { profile } = useCompanyProfile(symbol);
  const { actions } = useCorporateActions(symbol);
  const { research } = useResearch(symbol);
  const publisherCharts = usePublisherFinancialCharts(symbol);
  const sorted = useMemo(
    () => [...history].sort((a, b) => a.fiscalYear - b.fiscalYear || (a.fiscalQuarter ?? 0) - (b.fiscalQuarter ?? 0)),
    [history],
  );
  const recent = sorted[sorted.length - 1];
  const prior = sorted[sorted.length - 2];
  const resolvedSector = profile?.company.sectorName || sector || "—";

  const matchedThemes = useMemo(
    () => investmentThemes.filter((t) => t.stocks.includes(symbol.toUpperCase())),
    [symbol],
  );
  const matchedChains = useMemo(
    () =>
      industryChains
        .map((c) => ({
          chain: c.title,
          stages: c.stages.filter((s) => s.symbols.includes(symbol.toUpperCase())).map((s) => s.name),
        }))
        .filter((item) => item.stages.length > 0),
    [symbol],
  );

  const splitsAndActions = useMemo(
    () => actions.filter((a) => a.type === "split" || a.type === "bonus_issue" || a.type === "rights_issue"),
    [actions],
  );

  return (
    <div
      ref={panelRoot}
      className="space-y-0"
      style={{ scrollMarginTop: "calc(var(--sticky-header-height,0px) + var(--sticky-nav-height,0px))" }}
    >
      {/* Moomoo Sticky Tinted Sub-Tab Pill Row */}
      <div
        className="sticky top-[calc(var(--sticky-header-height,0px)+var(--sticky-nav-height,0px))] z-20 -mx-4 px-4 flex gap-1.5 overflow-x-auto scrollbar-hide border-b border-border/60 py-2.5 bg-background/95 backdrop-blur-xl"
        role="tablist"
        aria-label="Fundamentals category"
      >
        {(
          [
            ["financials", `Financials (${currency})`],
            ["shareholders", "Shareholders"],
            ["dividends", "Dividends"],
            ["profile", "Profile"],
            ["forecast", "Forecast"],
          ] as const
        ).map(([id, label]) => (
          <button
            data-small-target
            key={id}
            type="button"
            role="tab"
            aria-selected={panel === id}
            onClick={() => setPanel(id)}
            className={subTabClass(panel === id)}
          >
            {label}
          </button>
        ))}
      </div>

      {/* ==================== FINANCIALS (KES) ==================== */}
      {panel === "financials" && (
        <div className="space-y-0">
          {/* Moomoo Engine Banner inside Financials */}
          <div className="pt-3 pb-1">
            <div className="flex items-center justify-between gap-3 rounded-xl border border-border/60 bg-card px-3.5 py-2.5">
              <div className="flex items-center gap-2 min-w-0">
                <span className="inline-flex items-center gap-1 rounded-md bg-primary/15 px-2 py-0.5 text-[0.6875rem] font-bold text-primary shrink-0">
                  <Zap className="h-3 w-3" />
                  Engine
                </span>
                <p className="text-xs text-muted-foreground truncate">
                  Full F10 audit, DuPont ROE &amp; DCF lab for {symbol}
                </p>
              </div>
              <button
                type="button"
                onClick={() => navigate(`/engine?symbol=${encodeURIComponent(symbol)}&tool=Briefing`)}
                className="shrink-0 rounded-full bg-primary px-3 py-1 text-[0.6875rem] font-bold text-primary-foreground hover:bg-primary/90"
              >
                Explore
              </button>
            </div>
          </div>

          <EarningsFundamentals symbol={symbol} currency={currency} mode="reported" />
          <ResearchPreview symbol={symbol} currency={currency} />
          <ValuationPreview symbol={symbol} name={name} sector={resolvedSector} price={price} currency={currency} />
          <SegmentDisclosure symbol={symbol} currency={currency} />
          <OperationalEfficiency symbol={symbol} currency={currency} employees={profile?.company.employees} history={sorted} />

          {/* Moomoo Full-Width Stock Compare Card */}
          <div className="border-t border-border/70 py-3">
            <Link
              to={`/compare?stock=${encodeURIComponent(symbol)}`}
              className="flex items-center justify-between rounded-xl border border-border/60 bg-card px-3.5 py-3 hover:border-border transition-colors"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/12 text-primary">
                  <GitCompare className="h-4 w-4" />
                </span>
                <div className="min-w-0">
                  <p className="text-xs font-bold text-foreground">Stock Compare</p>
                  <p className="text-[0.6875rem] text-muted-foreground truncate">
                    Compare {symbol} multiples, margins &amp; growth side by side
                  </p>
                </div>
              </div>
              <ChevronRight className="h-4 w-4 text-muted-foreground shrink-0" />
            </Link>
          </div>

          <MoomooF10Desk symbol={symbol} mode="dupont" />

          {/* Reported Financials Header + Period Switch */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/70 py-4">
            <div>
              <h3 className="text-base font-bold tracking-tight">Reported financials</h3>
              <p className="text-xs text-muted-foreground">
                {recent?.reportedAt ? `Filed ${new Date(recent.reportedAt).toLocaleDateString()}` : "Company filings on record"} · {currency}
                {marketCap && marketCap !== "—" ? ` · Mkt Cap ${marketCap}` : ""}
              </p>
            </div>
            <div className="flex gap-1.5" role="tablist" aria-label="Financial period">
              <button
                data-small-target
                type="button"
                role="tab"
                aria-selected={periodType === "annual"}
                onClick={() => setPeriodType("annual")}
                className={subTabClass(periodType === "annual")}
              >
                Annual
              </button>
              <button
                data-small-target
                type="button"
                role="tab"
                aria-selected={periodType === "quarterly"}
                onClick={() => setPeriodType("quarterly")}
                className={subTabClass(periodType === "quarterly")}
              >
                Quarterly
              </button>
            </div>
          </div>

          {isLoading && !recent && <p className="py-6 text-sm text-muted-foreground">Loading reported statements…</p>}
          {historyError && (
            <p role="status" className="py-3 text-sm text-muted-foreground">
              {recent ? "Showing saved statements." : "Statements temporarily unavailable."}{" "}
              <button type="button" className="text-primary underline" onClick={() => void refetchHistory()}>
                Retry
              </button>
            </p>
          )}
          {recent && (
            <section className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-3 border-y border-border/50 py-3.5 mb-1 text-sm">
              <div>
                <p className="text-xs text-muted-foreground">Revenue</p>
                <p className="font-semibold tabular-nums">{recent.revenue == null ? "—" : compact(Number(recent.revenue), currency)}</p>
                {recent.revenue != null && prior?.revenue && (
                  <p className="text-xs text-muted-foreground">
                    {pct(((Number(recent.revenue) - Number(prior.revenue)) / Math.abs(Number(prior.revenue))) * 100)} vs prior
                  </p>
                )}
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Net income</p>
                <p className="font-semibold tabular-nums">{recent.netIncome == null ? "—" : compact(Number(recent.netIncome), currency)}</p>
                {recent.netIncome != null && prior?.netIncome && (
                  <p className="text-xs text-muted-foreground">
                    {pct(((Number(recent.netIncome) - Number(prior.netIncome)) / Math.abs(Number(prior.netIncome))) * 100)} vs prior
                  </p>
                )}
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Total assets</p>
                <p className="font-semibold tabular-nums">{recent.totalAssets == null ? "—" : compact(Number(recent.totalAssets), currency)}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Total liabilities</p>
                <p className="font-semibold tabular-nums">{recent.totalLiabilities == null ? "—" : compact(Number(recent.totalLiabilities), currency)}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Total equity</p>
                <p className="font-semibold tabular-nums">{recent.totalEquity == null ? "—" : compact(Number(recent.totalEquity), currency)}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Operating cash flow</p>
                <p className="font-semibold tabular-nums">{recent.operatingCashFlow == null ? "—" : compact(Number(recent.operatingCashFlow), currency)}</p>
              </div>
            </section>
          )}

          {(!publisherCharts.data?.length || recent) &&
            (["Financial indicators", "Income statement", "Balance sheet", "Cash flows"] as const).map((title) => (
              <FinancialStatementExplorer
                key={`${title}-${periodType}`}
                title={title}
                symbol={symbol}
                history={sorted}
                currency={currency}
                periodType={periodType}
                onPeriodTypeChange={setPeriodType}
              />
            ))}

          <PublisherFinancialTables symbol={symbol} />
          <section className="border-t border-border/70 py-5">
            <h3 className="text-base font-semibold mb-4">Financial health &amp; liquidity</h3>
            <FinancialHealthSection symbol={symbol} currency={currency} />
          </section>
          <section className="border-t border-border/70 py-5">
            <h3 className="text-base font-semibold mb-4">Past performance</h3>
            <PastPerformanceSection symbol={symbol} currency={currency} />
          </section>
          <button
            type="button"
            onClick={() => setPanel("forecast")}
            className="flex w-full items-center justify-between gap-3 border-t border-border/70 py-4 text-left"
          >
            <span>
              <span className="block text-sm font-semibold text-primary">Continue with Engine Forecast</span>
              <span className="block text-xs text-muted-foreground">Ratings, financial estimates &amp; expanded Engine research</span>
            </span>
            <ChevronRight className="h-4 w-4 text-primary shrink-0" />
          </button>
        </div>
      )}

      {/* ==================== SHAREHOLDERS ==================== */}
      {panel === "shareholders" && (
        <ShareholderDisclosures symbol={symbol} currency={currency} sector={resolvedSector} />
      )}

      {/* ==================== DIVIDENDS ==================== */}
      {panel === "dividends" && (
        <div>
          <section className="py-5">
            <h3 className="text-base font-bold tracking-tight">Dividends</h3>
            <div className="grid grid-cols-2 gap-3 mt-3.5 text-sm">
              <div className="rounded-xl border border-border/60 bg-card p-3">
                <p className="text-xs text-muted-foreground">Latest DPS</p>
                <p className="text-lg font-bold mt-0.5 tabular-nums">
                  {dividends.length ? compact(dividends[dividends.length - 1].dps, currency) : "—"}
                </p>
              </div>
              <div className="rounded-xl border border-border/60 bg-card p-3">
                <p className="text-xs text-muted-foreground">Dividend yield</p>
                <p className="text-lg font-bold mt-0.5 tabular-nums">
                  <RollingNumber
                    value={research?.ratios.dividendYield != null ? `${(Number(research.ratios.dividendYield) * 100).toFixed(2)}%` : "—"}
                  />
                </p>
              </div>
            </div>
            {dividends.length ? (
              <div className="mt-4 divide-y divide-border/50 border-t border-border/50">
                {dividends.map((row) => (
                  <div key={row.year} className="flex items-center justify-between py-2.5 text-sm tabular-nums">
                    <span className="text-muted-foreground">FY {row.year}</span>
                    <span className="font-semibold">{compact(row.dps, currency)}</span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="mt-5 flex flex-col items-center justify-center rounded-xl border border-border/50 bg-card/50 py-8 text-center">
                <FileSpreadsheet className="h-7 w-7 text-muted-foreground/45 mb-2" />
                <p className="text-xs font-semibold text-muted-foreground">No Data</p>
                <p className="mt-1 text-[0.6875rem] text-muted-foreground/80">
                  No verified dividend payments are on file for {symbol}.
                </p>
              </div>
            )}
          </section>

          <section className="border-t border-border/70 py-5">
            <h3 className="text-base font-bold tracking-tight mb-3">Stock Splits &amp; Actions</h3>
            {splitsAndActions.length > 0 ? (
              <div className="overflow-hidden rounded-xl border border-border/60 bg-card">
                <div className="grid grid-cols-2 border-b border-border/50 px-3.5 py-2 text-[0.6875rem] font-semibold text-muted-foreground">
                  <span>Action / Ratio</span>
                  <span className="text-right">Date</span>
                </div>
                <div className="divide-y divide-border/40">
                  {splitsAndActions.map((a) => (
                    <div key={a.id} className="grid grid-cols-2 items-center px-3.5 py-2.5 text-xs tabular-nums">
                      <span className="font-semibold capitalize text-foreground">{a.type.replace(/_/g, " ")}</span>
                      <span className="text-right text-muted-foreground">
                        {new Date(a.effectiveDate ?? a.announcedAt).toLocaleDateString()}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center rounded-xl border border-border/50 bg-card/50 py-7 text-center">
                <p className="text-xs font-semibold text-muted-foreground">No Data</p>
                <p className="mt-1 text-[0.6875rem] text-muted-foreground/80">
                  No verified splits or bonus issues on record for {symbol}.
                </p>
              </div>
            )}
          </section>
        </div>
      )}

      {/* ==================== PROFILE ==================== */}
      {panel === "profile" && (
        <div className="divide-y divide-border/70">
          {/* 1. Company Overview */}
          <section className="py-5 space-y-3">
            <h3 className="text-base font-bold tracking-tight">Company Overview</h3>
            <p className="text-sm leading-relaxed text-foreground/90">
              {profile?.company.description || `${name} is listed on the Nairobi Securities Exchange.`}
            </p>
            <dl className="divide-y divide-border/50 rounded-xl border border-border/60 bg-card px-3.5 text-xs">
              {[
                ["Headquarters", profile?.company.headquarters || "Nairobi, Kenya"],
                ["Founded", profile?.company.founded || "—"],
                ["Employees", profile?.company.employees || "—"],
                ["Website", profile?.company.website || "—"],
              ].map(([label, value]) => (
                <div key={label} className="flex items-center justify-between gap-4 py-2.5">
                  <dt className="text-muted-foreground">{label}</dt>
                  <dd className="text-right font-medium text-foreground truncate max-w-[65%]">{value}</dd>
                </div>
              ))}
            </dl>
          </section>

          {/* 2. Category (Moomoo: Industry · Investment Theme · Industry Chain) */}
          <section className="py-5 space-y-3">
            <h3 className="text-base font-bold tracking-tight">Category</h3>
            <div className="divide-y divide-border/50 rounded-xl border border-border/60 bg-card px-3.5 text-xs">
              <div className="flex items-center justify-between gap-4 py-3">
                <span className="text-muted-foreground shrink-0">Industry</span>
                <span className="font-semibold text-foreground text-right">{resolvedSector}</span>
              </div>
              <div className="flex items-start justify-between gap-4 py-3">
                <span className="text-muted-foreground shrink-0 pt-0.5">Investment Theme</span>
                <div className="flex flex-wrap justify-end gap-1.5">
                  {matchedThemes.length > 0 ? (
                    matchedThemes.map((t) => (
                      <Link
                        key={t.slug}
                        to="/markets/themes"
                        className="rounded-md border border-primary/30 bg-primary/10 px-2 py-0.5 text-[0.6875rem] font-semibold text-primary"
                      >
                        {t.title}
                      </Link>
                    ))
                  ) : (
                    <span className="text-muted-foreground">—</span>
                  )}
                </div>
              </div>
              <div className="flex items-start justify-between gap-4 py-3">
                <span className="text-muted-foreground shrink-0 pt-0.5">Industry Chain</span>
                <div className="flex flex-wrap justify-end gap-1.5">
                  {matchedChains.length > 0 ? (
                    matchedChains.map((c) => (
                      <Link
                        key={c.chain}
                        to="/markets/industry"
                        className="rounded-md border border-border/70 bg-muted/40 px-2 py-0.5 text-[0.6875rem] font-medium text-foreground"
                      >
                        {c.chain} · {c.stages.join(", ")}
                      </Link>
                    ))
                  ) : (
                    <span className="text-muted-foreground">—</span>
                  )}
                </div>
              </div>
            </div>
          </section>

          {/* 3. Executives */}
          <section className="py-5 space-y-3">
            <h3 className="text-base font-bold tracking-tight">Executives</h3>
            {profile?.company.ceo && (
              <div className="flex items-center justify-between rounded-xl border border-border/60 bg-card px-3.5 py-3 text-xs">
                <span className="text-muted-foreground">Chief Executive Officer</span>
                <span className="font-semibold text-foreground">{profile.company.ceo}</span>
              </div>
            )}
            <ManagementSection symbol={symbol} />
          </section>

          {/* 4. Data Export */}
          {onExportCsv && (
            <section className="py-4">
              <button
                type="button"
                onClick={onExportCsv}
                className="flex w-full items-center justify-between rounded-xl border border-border/60 bg-card px-3.5 py-3 text-left hover:border-border transition-colors"
              >
                <div className="flex items-center gap-2.5">
                  <Download className="h-4 w-4 text-primary shrink-0" />
                  <div>
                    <p className="text-xs font-semibold text-foreground">Export Verified OHLCV History (CSV)</p>
                    <p className="text-[0.65rem] text-muted-foreground">Download current chart timeframe market data</p>
                  </div>
                </div>
                <ChevronRight className="h-4 w-4 text-muted-foreground shrink-0" />
              </button>
            </section>
          )}
        </div>
      )}

      {/* ==================== FORECAST ==================== */}
      {panel === "forecast" && <CompanyForecast symbol={symbol} currency={currency} />}
    </div>
  );
}
