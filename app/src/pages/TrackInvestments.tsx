import { AnimatedEmptyScene } from "@/components/shared/AnimatedEmptyScene";
import { useStickyHeights } from "@/hooks/useStickyHeights";
import { RollingNumber } from "@/components/shared/RollingNumber";
import { useState, useMemo, useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { refreshPageData } from "@/lib/pageRefresh";
import { usePageState } from "@/hooks/usePageState";
import { Button } from "@/components/ui/button";
import { Skeleton, SkeletonRegion } from "@/components/ui/skeleton";
import { AddInvestmentDialog } from "@/components/portfolio/AddInvestmentDialog";
import { RobinhoodPerformanceChart } from "@/components/portfolio/RobinhoodPerformanceChart";
import { EngineLaunchButton } from "@/components/shared/EngineLaunchButton";
import { PortfolioSnowflake } from "@/components/portfolio/PortfolioSnowflake";
import { PortfolioInsights } from "@/components/portfolio/PortfolioInsights";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  ArrowUpRight,
  ArrowDownRight,
  Eye,
  EyeOff,
  RefreshCw,
  ChevronDown,
  Share,
} from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { useNavigate, useSearchParams } from "react-router-dom";

import { usePortfolioEngine } from "@/hooks/usePortfolioEngine";
import {
  PortfolioEngineOverview,
  PortfolioEngineWorkspace,
} from "@/components/portfolio/PortfolioEngine";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import { ReturnsBreakdown } from "@/components/portfolio/ReturnsBreakdown";
import { ReturnsContributors } from "@/components/portfolio/ReturnsContributors";
import { PortfolioPnlDesk } from "@/components/portfolio/PortfolioPnlDesk";
import { PortfolioValuations } from "@/components/portfolio/PortfolioValuations";
import { DividendQuality } from "@/components/portfolio/DividendQuality";
import { FullLock } from "@/components/portfolio/FullLock";
import { DividendCalendar } from "@/components/portfolio/DividendCalendar";
import { DividendForecast } from "@/components/portfolio/DividendForecast";
import { DividendHistory } from "@/components/portfolio/DividendHistory";
import { DividendContributors } from "@/components/portfolio/DividendContributors";
import { PortfolioRisksRewards } from "@/components/portfolio/PortfolioRisksRewards";
import { KeyMetricsBenchmarks } from "@/components/portfolio/KeyMetricsBenchmarks";
import { PortfolioDiversification } from "@/components/portfolio/PortfolioDiversification";
import { PortfolioUpdates } from "@/components/portfolio/PortfolioUpdates";
import { PortfolioScorecard } from "@/components/portfolio/PortfolioScorecard";

import {RiskIntelligence} from "@/components/engine/RiskIntelligence";
import { ShareDilution } from "@/components/portfolio/ShareDilution";
import { PaperTradingDesk } from "@/components/portfolio/PaperTradingDesk";
import { useProfile } from "@/hooks/useProfile";
import { HoldingsList } from "@/components/portfolio/HoldingsList";
import { PortfolioVisibilityToggles } from "@/components/portfolio/PortfolioVisibilityToggles";
import { SharePortfolioDialog } from "@/components/social/SharePortfolioDialog";
import { ResponsiveContainer, PieChart, Pie, Cell } from "recharts";
import { fx } from "@/lib/chartPalette";

const ALLOC_COLORS = [
  fx.revenue,
  fx.netIncome,
  fx.assets,
  fx.foreign,
  fx.liabilities,
  fx.operatingIncome,
  fx.eps,
  fx.retail,
];

type SortKey = "value" | "gain" | "day" | "name";
type HoldingFilter = "all" | "gainers" | "losers";
type PortfolioTab =
  | "holdings"
  | "paper"
  | "returns"
  | "updates"
  | "valuations"
  | "dividends"
  | "analysis";

const PORTFOLIO_TABS: { id: PortfolioTab; label: string }[] = [
  { id: "holdings", label: "Holdings" },
  { id: "paper", label: "Paper Trading" },
  { id: "returns", label: "Returns" },
  { id: "updates", label: "Updates" },
  { id: "valuations", label: "Valuations" },
  { id: "dividends", label: "Dividends" },
  { id: "analysis", label: "Analysis" },
];

