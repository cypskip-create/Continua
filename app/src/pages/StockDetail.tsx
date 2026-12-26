import {SingleObservation} from '@/components/shared/SingleObservation';
import {PriceHistoryStatus} from '@/components/stock/PriceHistoryStatus';
import { useStickyHeights } from "@/hooks/useStickyHeights";
import { RollingNumber } from "@/components/shared/RollingNumber";
import { useStockDirectory } from "@/hooks/useStockDirectory";
import { useParams, useNavigate, useSearchParams, Link } from "react-router-dom";
import { mediaStoryUrl } from "@/lib/mediaRoute";
import { navigateBack } from "@/lib/navigation";
import { useTouchClick } from "@/hooks/useTouchClick";
import { Button } from "@/components/ui/button";
import { ArrowLeft, Heart, TrendingUp, TrendingDown, AlarmClock, GitCompare, Plus, Pencil, Maximize2, Minimize2, CandlestickChart, LineChart as LineChartIcon, AreaChart as AreaChartIcon, ChevronRight, ChevronDown, SlidersHorizontal, Crosshair, LayoutGrid, Expand, Shrink, Trash2, Zap, Search, Share2, Newspaper } from "lucide-react";
import { openGlobalCommandPalette } from "@/components/shared/GlobalCommandPalette";
import { StockPriceChart, type ChartType } from "@/components/stock/StockPriceChart";
import { type DrawToolId } from "@/lib/drawingTools";
import { anyIndicatorsOn, loadIndicatorSettings, saveIndicatorSettings, type IndicatorSettings } from "@/lib/technicalIndicators";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useWatchlist } from "@/hooks/useWatchlist";
import { useToast } from "@/hooks/use-toast";
import { useState, useCallback, useRef, useEffect, Suspense } from "react";
import { lazyWithRetry as lazy } from "@/lib/lazyWithRetry";
import { usePortfolio } from "@/hooks/usePortfolio";

import { ContinuaScoreCard } from "@/components/stock/ContinuaScore";
import { STOCK_META } from "@/lib/stockPrices";
import { Skeleton } from "@/components/ui/skeleton";
import { FundamentalsGate } from "@/components/stock/FundamentalsGate";
import { useSecurityNews } from "@/hooks/useSecurityNews";
import { useIndices } from "@/hooks/useIndices";

const MoomooTechnicalsStudio = lazy(() => import("@/components/engine/MoomooTechnicalsStudio").then((m) => ({ default: m.MoomooTechnicalsStudio })));
const MoomooChipCapitalDesk = lazy(() => import("@/components/engine/MoomooChipCapitalDesk").then((m) => ({ default: m.MoomooChipCapitalDesk })));
const StockNotesCard = lazy(() => import("@/components/engine/MoomooMarketMonitorDesk").then((m) => ({ default: m.StockNotesCard })));
const ChartIndicatorsSheet = lazy(() => import("@/components/stock/ChartIndicatorsSheet").then((m) => ({ default: m.ChartIndicatorsSheet })));
const DrawingToolsSheet = lazy(() => import("@/components/stock/DrawingToolsSheet").then((m) => ({ default: m.DrawingToolsSheet })));
const AddToWatchlistDialog = lazy(() => import("@/components/markets/AddToWatchlistDialog").then((m) => ({ default: m.AddToWatchlistDialog })));
const PriceAlertsManager = lazy(() => import("@/components/alerts/PriceAlertsManager").then((m) => ({ default: m.PriceAlertsManager })));
const StockAlertDialog = lazy(() => import("@/components/alerts/StockAlertDialog").then((m) => ({ default: m.StockAlertDialog })));
const AddInvestmentDialog = lazy(() => import("@/components/portfolio/AddInvestmentDialog").then((m) => ({ default: m.AddInvestmentDialog })));
const NewsEventsTab = lazy(() => import("@/components/stock/tabs/NewsEventsTab").then((m) => ({ default: m.NewsEventsTab })));
const CommunityTab = lazy(() => import("@/components/stock/tabs/CommunityTab").then((m) => ({ default: m.CommunityTab })));
const StockFundamentals = lazy(() => import("@/components/stock/StockFundamentals").then((m) => ({ default: m.StockFundamentals })));
import { useLiveQuote } from "@/hooks/useLiveQuotes";
import { useCompanyProfile } from "@/hooks/useCompanyProfile";
import { useResearch } from "@/hooks/useResearch";
import { useStockFinancials } from "@/hooks/useStockFinancials";
import { useHistoricalCandles } from "@/hooks/useHistoricalCandles";
import { useExchange } from "@/hooks/useExchange";
import type { ContinuaScores } from "@/components/stock/ContinuaScore";
import {CHART_TIMEFRAMES, loadChartPreferences, saveChartPreferences, type ChartTimeframe} from '@/lib/chartPreferences';
import {chartCoverage} from '@/lib/priceHistory';
import {useMarketStatistics} from '@/hooks/useMarketStatistics';
import {useStockSnapshot} from '@/hooks/useStockSnapshot';

type StockPrimaryTab = "chart" | "fundamentals" | "news" | "comments";

const PRIMARY_TABS: { id: StockPrimaryTab; label: string }[] = [
  { id: "chart", label: "Chart" },
  { id: "fundamentals", label: "Fundamentals" },
  { id: "news", label: "News" },
  { id: "comments", label: "Comments" },
];

const TIMEFRAME_LABELS: Record<string, string> = {
  "1D": "Today", "1W": "Past week", "1M": "Past month", "3M": "Past 3 months",
  "YTD": "Year to date", "1Y": "Past year", "ALL": "All time",
};

import {usePublisherResearch} from '@/hooks/usePublisherResearch';

const Eyebrow = ({ children }: { children: React.ReactNode }) => (
  <p className="section-eyebrow mb-2">{children}</p>
);

export default function StockDetail() {
  const stickyRoot = useStickyHeights();
  const { exchangeMeta } = useExchange();
  const navigate = useNavigate();
  const goBack = useCallback(() => navigateBack(navigate, "/markets"), [navigate]);
  const backTap = useTouchClick<HTMLButtonElement>();
  const { symbol } = useParams();
  const [selectedTimeframe, setTimeframeState] = useState<ChartTimeframe>(() => loadChartPreferences().timeframe);
  const [chartType, setChartTypeState] = useState<ChartType>(() => loadChartPreferences().chartType);
  const setSelectedTimeframe = useCallback((value: string) => {
    if (!CHART_TIMEFRAMES.includes(value as ChartTimeframe)) return;
    setTimeframeState(value as ChartTimeframe); saveChartPreferences({timeframe: value as ChartTimeframe});
  }, []);
  const setChartType = useCallback((value: ChartType) => {setChartTypeState(value); saveChartPreferences({chartType: value});}, []);
  const [fullscreen, setFullscreen] = useState(false);
  // Fullscreen chart toolbar (Moomoo/TradingView-style) — period picker plus
  // crosshair-pin, draw, gridline, and immersive toggles. Kept separate from
  // the embedded card chart's state, which doesn't expose any of this. The
  // actual drawing engine (all the Lines/Channels & Pitchforks/Shapes/
  // Measures/Items tools, anchored to real price/time so they survive axis
  // zoom) lives inside StockPriceChart itself; this page just tracks which
  // tool is selected, whether anything's been drawn (to show/hide the clear
  // button), and bumps `fsClearDrawSignal` to ask the chart to clear.
  const [fsPeriodMenuOpen, setFsPeriodMenuOpen] = useState(false);
  const [fsCrosshairPinned, setFsCrosshairPinned] = useState(false);
  const [drawToolsSheetOpen, setDrawToolsSheetOpen] = useState(false);
  const [fsActiveDrawTool, setFsActiveDrawTool] = useState<DrawToolId | null>(null);
  const [fsHasDrawings, setFsHasDrawings] = useState(false);
  const [fsDrawingsHidden, setFsDrawingsHidden] = useState(false);
  const [fsClearDrawSignal, setFsClearDrawSignal] = useState(0);
  const [fsShowGrid, setFsShowGrid] = useState(false);
  const [fsImmersive, setFsImmersive] = useState(false);
  const [showAlertsDialog, setShowAlertsDialog] = useState(false);
  const [stockAlertOpen, setStockAlertOpen] = useState(false);
  const upperSymbol = (symbol || "").toUpperCase();
  const hoverKey = `${upperSymbol}:${selectedTimeframe}:${chartType}`;
  const [hoverState, setHoverState] = useState<{
    key: string;
    price: number | null;
    date: string | null;
    changePercent: number | null;
    isUp: boolean | null;
  } | null>(null);
  const activeHover = hoverState?.key === hoverKey ? hoverState : null;
  const hoverPrice = activeHover?.price ?? null;
  const hoverDate = activeHover?.date ?? null;
  const hoverChangePercent = activeHover?.changePercent ?? null;
  const hoverIsUp = activeHover?.isUp ?? null;
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedTab = searchParams.get("tab") as StockPrimaryTab | null;
  const [activeTab, setActiveTabState] = useState<StockPrimaryTab>(() =>
    requestedTab && ["chart", "fundamentals", "news", "comments"].includes(requestedTab)
      ? requestedTab
      : "chart",
  );
  const [statsExpanded, setStatsExpanded] = useState(false);
  const { isInWatchlist } = useWatchlist();
  const { portfolio } = usePortfolio();
  const { toast } = useToast();
  const { indices } = useIndices();

  const myHolding = portfolio.find(p => p.symbol.toUpperCase() === (symbol || "").toUpperCase());

  const { metadata } = useStockDirectory();

  // Single-call Moomoo-style Stock Detail snapshot: synchronously hydrates
  // quote, full price history, profile, research, statistics, financials
  // (income, balance sheet, cash flow), dividends, actions & valuation.
  useStockSnapshot(upperSymbol || undefined);
  const { quote: liveQuote } = useLiveQuote(upperSymbol || undefined);
  const { profile: liveProfile } = useCompanyProfile(upperSymbol || undefined);
  const stockMeta = metadata[upperSymbol] ?? STOCK_META[upperSymbol] ?? (liveProfile ? {name:liveProfile.company.name,sector:liveProfile.company.sectorName ?? 'Other'} : liveQuote ? {name:upperSymbol,sector:'Other'} : undefined);
  const { research: liveResearch } = useResearch(upperSymbol || undefined);
  const { data: statistics } = useMarketStatistics(upperSymbol);
  const { latest: reportedFinancials,isRefreshing: refreshingFinancials,historyError: financialsError,updatedAt: financialsCheckedAt } = useStockFinancials(upperSymbol || undefined);
  // Warm public Fundamentals before switching tabs. Display/quota gates stay intact.
  usePublisherResearch(upperSymbol || undefined);
  // Indicator choices are a chart preference, not a per-stock one — they're loaded
  // from (and saved to) localStorage so switching stocks, or reloading, keeps
  // whatever was last turned on until the person switches it off themselves.
  const [indicatorSettings, setIndicatorSettingsState] = useState<IndicatorSettings>(loadIndicatorSettings);
  const setIndicatorSettings = useCallback((next: IndicatorSettings) => {
    setIndicatorSettingsState(next);
    saveIndicatorSettings(next);
  }, []);
  const [indicatorsSheetOpen, setIndicatorsSheetOpen] = useState(false);

  const stock = stockMeta ? (() => {
    // price/change/pct come ONLY from the live quote — 0 here is a neutral
    // loading placeholder for internal math (chart scrubbing etc.), never
    // shown directly: every JSX spot that renders these renders a loading
    // skeleton instead while isLive is false. No fabricated fallback.
    const price = liveQuote?.lastPrice ?? 0;
    const change = liveQuote?.change ?? 0;
    const pct = liveQuote?.changePercent ?? 0;
    // Financial statistics share the reviewed Engine inputs. Never reverse-
    // engineer EPS or a 52-week range from static demonstration multiples.
    const eps = statistics?.eps ?? reportedFinancials?.eps;
    const pe = statistics?.pe ?? liveResearch?.ratios.pe;
    const dividend = liveResearch?.ratios.dividendYield != null && price > 0
      ? price * liveResearch.ratios.dividendYield : null;
    return {
      name: stockMeta.name, price, change, changePercent: pct.toFixed(2), isUp: change >= 0,
      marketCap: (liveQuote?.marketCap ?? statistics?.marketCap) != null ? new Intl.NumberFormat('en', {notation: 'compact', maximumFractionDigits: 2}).format((liveQuote?.marketCap ?? statistics?.marketCap)!) : null,
      pe: pe?.toFixed(2) ?? "—", eps: eps?.toFixed(2) ?? "—", dividend: dividend?.toFixed(2) ?? "—",
      high52: statistics?.high52?.toFixed(2) ?? '—', low52: statistics?.low52?.toFixed(2) ?? '—',
      exchange: "NSE", sector: stockMeta.sector,
      volume: liveQuote?.volume ?? statistics?.volume ?? null, beta: "—", avgVolume: "—",
      isLive: !!liveQuote,
    };
  })() : {
    name: symbol || "Unknown Stock", price: 0, change: 0, changePercent: "0.00", isUp: true,
    marketCap: null, pe: "N/A", eps: "N/A", dividend: "N/A", high52: "N/A", low52: "N/A",
    exchange: "NSE", sector: "Unknown", volume: null, beta: "N/A", avgVolume: "N/A", isLive: false
  };

  const [watchlistDialogOpen, setWatchlistDialogOpen] = useState(false);

  const handleWatchlistToggle = async () => {
    if (!symbol) return;
    // Always route through the picker so the person chooses (or confirms)
    // which watchlist the stock goes into -- consistent whether they're
    // adding for the first time or already have it saved somewhere.
    setWatchlistDialogOpen(true);
  };

  // Enhanced hover handler that also captures change % relative to period start
  const handleChartHover = useCallback(
    (price: number | null, date: string | null, changePercent?: number | null, isUp?: boolean | null) => {
      if (price === null && date === null) {
        setHoverState(null);
        return;
      }
      setHoverState({
        key: hoverKey,
        price,
        date,
        changePercent: changePercent ?? null,
        isUp: isUp ?? null,
      });
    },
    [hoverKey],
  );

  // Pencil tool: opens the Drawing Tools sheet; picking a tool there sets
  // `fsActiveDrawTool`, which StockPriceChart reads to start collecting taps
  // for that tool. The actual drawing/anchoring lives in that component; this
  // page only needs to know which tool is active, whether to show the "clear
  // drawings" trash icon, and how to ask the chart to clear everything.
  const fsSelectDrawTool = useCallback((tool: DrawToolId) => setFsActiveDrawTool(tool), []);
  const fsClearDrawings = useCallback(() => setFsClearDrawSignal((n) => n + 1), []);
  const fsToggleHideDrawings = useCallback(() => setFsDrawingsHidden((v) => !v), []);

  // Leaving fullscreen resets its toolbar toggles, so reopening it always
  // starts from the same clean state rather than remembering an immersive header.
  const closeFullscreen = useCallback(() => {
    setFullscreen(false);
    setFsActiveDrawTool(null);
    setFsHasDrawings(false);
    setFsDrawingsHidden(false);
    setFsShowGrid(false);
    setFsCrosshairPinned(false);
    setFsImmersive(false);
    setDrawToolsSheetOpen(false);
  }, []);

  // dividendYield from the Data Layer's ratios engine is a raw fraction
  // (e.g. 0.0493), not a percentage — see backend/src/services/research/ratiosEngine.ts.
  const divYield = liveResearch?.ratios.dividendYield != null
    ? (liveResearch.ratios.dividendYield * 100).toFixed(2)
    : null;

  // Gain/loss for the whole selected timeframe — first vs. last point of that period's
  // series. This is the same series the chart itself renders, so the header numbers and
  // the chart's red/green always agree, and both update when the timeframe pill changes.
  // Real daily observations, including a point-only current-day close.
  // We deliberately do not draw a generated
  // price path when the provider has no history; synthetic lines can be mistaken
  // for market data and produce false returns or technical signals.
  const { points: liveCandlePoints,isLoading:historyLoading,isError:historyError,refetch:historyRefetch } = useHistoricalCandles(upperSymbol || undefined, selectedTimeframe);
  const periodData = liveCandlePoints;
  const priceCoverage = chartCoverage(periodData, selectedTimeframe, chartType);
  const hasHistoricalData = priceCoverage.available;
  const hasPeriodReturn=hasHistoricalData&&periodData.length>=2;
  const periodFirstPrice = periodData[0]?.price || stock.price;
  const periodLastPrice = periodData[periodData.length - 1]?.price || stock.price;
  // "1D" uses the verified session open and latest quote rather than inventing
  // intraday ticks. It must never be the source
  // of the day's % change, or this header disagrees with the real day change
  // shown everywhere else (sticky header, portfolio rows, etc). Use the live
  // quote's actual change for 1D; every other timeframe still derives its
  // change from that timeframe's own (real) first/last price.
  const periodChangePercent = selectedTimeframe === "1D"
    ? Number(stock.changePercent)
    : (hasPeriodReturn && periodFirstPrice ? ((periodLastPrice - periodFirstPrice) / periodFirstPrice) * 100 : null);
  const periodIsUp = selectedTimeframe === "1D" ? stock.isUp : periodLastPrice >= periodFirstPrice;

  const exportHistoricalCsv = useCallback(() => {
    if (!hasHistoricalData) {
      toast({ title: "No history to export", description: `Historical OHLCV data is not available for ${upperSymbol} in ${TIMEFRAME_LABELS[selectedTimeframe]}.` });
      return;
    }
    const escape = (value: string | number | undefined) => `"${String(value ?? '').replace(/"/g, '""')}"`;
    const rows = [
      ["timestamp", "open", "high", "low", "close", "volume"],
      ...periodData.map((point) => [new Date(point.timestamp).toISOString(), point.open, point.high, point.low, point.close, point.volume]),
    ];
    const csv = rows.map((row) => row.map(escape).join(",")).join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${upperSymbol}-${selectedTimeframe.toLowerCase()}-history.csv`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
    toast({ title: "CSV downloaded", description: `${periodData.length} verified market-history rows exported.` });
  }, [hasHistoricalData, periodData, selectedTimeframe, toast, upperSymbol]);

  // While scrubbing the chart, show change vs. the start of the selected period instead;
  // otherwise show the full period's change. Percent is scaled onto the real quoted price
  // (mock series lives on its own price scale) so the KES amount shown stays consistent
  // with the price displayed elsewhere on the page.
  const isScrubbing = hoverPrice !== null && hoverChangePercent !== null;
  const activeChangePercent = isScrubbing ? hoverChangePercent! : periodChangePercent;
  const activeIsUp = isScrubbing && hoverIsUp !== null ? hoverIsUp : periodIsUp;
  const priceChange = isScrubbing ? hoverPrice! - periodFirstPrice : selectedTimeframe === '1D' ? stock.change : hasPeriodReturn ? periodLastPrice - periodFirstPrice : null;
  const priceChangePercent = activeChangePercent?.toFixed(2) ?? '—';
  const displayIsUp = activeIsUp;
  // The big hero number is always the CURRENT market price — switching the timeframe
  // pill (1D/1W/1M/...) only changes the period's KES/% move shown underneath it, never
  // the price itself. The only time the number under the finger should actually move is
  // while the person is dragging a finger/cursor along the chart (scrubbing), where it
  // reflects the price at that specific point in history. Release the drag (or just tap
  // a different timeframe pill) and it snaps straight back to the live quote.
  const displayPrice = isScrubbing ? hoverPrice! : stock.price;

  // stock.changePercent is stored as a pre-formatted string (see the `stock` object
  // above, built with `.toFixed(2)`), not a number — so it needs to be coerced to a
  // number before it can be compared with `>= 0`. This is used for the collapsed
  // sticky-header price row, which always shows the day's change regardless of the
  // active timeframe pill.
  const dayChangeNum = Number(stock.changePercent);
  const dayChangeIsUp = dayChangeNum >= 0;

  // Prefer the Data Layer's own AfriScore calculation
  // (backend/src/services/research/afriScoreService.ts) when this symbol is
  // covered. A missing Engine response does not become a heuristic score.
  const scores: ContinuaScores | null = liveResearch?.score?.inputs?.methodologyVersion === 'continua-c-score-v2'
    ? {
        value: liveResearch.score.afriValue,
        growth: liveResearch.score.afriGrowth,
        health: liveResearch.score.afriHealth,
        dividend: liveResearch.score.afriIncome,
        risk: liveResearch.score.afriRisk,
        position: liveResearch.score.afriMomentum,
        overall: liveResearch.score.afriScore,
        quality: liveResearch.score.afriQuality,
        evidence: liveResearch.score.inputs,
      }
    : null;
  // "Recent News" preview + NewsEventsTab both use real scraped news for
  // this symbol now — see useSecurityNews.ts. Opens externally since only
  // an excerpt is stored, not the full article body (see NewsItem type).
  const { news: stockNews } = useSecurityNews(upperSymbol || undefined);

  const technicalsRef = useRef<HTMLDivElement>(null);
  const setActiveTab = useCallback(
    (next: StockPrimaryTab) => {
      setActiveTabState(next);
      setSearchParams(
        (prev) => {
          const updated = new URLSearchParams(prev);
          if (next === "chart") updated.delete("tab");
          else updated.set("tab", next);
          return updated;
        },
        { replace: true },
      );
      window.scrollTo({ top: 0, behavior: "instant" });
    },
    [setSearchParams],
  );

  // Keep activeTab synced when navigating via ?tab= or switching symbols
  useEffect(() => {
    if (requestedTab && ["chart", "fundamentals", "news", "comments"].includes(requestedTab)) {
      setActiveTabState(requestedTab);
    } else if (!requestedTab) {
      setActiveTabState("chart");
    }
  }, [requestedTab, upperSymbol]);

  // Whether the hero price (inside the Chart tab) is still on screen.
  // On non-Chart tabs, always show the compact live price + change in the top bar (Moomoo style).
  const [priceVisible, setPriceVisible] = useState(true);
  const heroPriceRef = useRef<HTMLDivElement>(null);
  const STICKY_HEADER_HEIGHT = 53;

  useEffect(() => {
    if (activeTab !== "chart") {
      setPriceVisible(false);
      return;
    }
    const el = heroPriceRef.current;
    if (!el) return;
    setPriceVisible(true);
    const observer = new IntersectionObserver(
      ([entry]) => setPriceVisible(entry.isIntersecting),
      { root: null, rootMargin: `-${STICKY_HEADER_HEIGHT}px 0px 0px 0px`, threshold: 0 },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [activeTab, upperSymbol]);

  // Bottom dock hides gently on scroll down and returns on scroll up
  const [ctaVisible, setCtaVisible] = useState(true);
  useEffect(() => {
    let lastY = window.scrollY;
    let ticking = false;
    const handleScroll = () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => {
        const currentY = window.scrollY;
        const delta = currentY - lastY;
        if (Math.abs(delta) > 6) {
          setCtaVisible(delta < 0 || currentY < 120);
          lastY = currentY;
        }
        ticking = false;
      });
    };
    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  const showCompactHeaderPrice = activeTab !== "chart" || !priceVisible;
  const compactVol =
    stock.volume != null
      ? Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 2 }).format(stock.volume)
      : "—";
  const compactTurnover =
    stock.volume != null && stock.price > 0
      ? Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 2 }).format(stock.volume * stock.price)
      : "—";
  const leadHeadline = stockNews[0];

  return (
    <div ref={stickyRoot} className="page-canvas min-h-screen bg-background pb-32">
      {/* Slim sticky header — shows ticker + name on Chart hero, switches to ticker + live price on scroll or other tabs */}
      <header data-sticky-header className="sticky top-0 z-40 bg-background/95 backdrop-blur-xl border-b border-border/50">
        <div className="flex items-center justify-between px-3 py-2">
          <div className="flex items-center gap-2 min-w-0">
            <Button
              type="button"
              aria-label="Back to markets"
              {...backTap}
              variant="ghost"
              size="icon"
              onClick={goBack}
              className="tap-scale h-9 w-9 shrink-0 pointer-events-auto touch-manipulation"
            >
              <ArrowLeft className="h-5 w-5" />
            </Button>
            <div className="flex items-center gap-3 min-w-0">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className={`font-bold tracking-tight transition-all duration-150 ${showCompactHeaderPrice ? "text-sm" : "text-base"}`}>
                    {upperSymbol || symbol}
                  </span>
                  <span className="rounded bg-muted px-1 py-0.5 text-[0.5625rem] font-semibold text-muted-foreground">
                    {stock.exchange}
                  </span>
                </div>
                <div className="relative h-[16px] min-w-0">
                  <p className={`absolute inset-0 text-[0.6875rem] text-muted-foreground truncate transition-opacity duration-150 ${showCompactHeaderPrice ? "opacity-0 pointer-events-none" : "opacity-100"}`}>
                    {stock.name}
                  </p>
                  <div className={`absolute inset-0 flex items-center gap-1.5 text-xs font-bold tabular leading-tight whitespace-nowrap transition-opacity duration-150 ${showCompactHeaderPrice ? "opacity-100" : "opacity-0 pointer-events-none"}`}>
                    {stock.isLive ? (
                      <>
                        <span className={`whitespace-nowrap shrink-0 ${dayChangeIsUp ? "text-bull" : "text-bear"}`}>
                          <RollingNumber value={stock.price.toFixed(2)} />
                        </span>
                        <span className={`text-[0.6875rem] font-semibold whitespace-nowrap shrink-0 ${dayChangeIsUp ? "text-bull" : "text-bear"}`}>
                          {dayChangeIsUp ? "+" : ""}{stock.changePercent}%
                        </span>
                      </>
                    ) : (
                      <Skeleton className="h-3.5 w-20" />
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Search another stock"
              onClick={() => openGlobalCommandPalette()}
              className="h-8 w-8 rounded-full text-muted-foreground hover:text-foreground"
            >
              <Search className="h-4 w-4" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={`Share ${symbol}`}
              onClick={async () => {
                const shareUrl = window.location.href;
                const shareText = `${symbol} (${stock.name}) · KES ${stock.price.toFixed(2)} (${dayChangeIsUp ? "+" : ""}${stock.changePercent}%) on Continua`;
                try {
                  if (navigator.share) {
                    await navigator.share({ title: `${symbol} · Continua`, text: shareText, url: shareUrl });
                    return;
                  }
                  await navigator.clipboard.writeText(`${shareText} ${shareUrl}`);
                  toast({ title: `Copied ${symbol} link`, description: "Ready to share." });
                } catch {
                  /* share sheet dismissed */
                }
              }}
              className="h-8 w-8 rounded-full text-muted-foreground hover:text-foreground"
            >
              <Share2 className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </header>

      {/* MOOMOO PRIMARY TABS — Sticky directly below top header */}
      <nav
        data-sticky-nav
        role="tablist"
        aria-label="Stock detail sections"
        className="sticky top-[var(--sticky-header-height)] z-30 bg-background/95 backdrop-blur-xl border-b border-border/60"
      >
        <div className="grid grid-cols-4 px-2">
          {PRIMARY_TABS.map((t) => {
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={active}
                data-small-target
                onClick={() => setActiveTab(t.id)}
                className={`relative py-2.5 text-center text-[0.8125rem] font-semibold transition-colors ${
                  active ? "text-foreground" : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {t.label}
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute bottom-0 left-1/2 h-[2.5px] w-7 -translate-x-1/2 rounded-full bg-primary"
                  />
                )}
              </button>
            );
          })}
        </div>
      </nav>

      {/* ==================== TAB 1: CHART ==================== */}
      {activeTab === "chart" && (
        <div>
          {/* Compact Moomoo Quote Header — Big price left + High/Low/Vol right */}
          <div className="px-4 pt-3 pb-2.5">
            <div ref={heroPriceRef} className="flex items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline gap-1.5 flex-wrap">
                  {stock.isLive ? (
                    <span className={`text-[2rem] font-extrabold tabular tracking-tight leading-none ${priceChange == null ? "text-foreground" : displayIsUp ? "text-bull" : "text-bear"}`}>
                      <RollingNumber value={displayPrice.toFixed(2)} />
                    </span>
                  ) : (
                    <Skeleton className="h-8 w-32" />
                  )}
                  <span className="text-[0.6875rem] font-semibold text-muted-foreground">
                    {exchangeMeta.currency}
                  </span>
                </div>
                <div className={`mt-1 flex items-center gap-1.5 text-xs font-bold tabular ${priceChange == null ? "text-muted-foreground" : displayIsUp ? "text-bull" : "text-bear"}`}>
                  {stock.isLive ? (
                    <>
                      {priceChange != null && (displayIsUp ? <TrendingUp className="h-3.5 w-3.5 shrink-0" /> : <TrendingDown className="h-3.5 w-3.5 shrink-0" />)}
                      <span className="truncate">
                        <RollingNumber
                          value={
                            priceChange == null
                              ? "Period return unavailable"
                              : `${priceChange >= 0 ? "+" : "−"}${Math.abs(priceChange).toFixed(2)}  ${priceChange >= 0 ? "+" : ""}${priceChangePercent}%`
                          }
                        />
                      </span>
                    </>
                  ) : (
                    <Skeleton className="h-3.5 w-28" />
                  )}
                </div>
                <p className="mt-1 text-[0.625rem] text-muted-foreground truncate">
                  {hoverDate || TIMEFRAME_LABELS[selectedTimeframe] || selectedTimeframe}
                  {stock.sector ? ` · ${stock.sector}` : ""}
                </p>
              </div>

              {/* Right column: Moomoo stacked High / Low / Vol */}
              <div className="w-[126px] shrink-0 space-y-1 text-[0.6875rem] tabular-nums">
                {stock.isLive ? (
                  <>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-muted-foreground">High</span>
                      <span className="font-semibold text-bull">
                        {liveQuote?.high != null ? liveQuote.high.toFixed(2) : "—"}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-muted-foreground">Low</span>
                      <span className="font-semibold text-bear">
                        {liveQuote?.low != null ? liveQuote.low.toFixed(2) : "—"}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-muted-foreground">Vol</span>
                      <span className="font-semibold text-foreground">{compactVol}</span>
                    </div>
                  </>
                ) : (
                  <div className="space-y-1.5">
                    <Skeleton className="h-3 w-full" />
                    <Skeleton className="h-3 w-full" />
                    <Skeleton className="h-3 w-full" />
                  </div>
                )}
              </div>
            </div>

            {/* Moomoo 3-column metrics strip + expandable extra metrics */}
            {stock.isLive ? (
              <div className="mt-2.5 border-t border-border/50 pt-2">
                <div className="grid grid-cols-3 gap-x-4 gap-y-1.5 text-[0.6875rem] tabular-nums">
                  {[
                    ["Open", liveQuote?.open != null ? liveQuote.open.toFixed(2) : "—"],
                    ["Prev Close", liveQuote?.previousClose != null ? liveQuote.previousClose.toFixed(2) : "—"],
                    ["Turnover", compactTurnover],
                    ["52W High", stock.high52],
                    ["P/E (TTM)", stock.pe],
                    ["Mkt Cap", stock.marketCap ?? "—"],
                    ...(statsExpanded
                      ? [
                          ["52W Low", stock.low52],
                          ["EPS", stock.eps !== "—" && stock.eps !== "N/A" ? stock.eps : "—"],
                          ["Div Yield", divYield != null ? `${divYield}%` : "—"],
                          ["P/B", liveResearch?.ratios.pb != null ? `${liveResearch.ratios.pb.toFixed(2)}x` : "—"],
                          ["ROE", liveResearch?.ratios.roe != null ? `${(liveResearch.ratios.roe * 100).toFixed(1)}%` : "—"],
                          ["Amplitude", liveQuote?.high != null && liveQuote?.low != null && liveQuote?.previousClose ? `${(((liveQuote.high - liveQuote.low) / liveQuote.previousClose) * 100).toFixed(2)}%` : "—"],
                          ["Bid", liveQuote?.bid != null ? Number(liveQuote.bid).toFixed(2) : "—"],
                          ["Ask", liveQuote?.ask != null ? Number(liveQuote.ask).toFixed(2) : "—"],
                          ["Range Basis", statistics?.rangeBasis === "observed_closing_prices" ? "Close" : "OHLC"],
                        ]
                      : []),
                  ].map(([label, val]) => (
                    <div key={label} className="flex items-center justify-between gap-1 min-w-0">
                      <span className="text-[0.625rem] text-muted-foreground truncate">{label}</span>
                      <span className="font-semibold text-foreground shrink-0">{val}</span>
                    </div>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => setStatsExpanded((v) => !v)}
                  aria-label={statsExpanded ? "Hide quote details" : "Expand quote details"}
                  className="mt-1.5 flex w-full items-center justify-center text-muted-foreground hover:text-foreground py-0.5"
                >
                  <ChevronDown className={`h-3.5 w-3.5 transition-transform ${statsExpanded ? "rotate-180" : ""}`} />
                </button>
              </div>
            ) : (
              <div className="mt-2.5 border-t border-border/50 pt-2 grid grid-cols-3 gap-2.5" aria-busy="true">
                {Array.from({ length: 6 }).map((_, i) => (
                  <Skeleton key={i} className="h-3.5 w-full" />
                ))}
              </div>
            )}

            {/* Moomoo 1-Line Breaking News Bar */}
            {leadHeadline && (
              <div className="mt-1.5 flex items-center gap-2 rounded-lg bg-card border border-border/50 px-2.5 py-1.5 text-xs">
                <span className="inline-flex items-center gap-1 shrink-0 rounded bg-primary/15 px-1.5 py-0.5 text-[0.6rem] font-bold uppercase tracking-wide text-primary">
                  <Newspaper className="h-2.5 w-2.5" />
                  News
                </span>
                <Link
                  to={mediaStoryUrl(leadHeadline.id)}
                  className="min-w-0 flex-1 truncate text-[0.72rem] font-medium text-foreground/90 hover:text-foreground"
                >
                  {leadHeadline.headline}
                </Link>
                <button
                  type="button"
                  onClick={() => setActiveTab("news")}
                  aria-label="Open stock news tab"
                  className="shrink-0 text-muted-foreground hover:text-foreground"
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
          </div>

          {/* Moomoo Inline Timeframe & Chart Controls Bar */}
          <div className="flex items-center justify-between gap-2 px-4 py-1 border-y border-border/50">
            <div className="flex items-center gap-0.5 overflow-x-auto scrollbar-hide">
              {CHART_TIMEFRAMES.map((tf) => (
                <button
                  key={tf}
                  data-small-target
                  onClick={() => setSelectedTimeframe(tf)}
                  className={`px-2 py-1 text-[0.6875rem] font-bold tabular border-b-2 transition-colors ${
                    tf === selectedTimeframe
                      ? "border-primary text-primary"
                      : "border-transparent text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {tf}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-0.5 shrink-0">
              <Button
                variant="ghost" size="icon" aria-label="Chart indicators"
                className={`h-7 w-7 rounded-full ${anyIndicatorsOn(indicatorSettings) ? "text-primary" : "text-muted-foreground"}`}
                onClick={() => setIndicatorsSheetOpen(true)}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
              </Button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon" aria-label="Change chart type" className="h-7 w-7 rounded-full text-muted-foreground">
                    {chartType === "candle" ? <CandlestickChart className="h-3.5 w-3.5" /> : chartType === "line" ? <LineChartIcon className="h-3.5 w-3.5" /> : <AreaChartIcon className="h-3.5 w-3.5" />}
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-40 z-[110]">
                  {([
                    { id: "line", label: "Line", icon: LineChartIcon },
                    { id: "area", label: "Area", icon: AreaChartIcon },
                    { id: "candle", label: "Candlestick", icon: CandlestickChart },
                  ] as const).map(o => (
                    <DropdownMenuItem key={o.id} onClick={() => setChartType(o.id)} className="text-xs gap-2">
                      <o.icon className="h-3.5 w-3.5" />
                      {o.label}
                      {chartType === o.id && <span className="ml-auto text-primary">✓</span>}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
              <Button variant="ghost" size="icon" aria-label="Fullscreen chart" className="h-7 w-7 rounded-full text-muted-foreground" onClick={() => setFullscreen(true)}>
                <Maximize2 className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>

          {/* CHART — embedded, full bleed, calm static placeholder */}
          <div className="relative pt-1">
            <div className="px-1">
              {hasHistoricalData ? (
                priceCoverage.pointOnly ? (
                  <div className="h-[280px]">
                    <SingleObservation date={periodData[0].date} valueLabel={"KES " + periodData[0].price.toFixed(2)} />
                  </div>
                ) : fullscreen ? (
                  <div className="h-[280px]" aria-hidden="true" />
                ) : (
                  <StockPriceChart
                    symbol={symbol}
                    timeframe={selectedTimeframe}
                    chartType={chartType}
                    onHoverPrice={handleChartHover}
                    data={periodData}
                    indicators={indicatorSettings}
                    mainHeight={280}
                  />
                )
              ) : historyLoading ? (
                <div className="h-[280px] flex items-stretch gap-3 px-3 py-4" role="status" aria-label="Loading price chart" aria-busy="true">
                  <div className="flex-1 rounded-lg bg-muted/30 flex items-end p-3">
                    <Skeleton className="h-0.5 w-full rounded-full opacity-40" />
                  </div>
                  <div className="w-10 flex flex-col justify-between py-2">
                    {[0, 1, 2, 3, 4].map((i) => (
                      <Skeleton key={i} className="h-2.5 w-9" />
                    ))}
                  </div>
                </div>
              ) : (
                <div className="h-[280px] flex flex-col items-center justify-center px-8 text-center">
                  <LineChartIcon className="h-7 w-7 text-muted-foreground/35 mb-2" />
                  <PriceHistoryStatus loading={historyLoading} error={historyError} reason={priceCoverage.reason} onRetry={historyRefetch} />
                </div>
              )}
            </div>
          </div>

          {historyError && hasHistoricalData && (
            <p role="status" className="px-4 py-1 text-xs text-muted-foreground">
              Refresh failed; showing cached observations.{" "}
              <button type="button" className="underline" onClick={() => void historyRefetch()}>Retry</button>
            </p>
          )}

          {/* Quick Indicator Strip */}
          <div className="flex items-center gap-1.5 px-4 py-2 overflow-x-auto scrollbar-hide border-y border-border/40" aria-label="Quick chart indicators">
            {(["ma", "ema", "boll", "sar"] as const).map((ov) => (
              <button
                key={ov}
                type="button"
                data-small-target
                onClick={() =>
                  setIndicatorSettings({
                    ...indicatorSettings,
                    overlays: { ...indicatorSettings.overlays, [ov]: !indicatorSettings.overlays[ov] },
                  })
                }
                className={`shrink-0 rounded-md px-2 py-0.5 text-[0.625rem] font-bold uppercase tracking-wide border transition-colors ${
                  indicatorSettings.overlays[ov]
                    ? "border-primary/40 bg-primary/12 text-primary"
                    : "border-transparent text-muted-foreground hover:text-foreground"
                }`}
              >
                {ov}
              </button>
            ))}
            <span className="h-3 w-px bg-border/70 shrink-0" aria-hidden="true" />
            <button
              type="button"
              data-small-target
              onClick={() => setIndicatorSettings({ ...indicatorSettings, volume: !indicatorSettings.volume })}
              className={`shrink-0 rounded-md px-2 py-0.5 text-[0.625rem] font-bold uppercase tracking-wide border transition-colors ${
                indicatorSettings.volume
                  ? "border-bull/40 bg-bull/12 text-bull"
                  : "border-transparent text-muted-foreground hover:text-foreground"
              }`}
            >
              VOL
            </button>
            {(["macd", "rsi", "kdj", "wr", "cci"] as const).map((sub) => (
              <button
                key={sub}
                type="button"
                data-small-target
                onClick={() =>
                  setIndicatorSettings({
                    ...indicatorSettings,
                    subPanel: indicatorSettings.subPanel === sub ? "none" : sub,
                  })
                }
                className={`shrink-0 rounded-md px-2 py-0.5 text-[0.625rem] font-bold uppercase tracking-wide border transition-colors ${
                  indicatorSettings.subPanel === sub
                    ? "border-primary/40 bg-primary/12 text-primary"
                    : "border-transparent text-muted-foreground hover:text-foreground"
                }`}
              >
                {sub}
              </button>
            ))}
            <button
              type="button"
              data-small-target
              onClick={() => technicalsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })}
              className="ml-auto shrink-0 rounded-md px-2 py-0.5 text-[0.625rem] font-semibold text-primary hover:bg-muted"
            >
              Signals ↓
            </button>
          </div>

          {/* Bid / Ask Bar — only when real NSE quote bid/ask is published */}
          {(liveQuote?.bid != null || liveQuote?.ask != null) && (
            <div className="px-4 pt-3">
              <div className="grid grid-cols-2 divide-x divide-border/50 rounded-lg border border-border/50 bg-card text-xs tabular-nums">
                <div className="flex items-center justify-between px-3 py-2">
                  <span className="text-[0.65rem] font-semibold text-bull">Bid</span>
                  <span className="font-bold text-foreground">
                    {liveQuote?.bid != null ? `${exchangeMeta.currency} ${Number(liveQuote.bid).toFixed(2)}` : "—"}
                  </span>
                </div>
                <div className="flex items-center justify-between px-3 py-2">
                  <span className="text-[0.65rem] font-semibold text-bear">Ask</span>
                  <span className="font-bold text-foreground">
                    {liveQuote?.ask != null ? `${exchangeMeta.currency} ${Number(liveQuote.ask).toFixed(2)}` : "—"}
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* Moomoo-Style Chart Tab Scrollable Modules */}
          <div className="px-4 pt-4 pb-6 space-y-6">
            {/* Continua Engine Promo Banner (Moomoo "AI | Unlock deeper insights · Explore" style) */}
            <div className="flex items-center justify-between gap-3 rounded-xl border border-border/60 bg-card px-3.5 py-2.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="inline-flex items-center gap-1 rounded-md bg-primary/15 px-2 py-0.5 text-[0.6875rem] font-bold text-primary shrink-0">
                  <Zap className="h-3 w-3" />
                  Engine
                </span>
                <p className="text-xs text-muted-foreground truncate">
                  Deep F10, DCF models &amp; 26 technicals for {upperSymbol}
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                onClick={() => navigate(`/engine?symbol=${encodeURIComponent(upperSymbol)}&tool=Briefing`)}
                className="h-7 shrink-0 rounded-full bg-primary px-3 text-[0.6875rem] font-bold text-primary-foreground hover:bg-primary/90"
              >
                Explore
              </Button>
            </div>

            {/* Your Position */}
            {myHolding && (
              <section className="rounded-xl border border-border/60 bg-card px-3.5 py-3">
                <div className="flex items-center justify-between mb-2">
                  <Eyebrow>Your Position</Eyebrow>
                  <Suspense fallback={null}>
                    <AddInvestmentDialog
                      lockedSymbol={symbol}
                      lockedName={stock.name}
                      lockedSector={stock.sector}
                      trigger={
                        <Button size="sm" variant="ghost" className="h-7 text-xs text-primary px-2">
                          <Pencil className="h-3 w-3 mr-1" /> Edit
                        </Button>
                      }
                    />
                  </Suspense>
                </div>
                <div className="grid grid-cols-3 gap-4 border-t border-border/50 pt-2.5">
                  <div>
                    <p className="text-[0.625rem] text-muted-foreground">Shares</p>
                    <p className="text-sm font-semibold tabular"><RollingNumber value={myHolding.shares} /></p>
                  </div>
                  <div>
                    <p className="text-[0.625rem] text-muted-foreground">Avg cost</p>
                    <p className="text-sm font-semibold tabular">KES <RollingNumber value={myHolding.avg_cost.toFixed(2)} /></p>
                  </div>
                  <div>
                    <p className="text-[0.625rem] text-muted-foreground">P/L</p>
                    <p className={`text-sm font-semibold tabular ${(stock.price - myHolding.avg_cost) >= 0 ? "text-bull" : "text-bear"}`}>
                      {(stock.price - myHolding.avg_cost) >= 0 ? "+" : ""}
                      <RollingNumber value={(((stock.price - myHolding.avg_cost) / myHolding.avg_cost) * 100).toFixed(2)} />%
                    </p>
                  </div>
                </div>
              </section>
            )}

            {/* Market Position Overview (Moomoo CYQ Cost Distribution) */}
            <section className="border-t border-border/50 pt-4">
              <div className="flex items-center justify-between mb-1">
                <h2 className="text-sm font-bold tracking-tight">Market Position Overview</h2>
                <button
                  type="button"
                  onClick={() => navigate(`/engine?symbol=${encodeURIComponent(upperSymbol)}&tool=Chips`)}
                  className="text-[0.6875rem] font-semibold text-muted-foreground hover:text-foreground inline-flex items-center"
                >
                  Details <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
              <Suspense fallback={<Skeleton className="h-36 w-full rounded-xl" />}>
                <MoomooChipCapitalDesk symbol={upperSymbol} exchange={exchangeMeta.code} currency={exchangeMeta.currency} mode="chips" />
              </Suspense>
            </section>

            {/* Trade Overview & Money Flow (Moomoo Donut + XL/L/M/S + Net Flow) */}
            <section className="border-t border-border/50 pt-4">
              <div className="flex items-center justify-between mb-1">
                <h2 className="text-sm font-bold tracking-tight">Trade Overview &amp; Money Flow</h2>
                <button
                  type="button"
                  onClick={() => navigate(`/engine?symbol=${encodeURIComponent(upperSymbol)}&tool=Flow`)}
                  className="text-[0.6875rem] font-semibold text-muted-foreground hover:text-foreground inline-flex items-center"
                >
                  Details <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
              <Suspense fallback={<Skeleton className="h-40 w-full rounded-xl" />}>
                <MoomooChipCapitalDesk symbol={upperSymbol} exchange={exchangeMeta.code} currency={exchangeMeta.currency} mode="flow" />
              </Suspense>
            </section>

            {/* Technical Sentiment (Moomoo Bullish / Bearish + Indicator Signal Rows) */}
            <section ref={technicalsRef} className="border-t border-border/50 pt-4 scroll-mt-28">
              <div className="flex items-center justify-between mb-1">
                <h2 className="text-sm font-bold tracking-tight">Technical Sentiment</h2>
                <button
                  type="button"
                  onClick={() => navigate(`/engine?symbol=${encodeURIComponent(upperSymbol)}&tool=Technicals`)}
                  className="text-[0.6875rem] font-semibold text-muted-foreground hover:text-foreground inline-flex items-center"
                >
                  Studio <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
              <Suspense fallback={<Skeleton className="h-36 w-full rounded-xl" />}>
                <MoomooTechnicalsStudio symbol={upperSymbol} exchange={exchangeMeta.code} currency={exchangeMeta.currency} compact />
              </Suspense>
            </section>

            {/* Continua Score */}
            <section className="border-t border-border/50 pt-4">
              <div className="flex items-center justify-between mb-2">
                <h2 className="text-sm font-bold tracking-tight">Continua Score</h2>
                <button
                  type="button"
                  onClick={() => setActiveTab("fundamentals")}
                  className="text-[0.6875rem] font-semibold text-primary inline-flex items-center"
                >
                  Fundamentals <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
              <ContinuaScoreCard
                scores={
                  scores ?? {
                    value: null,
                    growth: null,
                    health: null,
                    dividend: null,
                    risk: null,
                    position: null,
                    quality: null,
                    overall: null,
                  }
                }
                symbol={upperSymbol}
                currency={exchangeMeta.currency}
              />
            </section>

            {/* Personal Stock Note */}
            <section className="border-t border-border/50 pt-4">
              <Suspense fallback={<Skeleton className="h-24 w-full rounded-xl" />}>
                <StockNotesCard symbol={upperSymbol} />
              </Suspense>
            </section>
          </div>
        </div>
      )}

      {/* ==================== TAB 2: FUNDAMENTALS ==================== */}
      {activeTab === "fundamentals" && (
        <div className="px-4 pb-6">
          {financialsError ? (
            <p role="status" className="pt-2 text-xs text-muted-foreground">
              Refresh unavailable. Previously loaded statements, if any, remain visible.
            </p>
          ) : refreshingFinancials && financialsCheckedAt > 0 ? (
            <p role="status" className="pt-2 text-xs text-muted-foreground">
              Showing saved statements. Checking for updates…
            </p>
          ) : null}
          <FundamentalsGate
            key={upperSymbol}
            symbol={exchangeMeta.code === "NSE" ? upperSymbol : `${exchangeMeta.code}:${upperSymbol}`}
          >
            <Suspense fallback={<Skeleton className="mt-4 h-48 w-full rounded-xl" />}>
              <StockFundamentals
                symbol={upperSymbol}
                currency={exchangeMeta.currency}
                price={stock.price}
                name={stock.name}
                sector={stock.sector}
                marketCap={stock.marketCap ?? "—"}
                onExportCsv={exportHistoricalCsv}
              />
            </Suspense>
          </FundamentalsGate>
        </div>
      )}

      {/* ==================== TAB 3: NEWS ==================== */}
      {activeTab === "news" && (
        <div className="px-4 pt-3 pb-6">
          <Suspense fallback={<Skeleton className="h-44 w-full rounded-xl" />}>
            <NewsEventsTab
              symbol={symbol || ""}
              name={stock.name}
              sector={stock.sector}
              price={stock.price}
              changePercent={stock.changePercent}
              pe={stock.pe}
              eps={stock.eps}
              dividend={stock.dividend}
            />
          </Suspense>
        </div>
      )}

      {/* ==================== TAB 4: COMMENTS ==================== */}
      {activeTab === "comments" && (
        <div className="px-4 pt-3 pb-6">
          <Suspense fallback={<Skeleton className="h-44 w-full rounded-xl" />}>
            <CommunityTab symbol={symbol || ""} />
          </Suspense>
        </div>
      )}

      {/* FULLSCREEN CHART — Moomoo-style landscape overlay */}
      {fullscreen && (
        <div className="fixed inset-0 z-[100] bg-background flex flex-col">
          {!fsImmersive && (
            <div className="flex items-center justify-between px-4 py-3 border-b border-border/60 shrink-0">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-sm">{symbol}</span>
                  <span className="text-[0.625rem] text-muted-foreground">{stock.exchange}</span>
                </div>
                <div className="flex items-baseline gap-2">
                  <span className="text-xl font-bold tabular"><RollingNumber value={`KES ${displayPrice.toFixed(2)}`} /></span>
                  <span className={`text-xs font-semibold tabular ${displayIsUp ? "text-bull" : "text-bear"}`}>
                    {priceChange == null ? "Return unavailable" : `${priceChange >= 0 ? "+" : ""}${priceChangePercent}%`}
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-1">
                <Button
                  variant="ghost" size="icon" aria-label="Chart indicators"
                  className={`h-9 w-9 rounded-full ${anyIndicatorsOn(indicatorSettings) ? "text-primary" : "text-muted-foreground"}`}
                  onClick={() => setIndicatorsSheetOpen(true)}
                >
                  <SlidersHorizontal className="h-4 w-4" />
                </Button>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="icon" aria-label="Change chart type" className="h-9 w-9 rounded-full text-muted-foreground">
                      {chartType === "candle" ? <CandlestickChart className="h-4 w-4" /> : chartType === "line" ? <LineChartIcon className="h-4 w-4" /> : <AreaChartIcon className="h-4 w-4" />}
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-40 z-[110]">
                    {([
                      { id: "line", label: "Line", icon: LineChartIcon },
                      { id: "area", label: "Area", icon: AreaChartIcon },
                      { id: "candle", label: "Candlestick", icon: CandlestickChart },
                    ] as const).map(o => (
                      <DropdownMenuItem key={o.id} onClick={() => setChartType(o.id)} className="text-xs gap-2">
                        <o.icon className="h-3.5 w-3.5" />{o.label}
                        {chartType === o.id && <span className="ml-auto text-primary">✓</span>}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
                <Button variant="ghost" size="icon" aria-label="Exit fullscreen" className="h-9 w-9 rounded-full text-muted-foreground" onClick={closeFullscreen}>
                  <Minimize2 className="h-4 w-4" />
                </Button>
              </div>
            </div>
          )}

          <div className="relative flex-1 min-h-0 px-1 py-2">
            {hasHistoricalData ? (
              priceCoverage.pointOnly ? (
                <SingleObservation date={periodData[0].date} valueLabel={"KES " + periodData[0].price.toFixed(2)} />
              ) : (
                <StockPriceChart
                  symbol={symbol}
                  timeframe={selectedTimeframe}
                  chartType={chartType}
                  onHoverPrice={handleChartHover}
                  data={periodData}
                  indicators={indicatorSettings}
                  showPriceAxis
                  showGrid={fsShowGrid}
                  pinCrosshair={fsCrosshairPinned}
                  activeDrawTool={fsActiveDrawTool}
                  onDrawToolComplete={() => setFsActiveDrawTool(null)}
                  hideDrawings={fsDrawingsHidden}
                  clearDrawSignal={fsClearDrawSignal}
                  onDrawingsChange={setFsHasDrawings}
                />
              )
            ) : (
              <div className="h-full flex flex-col items-center justify-center px-8 text-center">
                <LineChartIcon className="h-8 w-8 text-muted-foreground/35 mb-2" />
                <PriceHistoryStatus loading={historyLoading} error={historyError} reason={priceCoverage.reason} onRetry={historyRefetch} />
              </div>
            )}
          </div>

          <div className="flex items-center justify-between gap-2 px-3 py-2 border-t border-border/60 shrink-0" style={{ paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + 12px)" }}>
            <DropdownMenu open={fsPeriodMenuOpen} onOpenChange={setFsPeriodMenuOpen}>
              <DropdownMenuTrigger asChild>
                <Button variant="secondary" size="sm" className="h-8 rounded-md px-2.5 text-[0.75rem] font-semibold gap-1">
                  {selectedTimeframe}
                  <ChevronDown className="h-3 w-3" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" side="top" className="w-32 z-[110]">
                {CHART_TIMEFRAMES.map(tf => (
                  <DropdownMenuItem key={tf} onClick={() => setSelectedTimeframe(tf)} className="text-xs justify-between">
                    {tf}
                    {tf === selectedTimeframe && <span className="text-foreground">✓</span>}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>

            <div className="flex items-center gap-1">
              <Button
                variant="ghost" size="icon" aria-label="Crosshair tool"
                className={`h-8 w-8 rounded-full ${fsCrosshairPinned ? "text-primary" : "text-muted-foreground"}`}
                onClick={() => setFsCrosshairPinned(v => !v)}
              >
                <Crosshair className="h-4 w-4" />
              </Button>
              <Button
                variant="ghost" size="icon" aria-label="Drawing tools"
                className={`h-8 w-8 rounded-full ${fsActiveDrawTool ? "text-primary" : "text-muted-foreground"}`}
                onClick={() => setDrawToolsSheetOpen(true)}
              >
                <Pencil className="h-4 w-4" />
              </Button>
              {fsHasDrawings && (
                <Button
                  variant="ghost" size="icon" aria-label="Clear drawings"
                  className="h-8 w-8 rounded-full text-muted-foreground"
                  onClick={fsClearDrawings}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              )}
              <Button
                variant="ghost" size="icon" aria-label="Toggle gridlines"
                className={`h-8 w-8 rounded-full ${fsShowGrid ? "text-primary" : "text-muted-foreground"}`}
                onClick={() => setFsShowGrid(v => !v)}
              >
                <LayoutGrid className="h-4 w-4" />
              </Button>
              <Button
                variant="ghost" size="icon" aria-label={fsImmersive ? "Show header" : "Hide header"}
                className="h-8 w-8 rounded-full text-muted-foreground"
                onClick={() => setFsImmersive(v => !v)}
              >
                {fsImmersive ? <Shrink className="h-4 w-4" /> : <Expand className="h-4 w-4" />}
              </Button>
            </div>
          </div>
        </div>
      )}

      {drawToolsSheetOpen && (
        <Suspense fallback={null}>
          <DrawingToolsSheet
            open={drawToolsSheetOpen}
            onOpenChange={setDrawToolsSheetOpen}
            onSelectTool={fsSelectDrawTool}
            hasDrawings={fsHasDrawings}
            onHideAll={fsToggleHideDrawings}
            onClearAll={fsClearDrawings}
          />
        </Suspense>
      )}

      {/* Sticky Bottom Live NSE Index Ticker Strip + Moomoo Action Bar */}
      <div
        className={`fixed left-0 right-0 bottom-0 z-30 border-t border-border/60 bg-background/95 backdrop-blur-xl transition-transform duration-300 ease-out ${ctaVisible ? "translate-y-0" : "translate-y-full"}`}
        style={{ paddingBottom: "max(env(safe-area-inset-bottom, 0px), 8px)" }}
      >
        {indices.length > 0 && (
          <div className="border-b border-border/40 bg-card/85">
            <div className="mx-auto flex max-w-2xl items-center gap-4 overflow-x-auto scrollbar-hide px-3 py-1.5 text-[0.6875rem] tabular-nums">
              {indices.slice(0, 4).map((idx) => {
                const up = (idx.changePercent ?? 0) >= 0;
                return (
                  <button
                    key={idx.code}
                    type="button"
                    onClick={() => navigate("/markets")}
                    className="flex shrink-0 items-center gap-1.5 whitespace-nowrap hover:opacity-80"
                  >
                    <span className="font-semibold text-foreground">{idx.code}</span>
                    <span className="text-muted-foreground">
                      {Number.isFinite(idx.value) ? idx.value.toLocaleString(undefined, { maximumFractionDigits: 2 }) : "—"}
                    </span>
                    <span className={`font-semibold ${up ? "text-bull" : "text-bear"}`}>
                      {idx.changePercent != null && Number.isFinite(idx.changePercent)
                        ? `${up ? "+" : ""}${idx.changePercent.toFixed(2)}%`
                        : "—"}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
        <div className="mx-auto flex max-w-2xl items-center gap-1.5 px-3 pt-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={handleWatchlistToggle}
            className="h-10 flex-col gap-0.5 px-2 text-[0.5625rem] font-semibold"
          >
            <Heart className={`h-4 w-4 ${isInWatchlist(symbol || "") ? "fill-primary text-primary" : "text-muted-foreground"}`} />
            Watch
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setStockAlertOpen(true)}
            className="h-10 flex-col gap-0.5 px-2 text-[0.5625rem] font-semibold"
          >
            <AlarmClock className="h-4 w-4 text-muted-foreground" />
            Alert
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => navigate(`/compare?stock=${encodeURIComponent(upperSymbol)}`)}
            className="h-10 flex-col gap-0.5 px-2 text-[0.5625rem] font-semibold"
          >
            <GitCompare className="h-4 w-4 text-muted-foreground" />
            Compare
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => navigate(`/engine?symbol=${encodeURIComponent(upperSymbol)}&tool=Briefing`)}
            className="h-10 flex-col gap-0.5 px-2 text-[0.5625rem] font-semibold text-primary"
          >
            <Zap className="h-4 w-4" />
            Engine
          </Button>
          <div className="flex-1 pl-1">
            <Suspense fallback={null}>
              <AddInvestmentDialog
                lockedSymbol={symbol} lockedName={stock.name} lockedSector={stock.sector}
                trigger={
                  <Button className="w-full h-10 rounded-full bg-primary text-primary-foreground hover:bg-primary/90 font-bold text-xs">
                    <Plus className="h-3.5 w-3.5 mr-1" />
                    {myHolding ? `Update ${symbol}` : `Track ${symbol}`}
                  </Button>
                }
              />
            </Suspense>
          </div>
        </div>
      </div>

      {indicatorsSheetOpen && (
        <Suspense fallback={null}>
          <ChartIndicatorsSheet open={indicatorsSheetOpen} onOpenChange={setIndicatorsSheetOpen} settings={indicatorSettings} onChange={setIndicatorSettings} />
        </Suspense>
      )}

      {showAlertsDialog && (
        <Suspense fallback={null}>
          <PriceAlertsManager />
        </Suspense>
      )}
      {stockAlertOpen && (
        <Suspense fallback={null}>
          <StockAlertDialog open={stockAlertOpen} onOpenChange={setStockAlertOpen} symbol={symbol || ""} currentPrice={stock.price} />
        </Suspense>
      )}
      {watchlistDialogOpen && (
        <Suspense fallback={null}>
          <AddToWatchlistDialog open={watchlistDialogOpen} onOpenChange={setWatchlistDialogOpen} symbol={symbol || ""} name={stock.name} />
        </Suspense>
      )}
    </div>
  );
}