export default function TrackInvestments() {
  const stickyRoot = useStickyHeights();
  const { toast } = useToast();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const { profile, updateProfile } = useProfile();
  const isPremium =
    profile?.subscription_plan === "premium" ||
    profile?.subscription_plan === "premium_plus";
  const [showBalance, setShowBalance] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [sortBy, setSortBy] = useState<SortKey>("value");
  const [sortAsc, setSortAsc] = useState(false);
  const [holdingFilter, setHoldingFilter] = useState<HoldingFilter>("all");
  const [chartMode, setChartMode] = useState<"value" | "performance">("value");
  const [allocationMode, setAllocationMode] = useState<"asset" | "sector">(
    "sector",
  );
  const [selectedSlice, setSelectedSlice] = useState<string | null>(null);
  const [privacyPanelOpen, setPrivacyPanelOpen] = useState(false);
  const [shareDialogOpen, setShareDialogOpen] = useState(false);
  const [activeTab, setActiveTab] = usePageState<PortfolioTab>(
    "portfolio:tab",
    "holdings",
  );
  useEffect(() => {
    const tabParam = searchParams.get("tab") as PortfolioTab | null;
    if (tabParam && PORTFOLIO_TABS.some((t) => t.id === tabParam)) {
      setActiveTab(tabParam);
    }
  }, [searchParams, setActiveTab]);
  const isPremiumPlus = profile?.subscription_plan === "premium_plus";
  const engine = usePortfolioEngine(isPremium, activeTab === "analysis", isPremiumPlus,activeTab);
  const {
    portfolio,
    loading,
    removeFromPortfolio,
    refetch,
    liveQuotes,
    stats,
  } = engine;

  // Live Continua Data Layer quotes — the SAME quotes HoldingsList (rendered further
  // down) uses internally, so this page's total balance / allocation chart can't disagree
  // with what the individual holding rows show. A position with no live quote yet is
  // excluded from `holdings` (and every derived chart/widget below) rather than priced
  // from a fabricated fallback — see `pricingCount` for a "pricing N more…" note.
  const getLivePrice = (symbol: string): number | undefined =>
    liveQuotes[symbol.toUpperCase()]?.price;

  const pricingCount = portfolio.length - stats.pricedCount;

  const holdings = useMemo(() => {
    const items = portfolio
      .map((h) => {
        const quote = liveQuotes[h.symbol.toUpperCase()];
        if (!quote) return null;
        const price = quote.price;
        const value = price * h.shares;
        const cost = h.avg_cost * h.shares;
        const gain = value - cost;
        const gainPct = cost > 0 ? (gain / cost) * 100 : 0;
        const weight =
          stats.totalValue > 0 ? (value / stats.totalValue) * 100 : 0;
        const dayChangeAbs = quote.dayChangeAbs;
        const dayChangePct =
          price - dayChangeAbs > 0
            ? (dayChangeAbs / (price - dayChangeAbs)) * 100
            : 0;
        return {
          ...h,
          price,
          value,
          cost,
          gain,
          gainPct,
          weight,
          dayChangePct,
        };
      })
      .filter((h): h is NonNullable<typeof h> => h !== null);
    items.sort((a, b) => {
      if (sortBy === "value")
        return sortAsc ? a.value - b.value : b.value - a.value;
      if (sortBy === "gain")
        return sortAsc ? a.gainPct - b.gainPct : b.gainPct - a.gainPct;
      if (sortBy === "day")
        return sortAsc
          ? a.dayChangePct - b.dayChangePct
          : b.dayChangePct - a.dayChangePct;
      return sortAsc
        ? a.symbol.localeCompare(b.symbol)
        : b.symbol.localeCompare(a.symbol);
    });
    return items;
  }, [portfolio, sortBy, sortAsc, stats.totalValue, liveQuotes]);

  const filteredHoldings = useMemo(() => {
    if (holdingFilter === "gainers") return holdings.filter((h) => h.gain >= 0);
    if (holdingFilter === "losers") return holdings.filter((h) => h.gain < 0);
    return holdings;
  }, [holdings, holdingFilter]);

  const profitableCount = useMemo(
    () => holdings.filter((h) => h.gain >= 0).length,
    [holdings],
  );

  const sectorAlloc = useMemo(() => {
    const map: Record<string, number> = {};
    holdings.forEach((h) => {
      const s = h.sector || "Other";
      map[s] = (map[s] || 0) + h.value;
    });
    const colors = [
      "bg-primary",
      "bg-[hsl(var(--chart-2))]",
      "bg-chart-3",
      "bg-chart-4",
      "bg-chart-5",
      "bg-muted-foreground",
    ];
    return Object.entries(map)
      .map(([name, value], i) => ({
        name,
        value,
        pct: stats.totalValue > 0 ? (value / stats.totalValue) * 100 : 0,
        color: colors[i % colors.length],
      }))
      .sort((a, b) => b.value - a.value);
  }, [holdings, stats.totalValue]);

  const assetAlloc = useMemo(() => {
    return holdings
      .map((h) => ({
        name: h.symbol,
        value: h.value,
        pct: stats.totalValue > 0 ? (h.value / stats.totalValue) * 100 : 0,
      }))
      .sort((a, b) => b.value - a.value);
  }, [holdings, stats.totalValue]);

  const activeAlloc = allocationMode === "asset" ? assetAlloc : sectorAlloc;

  // ── VALUATIONS ──
  // Real, per-symbol model-based fair values (see usePortfolioValuations),
  // fetched in parallel for every distinct holding.
  const { valuations, isLoading: valuationsLoading } = engine.valuations;
  const { data: dividendData } = engine.dividends;

  // ── RETURNS ──
  // Unrealized P&L is the one figure Continua can compute with full
  // confidence today (live price vs avg cost). Realized P&L and currency
  // effects need closed-lot / multi-currency tracking we don't have yet,
  // so those columns honestly show "No Data" rather than a fabricated
  // number. Dividends use the same real, confirmed trailing-12m payout
  // data (usePortfolioDividends) that Dividend Quality/Forecast/History
  // already render below — not the legacy hardcoded DIV_YIELD table,
  // which never reflects an actual reported payout.
  const dividendIncome = useMemo(() => {
    return holdings.reduce((sum, h) => {
      const d = dividendData[h.symbol.toUpperCase()];
      if (!d) return sum;
      return sum + d.ttmPerShare * h.shares;
    }, 0);
  }, [holdings, dividendData]);
  const { research, isLoading: researchLoading } = engine.research;
  const { averages: marketBenchmark, isLoading: benchmarkLoading } =
    engine.benchmark;
  const {
    items: updateItems,
    recentCounts: updateCounts,
    isLoading: updatesLoading,
  } = engine.updates;
  const { growth } = engine.growth;
  const topMovers = useMemo(() => {
    const sorted = [...holdings].sort(
      (a, b) => Math.abs(b.gainPct) - Math.abs(a.gainPct),
    );
    return sorted.slice(0, 3);
  }, [holdings]);

  const diversificationScore = useMemo(() => {
    if (holdings.length === 0) return 0;
    const sectorCount = new Set(holdings.map((h) => h.sector || "Other")).size;
    const maxWeight = Math.max(...holdings.map((h) => h.weight), 0);
    let score = Math.min(10, sectorCount * 2);
    if (maxWeight > 50) score -= 2;
    else if (maxWeight > 30) score -= 1;
    return Math.max(1, Math.min(10, score));
  }, [holdings]);

  const handleDelete = async (id: string) => {
    const result = await removeFromPortfolio(id);
    if (result.error)
      toast({
        title: "Error",
        description: "Failed to remove",
        variant: "destructive",
      });
    else toast({ title: "Removed", description: "Investment removed" });
  };

  const handleRefresh = async () => {
    if (isRefreshing) return;
    setIsRefreshing(true);
    try {
      await Promise.allSettled([
        refetch(),
        refreshPageData(),
        queryClient.invalidateQueries({
          queryKey: ["continua"],
          refetchType: "active",
        }),
      ]);
    } finally {
      setIsRefreshing(false);
    }
  };

  const toggleSort = (key: SortKey) => {
    if (sortBy === key) {
      setSortAsc(!sortAsc);
      return;
    }
    setSortBy(key);
    setSortAsc(key === "name"); // A–Z starts ascending; Value/P&L start highest-first
  };

  return (
    <div
      ref={stickyRoot}
      className="portfolio-desk page-canvas min-h-screen bg-background pb-24"
    >
      {/* Header — crisp Moomoo Mobile Portfolio bar */}
      <header
        data-sticky-header
        className="sticky top-0 z-40 bg-background border-b border-border/60"
      >
        <div className="flex items-center justify-between px-4 py-3">
          <h1 className="text-base font-bold tracking-tight">Portfolio</h1>
          <div className="flex items-center gap-1">
            <EngineLaunchButton />
            <Button
              variant="ghost"
              size="icon"
              aria-label="Refresh portfolio"
              className={`rounded-full h-9 w-9 ${isRefreshing ? "animate-spin" : ""}`}
              onClick={handleRefresh}
              data-small-target
            >
              <RefreshCw className="h-4 w-4 text-muted-foreground" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="h-9 w-9 rounded-full"
              onClick={() => setShowBalance(!showBalance)}
              aria-label={
                showBalance ? "Hide portfolio values" : "Show portfolio values"
              }
              data-small-target
            >
              {showBalance ? (
                <Eye className="h-4 w-4 text-muted-foreground" />
              ) : (
                <EyeOff className="h-4 w-4 text-muted-foreground" />
              )}
            </Button>
          </div>
        </div>
      </header>
      <nav
        data-sticky-nav
        aria-label="Portfolio tools"
        className="sticky top-[var(--sticky-header-height)] z-30 bg-background border-b border-border/70"
      >
        <div
          role="tablist"
          className="flex items-center overflow-x-auto scrollbar-hide px-4 gap-5"
        >
          {PORTFOLIO_TABS.map((tab) => (
            <button
              key={tab.id}
              role="tab"
              aria-selected={activeTab === tab.id}
              className={`shrink-0 whitespace-nowrap py-2.5 text-xs font-bold border-b-2 transition-colors ${
                activeTab === tab.id
                  ? "border-primary text-foreground"
                  : "border-transparent text-muted-foreground hover:text-foreground"
              }`}
              onClick={() => {
                setActiveTab(tab.id);
                requestAnimationFrame(() =>
                  document
                    .getElementById("portfolio-workspace")
                    ?.scrollIntoView({ block: "start", behavior: "auto" }),
                );
              }}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </nav>
      {loading && portfolio.length === 0 ? (
        <SkeletonRegion label="Loading your portfolio" className="desk-content px-4 pt-4 space-y-4">
          <div className="space-y-2">
            <Skeleton className="h-3 w-20" />
            <Skeleton className="h-10 w-56 rounded-lg" />
            <Skeleton className="h-4 w-44" />
          </div>
          <div className="grid grid-cols-3 gap-3 border-y border-border/60 py-3">
            {[0, 1, 2].map((i) => (
              <div key={i} className="space-y-1.5">
                <Skeleton className="h-2.5 w-16" />
                <Skeleton className="h-4 w-20" />
                <Skeleton className="h-2.5 w-14" />
              </div>
            ))}
          </div>
          <div className="flex gap-2">
            <Skeleton className="h-7 w-16 rounded-full" />
            <Skeleton className="h-7 w-24 rounded-full" />
          </div>
          <Skeleton className="h-48 w-full rounded-xl" />
          <div className="space-y-3 pt-2">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="flex items-center justify-between gap-3 py-1">
                <div className="space-y-1.5 flex-1">
                  <Skeleton className="h-3.5 w-20" />
                  <Skeleton className="h-3 w-36" />
                </div>
                <div className="space-y-1.5 text-right">
                  <Skeleton className="h-4 w-20 ml-auto" />
                  <Skeleton className="h-3 w-14 ml-auto" />
                </div>
              </div>
            ))}
          </div>
        </SkeletonRegion>
      ) : (
      <div className="desk-content px-4 pt-4 space-y-4">
        {/* ── HERO — canvas, no card ── */}
        <div>
          <p className="section-eyebrow">Total Value</p>
          <h2 className="mt-1 text-[2.5rem] leading-none font-semibold tabular tracking-tight">
            {showBalance
              ? <RollingNumber value={`KES ${stats.totalValue.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`} />
              : "••••••"}
          </h2>
          <div className="mt-2 flex items-center gap-2 text-sm tabular">
            <span
              className={`inline-flex items-center gap-0.5 font-semibold ${stats.totalGain >= 0 ? "text-bull" : "text-bear"}`}
            >
              {stats.totalGain >= 0 ? (
                <ArrowUpRight className="h-3.5 w-3.5" />
              ) : (
                <ArrowDownRight className="h-3.5 w-3.5" />
              )}
              {showBalance && (
                <>
                  {stats.totalGain >= 0 ? "+" : "−"}KES{" "}
                  <RollingNumber value={Math.abs(stats.totalGain).toFixed(2)} />{" "}
                </>
              )}
              <span className="opacity-80 ml-1">
                ({stats.gainPct >= 0 ? "+" : ""}
                <RollingNumber value={stats.gainPct.toFixed(2)} />%)
              </span>
            </span>
            <span className="text-muted-foreground text-xs">Unrealized</span>
          </div>
          <div className="mt-4 grid grid-cols-3 gap-3 hairline-t pt-4">
            <div>
              <p className="text-[0.625rem] text-muted-foreground uppercase tracking-wider">
                Today&apos;s P&amp;L
              </p>
              <p
                className={`mt-0.5 text-sm font-semibold tabular ${stats.todayGain >= 0 ? "text-bull" : "text-bear"}`}
              >
                {showBalance
                  ? <RollingNumber value={`${stats.todayGain >= 0 ? "+" : "−"}${Math.abs(stats.todayGain).toLocaleString("en-US", {minimumFractionDigits: 2, maximumFractionDigits: 2})}`} />
                  : "••"}
              </p>
              <p
                className={`text-[0.625rem] tabular ${stats.todayPct >= 0 ? "text-bull" : "text-bear"}`}
              >
                {stats.todayPct >= 0 ? "+" : ""}
                <RollingNumber value={stats.todayPct.toFixed(2)} />%
              </p>
            </div>
            <div>
              <p className="text-[0.625rem] text-muted-foreground uppercase tracking-wider">
                Cost Basis
              </p>
              <p className="mt-0.5 text-sm font-semibold tabular">
                {showBalance ? <RollingNumber value={`KES ${stats.totalCost.toLocaleString("en-US", {minimumFractionDigits: 2, maximumFractionDigits: 2})}`} /> : "••"}
              </p>
              <p className="text-[0.625rem] text-muted-foreground tabular">
                <RollingNumber value={profitableCount} />/{holdings.length} in profit
              </p>
            </div>
            <div>
              <p className="text-[0.625rem] text-muted-foreground uppercase tracking-wider">
                Diversification
              </p>
              <p className="mt-0.5 text-sm font-semibold tabular">
                <RollingNumber value={diversificationScore} />/10
              </p>
              <p className="text-[0.625rem] text-muted-foreground">
                <RollingNumber value={sectorAlloc.length} /> sectors
              </p>
            </div>
          </div>
          {pricingCount > 0 && (
            <p className="mt-3 text-[0.625rem] text-muted-foreground text-center">
              Pricing <RollingNumber value={pricingCount} /> more position
              {pricingCount === 1 ? "" : "s"}…
            </p>
          )}
        </div>

        {/* ── PERFORMANCE CHART — Robinhood-clean, no side prices ── */}
        <div>
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-1 bg-muted/50 rounded-full p-0.5">
              <button
                data-small-target
                className={`text-[0.625rem] rounded-full h-6 px-3 font-semibold transition-colors ${chartMode === "value" ? "bg-background text-foreground shadow-sm" : "text-muted-foreground"}`}
                onClick={() => setChartMode("value")}
              >
                Value
              </button>
              <button
                data-small-target
                className={`text-[0.625rem] rounded-full h-6 px-3 font-semibold transition-colors ${chartMode === "performance" ? "bg-background text-foreground shadow-sm" : "text-muted-foreground"}`}
                onClick={() => setChartMode("performance")}
              >
                Performance
              </button>
            </div>
          </div>
          <div className="-mx-4">
            <RobinhoodPerformanceChart
              totalValue={stats.totalValue}
              totalCost={stats.totalCost}
              dayStartValue={stats.totalValue - stats.todayGain}
              mode={chartMode}
              hideValue={!showBalance}
              seed={holdings.map((h) => h.symbol).join(",")}
              holdings={holdings.map((h) => ({
                symbol: h.symbol,
                shares: h.shares,
                avg_cost: h.avg_cost,
              }))}
            />
          </div>
        </div>

        <PortfolioEngineOverview
          data={engine.overview.data}
          loading={engine.overview.isLoading}
          error={engine.overview.error}
          onRetry={()=>void engine.overview.refetch()}
          showValues={showBalance}
        />

        {/* ── PORTFOLIO HEALTH ── */}
        <PortfolioSnowflake
          holdings={holdings}
          totalValue={stats.totalValue}
          totalCost={stats.totalCost}
          gainPct={stats.gainPct}
        />

        <PortfolioRisksRewards
          holdings={holdings.map((h) => ({ symbol: h.symbol, name: h.name }))}
          research={research}
          valuations={valuations}
          benchmark={marketBenchmark}
          dividendData={dividendData}
        />

        <PortfolioInsights
          holdings={portfolio}
          prices={Object.fromEntries(
            portfolio
              .map((h) => [h.symbol, getLivePrice(h.symbol)])
              .filter(([, p]) => p != null) as [string, number][],
          )}
        />

        {/* ── HOLDINGS / RETURNS ── */}
        <Tabs
          id="portfolio-workspace"
          className="portfolio-workspace-anchor"
          value={activeTab}
          onValueChange={(value) => setActiveTab(value as PortfolioTab)}
        >
          <TabsContent value="updates" className="mt-4 space-y-4">
            {holdings.length === 0 ? (
              <div className="py-10 text-center">
                {!engine.error && !portfolio.length && <AnimatedEmptyScene scene="portfolio" />}
                <p className="text-sm font-semibold">{engine.error?'Holdings could not load':portfolio.length?'Awaiting verified prices':'No positions yet'}</p>
                <p className="text-xs text-muted-foreground mt-1 max-w-[260px] mx-auto">
                  Add your first investment to track P/L, earnings, dividends, and corporate filings.
                </p>
              </div>
            ) : (
              <PortfolioUpdates
                items={updateItems}
                recentCounts={updateCounts}
                isLoading={updatesLoading}
              />
            )}
          </TabsContent>

          <TabsContent value="analysis" className="mt-4 space-y-4">
            {holdings.length === 0 ? (
              <div className="py-10 text-center">
                <AnimatedEmptyScene scene="portfolio" />
                <p className="text-sm font-semibold">No positions yet</p>
                <p className="text-xs text-muted-foreground mt-1 max-w-[260px] mx-auto">
                  Add your first holding to unlock benchmarks, sector weights, and risk analytics.
                </p>
              </div>
            ) : !isPremium ? (
              <FullLock
                title="Portfolio Analysis is a Premium feature"
                description="Benchmarks vs. the NSE index, sector diversification, holding correlation, concentration risk, and share dilution tracking across your whole portfolio."
              />
            ) : (
              <>
                {engine.intelligence.isLoading && (
                  <p role="status" className="text-sm text-muted-foreground">
                    Engine is analysing your portfolio…
                  </p>
                )}
                {!isPremiumPlus && <div className="border-b border-border/50 pb-4 space-y-1.5"><h3 className="font-semibold">Your Premium portfolio analysis</h3><p className="text-sm text-muted-foreground">Scorecards, diversification and company comparisons are included below. Premium Plus adds the full Engine portfolio workbench, stress tests and allocation simulations.</p><button onClick={() => navigate('/upgrade')} className="text-primary text-sm font-semibold">Explore Premium Plus →</button></div>}
                {!!engine.intelligence.error && isPremiumPlus && (
                  <p role="alert" className="text-sm text-bear">
                    {engine.intelligence.data ? 'The latest update could not load. Your previous analysis is still available.' : 'Portfolio analysis could not load.'} <button className="underline" onClick={() => void engine.intelligence.refetch()}>Retry analysis</button>
                  </p>
                )}
                {engine.intelligence.data && (
                  <PortfolioEngineWorkspace
                    data={engine.intelligence.data}
                    showValues={showBalance}
                    exchange={engine.exchange}
                    symbols={portfolio.map((h) => h.symbol)}
                  />
                )}
                <PortfolioScorecard
                  holdings={holdings.map((h) => ({
                    symbol: h.symbol,
                    name: h.name,
                    weight: h.weight,
                  }))}
                  research={research}
                  valuations={valuations}
                  benchmark={marketBenchmark}
                  dividendData={dividendData}
                />
                <KeyMetricsBenchmarks
                  holdings={holdings.map((h) => ({
                    symbol: h.symbol,
                    name: h.name,
                    value: h.value,
                    weight: h.weight,
                    price: h.price,
                    avgCost: h.avg_cost,
                    shares: h.shares,
                  }))}
                  research={research}
                  valuations={valuations}
                  growth={growth}
                  dividendData={dividendData}
                  benchmark={marketBenchmark}
                  isLoading={researchLoading || benchmarkLoading}
                />
                <PortfolioDiversification
                  holdings={holdings.map((h) => ({
                    symbol: h.symbol,
                    name: h.name,
                    sector: h.sector,
                    value: h.value,
                  }))}
                  showValues={showBalance}
                />
                <RiskIntelligence exchange={engine.exchange}/>
                <ShareDilution
                  holdings={holdings.map((h) => ({
                    symbol: h.symbol,
                    weight: h.weight,
                  }))}
                />
              </>
            )}
          </TabsContent>

          <TabsContent value="dividends" className="mt-4 space-y-4">
            {holdings.length === 0 ? (
              <div className="py-12 text-center">
                <p className="text-sm font-semibold">No positions yet</p>
                <p className="text-xs text-muted-foreground mt-1">
                  Add an investment to track dividend income.
                </p>
              </div>
            ) : (
              <>
                <DividendHistory
                  holdings={holdings.map((h) => ({
                    symbol: h.symbol,
                    name: h.name,
                    shares: h.shares,
                  }))}
                  dividendData={dividendData}
                  isPremium={isPremium}
                  showValues={showBalance}
                />
                <DividendContributors
                  holdings={holdings.map((h) => ({
                    symbol: h.symbol,
                    name: h.name,
                    shares: h.shares,
                  }))}
                  dividendData={dividendData}
                  isPremium={isPremium}
                  showValues={showBalance}
                />
                <DividendQuality
                  holdings={holdings.map((h) => ({
                    id: h.id,
                    symbol: h.symbol,
                    name: h.name,
                    shares: h.shares,
                    price: h.price,
                    avgCost: h.avg_cost,
                  }))}
                  dividendData={dividendData}
                  isPremium={isPremium}
                  showValues={showBalance}
                />
                <DividendForecast
                  holdings={holdings.map((h) => ({
                    symbol: h.symbol,
                    name: h.name,
                    shares: h.shares,
                  }))}
                  dividendData={dividendData}
                  isPremium={isPremium}
                  showValues={showBalance}
                />
                <DividendCalendar
                  holdings={holdings.map((h) => ({
                    symbol: h.symbol,
                    shares: h.shares,
                  }))}
                  dividendData={dividendData}
                  showValues={showBalance}
                />
              </>
            )}
          </TabsContent>

          <TabsContent value="valuations" className="mt-4">
            {holdings.length === 0 ? (
              <div className="py-12 text-center">
                <p className="text-sm font-semibold">No positions yet</p>
                <p className="text-xs text-muted-foreground mt-1">
                  Add an investment to see fair-value estimates.
                </p>
              </div>
            ) : (
              <PortfolioValuations
                holdings={holdings.map((h) => ({
                  id: h.id,
                  symbol: h.symbol,
                  name: h.name,
                  shares: h.shares,
                  price: h.price,
                  value: h.value,
                }))}
                valuations={valuations}
                isLoading={valuationsLoading}
                isPremium={isPremium}
                showValues={showBalance}
              />
            )}
          </TabsContent>

          <TabsContent value="returns" className="mt-4 space-y-4">
            {holdings.length === 0 ? (
              <div className="py-12 text-center">
                <p className="text-sm font-semibold">No positions yet</p>
                <p className="text-xs text-muted-foreground mt-1">
                  Add an investment to see your returns breakdown.
                </p>
              </div>
            ) : (
              <>
                <ReturnsBreakdown
                  unrealized={stats.totalGain}
                  dividends={dividendIncome}
                  realized={null}
                  currency={null}
                  showValues={showBalance}
                />
                <ReturnsContributors
                  holdings={holdings.map((h) => ({
                    symbol: h.symbol,
                    name: h.name,
                    amount: h.gain,
                    gainPct: h.gainPct,
                  }))}
                  showValues={showBalance}
                />
                <PortfolioPnlDesk
                  holdings={holdings}
                  showValues={showBalance}
                />
              </>
            )}
          </TabsContent>

          <TabsContent value="holdings" className="mt-4 space-y-8">
            {/* ── ALLOCATION ── */}
            {activeAlloc.length > 0 && (
              <div>
                <div className="flex items-center justify-between">
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <button
                        data-small-target
                        className="flex items-center gap-1 section-eyebrow"
                      >
                        {allocationMode === "asset"
                          ? "Asset allocation"
                          : "Sector allocation"}
                        <ChevronDown className="h-3 w-3" />
                      </button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="start">
                      <DropdownMenuItem
                        onClick={() => {
                          setAllocationMode("asset");
                          setSelectedSlice(null);
                        }}
                      >
                        Asset allocation
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        onClick={() => {
                          setAllocationMode("sector");
                          setSelectedSlice(null);
                        }}
                      >
                        Sector allocation
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>

                <div className="h-64 mt-2 relative">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={activeAlloc}
                        dataKey="value"
                        nameKey="name"
                        innerRadius="58%"
                        outerRadius="88%"
                        paddingAngle={2}
                        stroke="none"
                        isAnimationActive={false}
                        onClick={(_, i) =>
                          setSelectedSlice((prev) =>
                            prev === activeAlloc[i].name
                              ? null
                              : activeAlloc[i].name,
                          )
                        }
                      >
                        {activeAlloc.map((s, i) => {
                          const color = ALLOC_COLORS[i % ALLOC_COLORS.length];
                          const isSelected = selectedSlice === s.name;
                          const dimmed = selectedSlice !== null && !isSelected;
                          return (
                            <Cell
                              key={s.name}
                              fill={color}
                              opacity={dimmed ? 0.3 : 1}
                              style={{
                                cursor: "pointer",
                                filter: isSelected
                                  ? `drop-shadow(0 0 8px ${color}) drop-shadow(0 0 3px ${color})`
                                  : undefined,
                                transition:
                                  "opacity 150ms ease, filter 150ms ease",
                              }}
                            />
                          );
                        })}
                      </Pie>
                    </PieChart>
                  </ResponsiveContainer>

                  {/* Center readout — driven purely by `selectedSlice`, so tapping a
                  slice on the chart or a row in the list below shows the exact
                  same thing here. No reliance on Recharts' hover-only Tooltip,
                  which is why list taps used to show nothing. */}
                  <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                    <div className="text-center px-3">
                      {(() => {
                        const sel = selectedSlice
                          ? activeAlloc.find((s) => s.name === selectedSlice)
                          : null;
                        if (sel) {
                          return (
                            <>
                              <p className="text-[0.6875rem] font-medium text-muted-foreground truncate max-w-[104px] mx-auto">
                                {sel.name}
                              </p>
                              <p className="mt-0.5 text-base font-bold tabular">
                                <RollingNumber value={showBalance
                                  ? `KES ${sel.value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                                  : "••••"} />
                              </p>
                              <p className="text-[0.6875rem] text-muted-foreground tabular">
                                <RollingNumber value={sel.pct.toFixed(2)} />%
                              </p>
                            </>
                          );
                        }
                        return (
                          <>
                            <p className="text-[0.6875rem] font-medium text-muted-foreground">
                              Total
                            </p>
                            <p className="mt-0.5 text-base font-bold tabular">
                              <RollingNumber value={showBalance
                                ? `KES ${stats.totalValue.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                                : "••••"} />
                            </p>
                          </>
                        );
                      })()}
                    </div>
                  </div>
                </div>
                <div className="mt-1">
                  {activeAlloc.map((s, i) => {
                    const isSelected = selectedSlice === s.name;
                    return (
                      <button
                        key={s.name}
                        data-small-target
                        onClick={() =>
                          setSelectedSlice((prev) =>
                            prev === s.name ? null : s.name,
                          )
                        }
                        className={`w-full flex items-center gap-2.5 py-2.5 border-b border-border/50 last:border-0 text-left transition-colors ${isSelected ? "bg-muted/40 -mx-1 px-1 rounded-lg" : ""}`}
                      >
                        <span
                          className="w-2.5 h-2.5 rounded-sm shrink-0"
                          style={{
                            background: ALLOC_COLORS[i % ALLOC_COLORS.length],
                            boxShadow: isSelected
                              ? `0 0 6px ${ALLOC_COLORS[i % ALLOC_COLORS.length]}`
                              : undefined,
                          }}
                        />
                        <span
                          className={`text-[0.75rem] flex-1 truncate ${isSelected ? "font-semibold" : ""}`}
                        >
                          {s.name}
                        </span>
                        <span className="text-[0.6875rem] text-muted-foreground tabular">
                          <RollingNumber value={showBalance
                            ? `KES ${s.value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                            : "••••"} />
                        </span>
                        <span className="text-[0.75rem] font-semibold tabular w-14 text-right">
                          <RollingNumber value={s.pct.toFixed(2)} />%
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* ── HOLDINGS ── */}
            <div>
              <div className="flex items-center justify-between gap-2 mb-2.5">
                <p className="section-eyebrow">
                  Positions · <RollingNumber value={filteredHoldings.length} />
                </p>
                <div className="flex gap-1">
                  {(
                    [
                      ["value", "Value"],
                      ["gain", "P/L"],
                      ["day", "Day %"],
                      ["name", "A–Z"],
                    ] as [SortKey, string][]
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      data-small-target
                      className={`text-[0.625rem] font-semibold px-2 h-6 rounded-full transition-colors ${sortBy === key ? "brand-active" : "text-muted-foreground"}`}
                      onClick={() => toggleSort(key)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {holdings.length > 0 && (
                <div className="flex items-center gap-1.5 pb-2.5 border-b border-border/50 mb-2">
                  {(
                    [
                      { id: "all", label: `All (${holdings.length})` },
                      { id: "gainers", label: `Gainers (${profitableCount})` },
                      {
                        id: "losers",
                        label: `Losers (${holdings.length - profitableCount})`,
                      },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      data-small-target
                      onClick={() => setHoldingFilter(f.id)}
                      className={`h-6 rounded-full px-2.5 text-[0.65rem] font-semibold transition-colors ${
                        holdingFilter === f.id
                          ? "bg-primary text-primary-foreground"
                          : "bg-muted/50 text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              )}

              {holdings.length === 0 ? (
                <div className="py-12 text-center">
                  <p className="text-sm font-semibold">No positions yet</p>
                  <p className="text-xs text-muted-foreground mt-1 mb-4">
                    {engine.error?'Please retry the holdings request.':portfolio.length?'Your positions remain recorded. Values appear when their price requests complete.':'Add your first investment to start tracking.'}
                  </p>
                  {engine.error?<button type="button" className="underline text-primary" onClick={()=>void refetch()}>Retry holdings</button>:!portfolio.length?<AddInvestmentDialog />:null}
                </div>
              ) : filteredHoldings.length === 0 ? (
                <div className="py-10 text-center">
                  <p className="text-xs text-muted-foreground">
                    No {holdingFilter} in your current positions.
                  </p>
                  <button
                    type="button"
                    onClick={() => setHoldingFilter("all")}
                    className="mt-2 text-xs font-semibold text-primary underline"
                  >
                    Show all positions
                  </button>
                </div>
              ) : (
                <>
                  <HoldingsList
                    holdings={filteredHoldings}
                    showValues={showBalance}
                    onRemove={handleDelete}
                  />

                  {/* ── SHARING & PRIVACY ── same settings Settings → Privacy & safety
                  writes to, kept right here too since this is where holdings live. */}
                  <div className="mt-5 pt-4 border-t border-border/50">
                    <button
                      data-small-target
                      onClick={() => setPrivacyPanelOpen((o) => !o)}
                      className="w-full flex items-center justify-between text-left"
                    >
                      <div>
                        <p className="text-[0.75rem] font-semibold">
                          Sharing & privacy
                        </p>
                        <p className="text-[0.65625rem] text-muted-foreground mt-0.5">
                          {profile?.portfolio_public
                            ? "Your portfolio is visible to others"
                            : "Your portfolio is private"}
                        </p>
                      </div>
                      <ChevronDown
                        className={`h-4 w-4 text-muted-foreground transition-transform ${privacyPanelOpen ? "rotate-180" : ""}`}
                      />
                    </button>

                    {privacyPanelOpen && (
                      <div className="mt-4 animate-fade-in">
                        <PortfolioVisibilityToggles
                          compact
                          value={{
                            portfolioPublic: !!profile?.portfolio_public,
                            hideAmounts: !!profile?.portfolio_hide_amounts,
                            hideGains: !!profile?.portfolio_hide_gains,
                            topHoldingsOnly:
                              !!profile?.portfolio_top_holdings_only,
                            followersOnly: !!profile?.portfolio_followers_only,
                          }}
                          onChange={(next) => {
                            updateProfile({
                              portfolio_public: next.portfolioPublic,
                              portfolio_hide_amounts: next.hideAmounts,
                              portfolio_hide_gains: next.hideGains,
                              portfolio_top_holdings_only: next.topHoldingsOnly,
                              portfolio_followers_only: next.followersOnly,
                            });
                          }}
                        />
                      </div>
                    )}

                    <Button
                      className="w-full rounded-full h-11 font-bold btn-primary mt-4"
                      onClick={() => setShareDialogOpen(true)}
                    >
                      <Share className="h-4 w-4 mr-2" />
                      Share Portfolio
                    </Button>
                  </div>
                </>
              )}
            </div>

            <SharePortfolioDialog
              open={shareDialogOpen}
              onOpenChange={setShareDialogOpen}
              holdings={holdings.map((h) => ({
                symbol: h.symbol,
                name: h.name || h.symbol,
                shares: h.shares,
                currentPrice: h.price,
                avgCost: h.avg_cost,
                dayChangePct: h.dayChangePct,
                gainPct: h.gainPct,
              }))}
              totalValue={stats.totalValue}
              totalGain={stats.totalGain}
              gainPercent={stats.gainPct}
              todayGain={stats.todayGain}
              todayPercent={stats.todayPct}
              defaults={{
                hideAmounts: !!profile?.portfolio_hide_amounts,
                hideGains: !!profile?.portfolio_hide_gains,
                topHoldingsOnly: !!profile?.portfolio_top_holdings_only,
              }}
            />

            {/* ── INSIGHTS ── */}
            {holdings.length > 0 && (
              <div className="grid grid-cols-2 gap-6">
                <div>
                  <p className="section-eyebrow">Portfolio movers</p>
                  <div className="mt-2">
                    {topMovers.map((m) => (
                      <div
                        key={m.id}
                        className="flex items-center justify-between py-2 border-b border-border/50 last:border-0"
                      >
                        <span className="text-[0.75rem] font-semibold">
                          {m.symbol}
                        </span>
                        <span
                          className={`text-[0.75rem] font-semibold tabular ${m.gain >= 0 ? "text-bull" : "text-bear"}`}
                        >
                          {m.gain >= 0 ? "+" : ""}
                          <RollingNumber value={m.gainPct.toFixed(2)} />%
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                <div>
                  <p className="section-eyebrow">Diversification</p>
                  <div className="mt-2 flex items-baseline gap-1">
                    <span className="text-[1.75rem] leading-none font-semibold tabular">
                      <RollingNumber value={diversificationScore} />
                    </span>
                    <span className="text-[0.6875rem] text-muted-foreground">
                      /10
                    </span>
                  </div>
                  <div className="mt-2 h-1 rounded-full bg-muted overflow-hidden">
                    <div
                      className="h-full bg-primary"
                      style={{ width: `${diversificationScore * 10}%` }}
                    />
                  </div>
                  <p className="text-[0.6875rem] text-muted-foreground mt-2">
                    {diversificationScore >= 7
                      ? "Well balanced across sectors"
                      : diversificationScore >= 4
                        ? "Moderately diversified"
                        : "Concentrated — consider spreading risk"}
                  </p>
                </div>
              </div>
            )}
          </TabsContent>
          <TabsContent value="paper" className="mt-4">
            <PaperTradingDesk />
          </TabsContent>
        </Tabs>
      </div>
      )}
    </div>
  );
}
