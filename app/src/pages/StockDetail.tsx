import {SingleObservation} from '@/components/shared/SingleObservation';
import {PriceHistoryStatus} from '@/components/stock/PriceHistoryStatus';
import { useStickyHeights } from "@/hooks/useStickyHeights";
import { RollingNumber } from "@/components/shared/RollingNumber";
import { useStockDirectory } from "@/hooks/useStockDirectory";
import { useParams, useNavigate, Link } from "react-router-dom";
import { mediaStoryUrl } from "@/lib/mediaRoute";
import { navigateBack } from "@/lib/navigation";
import { useTouchClick } from "@/hooks/useTouchClick";
import { Button } from "@/components/ui/button";
import { ArrowLeft, Heart, TrendingUp, TrendingDown, AlarmClock, GitCompare, MessageSquare, Plus, Pencil, Maximize2, Minimize2, CandlestickChart, LineChart as LineChartIcon, AreaChart as AreaChartIcon, ChevronRight, ChevronDown, FileText, Users2, Briefcase, Download, Building2, Eye, Bell, SlidersHorizontal, Crosshair, LayoutGrid, Expand, Shrink, Trash2, Zap, Search, Share2 } from "lucide-react";
import { openGlobalCommandPalette } from "@/components/shared/GlobalCommandPalette";
import { Badge } from "@/components/ui/badge";
import { StockPriceChart, type ChartType } from "@/components/stock/StockPriceChart";
import { type DrawToolId } from "@/lib/drawingTools";
import { anyIndicatorsOn, loadIndicatorSettings, saveIndicatorSettings, type IndicatorSettings } from "@/lib/technicalIndicators";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useWatchlist } from "@/hooks/useWatchlist";
import { useToast } from "@/hooks/use-toast";
import { useState, useCallback, useRef, useEffect, useMemo, Suspense } from "react";
import { lazyWithRetry as lazy } from "@/lib/lazyWithRetry";
import { usePortfolio } from "@/hooks/usePortfolio";

import { ContinuaScoreCard } from "@/components/stock/ContinuaScore";
import { STOCK_META } from "@/lib/stockPrices";
import { Skeleton } from "@/components/ui/skeleton";
import { FundamentalsGate } from "@/components/stock/FundamentalsGate";
import { useSecurityNews } from "@/hooks/useSecurityNews";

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
import { formatTimestamp } from "@/lib/formatTimestamp";
import { useLiveQuote } from "@/hooks/useLiveQuotes";
import { useCompanyProfile } from "@/hooks/useCompanyProfile";
import { useResearch } from "@/hooks/useResearch";
import { useStockFinancials } from "@/hooks/useStockFinancials";
import { useHistoricalCandles } from "@/hooks/useHistoricalCandles";
import { useDividendHistory } from "@/hooks/useDividendHistory";
import { useCorporateActions } from "@/hooks/useCorporateActions";
import { useExchange } from "@/hooks/useExchange";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { ContinuaScores } from "@/components/stock/ContinuaScore";
import {CHART_TIMEFRAMES, loadChartPreferences, saveChartPreferences, type ChartTimeframe} from '@/lib/chartPreferences';
import {chartCoverage} from '@/lib/priceHistory';
import {useMarketStatistics} from '@/hooks/useMarketStatistics';
import {useStockSnapshot} from '@/hooks/useStockSnapshot';


// Static metadata identifies the issuer; quotes and financial statistics come
// from the Engine. Missing source coverage is never a demonstration estimate.

const companyInfo: Record<string, { description: string; headquarters: string; ceo: string; employees: string; founded: string }> = {
  SCOM: { description: "Safaricom PLC is Kenya's largest mobile network operator, best known for M-Pesa mobile money, voice, data and fibre.", headquarters: "Nairobi, Kenya", ceo: "Peter Ndegwa", employees: "6,500+", founded: "1997" },
  EQTY:   { description: "Equity Group Holdings is a leading pan-African financial services group offering banking, insurance and investment products across seven markets.", headquarters: "Nairobi, Kenya", ceo: "James Mwangi", employees: "15,000+", founded: "1984" },
  KCB:    { description: "KCB Group is the largest commercial bank in East Africa by assets, serving retail, corporate and government clients across the region.", headquarters: "Nairobi, Kenya", ceo: "Paul Russo", employees: "10,000+", founded: "1896" },
  EABL:   { description: "East African Breweries produces and distributes beer and spirits including Tusker, Guinness and Bell across East Africa.", headquarters: "Nairobi, Kenya", ceo: "Jane Karuku", employees: "4,000+", founded: "1922" },
};

type SubSection = "overview" | "analysis" | "fundamentals" | "news" | "community" | "more";

const SUB_NAV: { id: SubSection; label: string }[] = [
  { id: "overview", label: "Chart" },
  { id: "analysis", label: "Analysis" },
  { id: "fundamentals", label: "Company" },
  { id: "news", label: "News" },
  { id: "community", label: "Comments" },
  { id: "more", label: "More" },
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
  const [section, setSection] = useState<SubSection>("overview");
  const [analysisTab, setAnalysisTab] = useState<"trend" | "flow" | "cost" | "notes">("trend");
  const [statsExpanded, setStatsExpanded] = useState(false);
  const { addToWatchlist, removeFromWatchlist, isInWatchlist } = useWatchlist();
  const { portfolio } = usePortfolio();
  const { toast } = useToast();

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
  const {data: statistics, isLoading: statisticsLoading} = useMarketStatistics(upperSymbol);
  const { latest: reportedFinancials,isRefreshing: refreshingFinancials,historyError: financialsError,updatedAt: financialsCheckedAt } = useStockFinancials(upperSymbol || undefined);
  // Warm public Fundamentals before scrolling. Display/quota gates stay intact.
  usePublisherResearch(upperSymbol || undefined);
  const { actions: corporateActions, isLoading: actionsLoading } = useCorporateActions(upperSymbol || undefined);
  const [infoSheet, setInfoSheet] = useState<{ title: string; body: React.ReactNode } | null>(null);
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

  const company = liveProfile
    ? {
        description: liveProfile.company.description || `${stockMeta?.name ?? symbol} is listed on the Nairobi Securities Exchange.`,
        headquarters: liveProfile.company.headquarters || "Nairobi, Kenya",
        ceo: liveProfile.company.ceo || "N/A",
        employees: liveProfile.company.employees || "N/A",
        founded: liveProfile.company.founded || "N/A",
      }
    : companyInfo[symbol as keyof typeof companyInfo] || {
        description: `${stock.name} is listed on the Nairobi Securities Exchange in the ${stock.sector} sector.`,
        headquarters: "Nairobi, Kenya", ceo: "N/A", employees: "N/A", founded: "N/A"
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

  // Section refs — sticky sub-nav scrolls to them
  const sectionNodesRef = useRef<Partial<Record<SubSection, HTMLElement | null>>>({});
  const scrollTo = useCallback((id: SubSection) => {
    setSection(id);
    sectionNodesRef.current[id]?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, []);

  // Scroll spy
  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.filter(e => e.isIntersecting).sort((a, b) => b.intersectionRatio - a.intersectionRatio);
        if (visible[0]) {
          const id = (visible[0].target as HTMLElement).dataset.section as SubSection;
          if (id) {
            setSection(id);
          }
        }
      },
      { rootMargin: "-140px 0px -60% 0px", threshold: [0, 0.25, 0.5, 1] }
    );
    Object.values(sectionNodesRef.current).forEach((el) => {
      if (el) observer.observe(el);
    });
    return () => observer.disconnect();
  }, []);

  // Whether the hero price (above the chart) is still on screen. The sticky
  // header's price/change block only appears once this goes false — i.e.
  // once the person has actually scrolled the hero price out of view —
  // rather than sitting there permanently.
  const [priceVisible, setPriceVisible] = useState(true);
  const heroPriceRef = useRef<HTMLDivElement>(null);
  const STICKY_HEADER_HEIGHT = 53; // matches the header's own height (see sticky top-[53px] sub-nav below)

  useEffect(() => {
    const el = heroPriceRef.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      ([entry]) => setPriceVisible(entry.isIntersecting),
      { root: null, rootMargin: `-${STICKY_HEADER_HEIGHT}px 0px 0px 0px`, threshold: 0 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Add/Update-to-portfolio CTA hides on scroll down and reappears on
  // scroll up, same as X's bottom nav — keeps it out of the way while
  // reading, back within reach the moment you start scrolling back.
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

  return (
    <div ref={stickyRoot} className="page-canvas min-h-screen bg-background pb-28">
      {/* Slim sticky header. Before the hero price scrolls out of view, this
          shows a bigger ticker symbol + the full company name underneath —
          filling the space that would otherwise sit empty. Once the hero
          price is gone, the ticker shrinks back down, the company name is
          replaced by the market price, and the day's KES/% change fades in
          on the right (where the market-open badge used to sit). */}
      <header data-sticky-header className="sticky top-0 z-40 bg-background/90 backdrop-blur-xl border-b border-border/50">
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
                <div className="flex items-center gap-2">
                  <span className={`font-semibold tracking-tight transition-all duration-200 ${priceVisible ? 'text-lg' : 'text-sm'}`}>{symbol}</span>
                  <span className="text-[0.625rem] text-muted-foreground">{stock.exchange}</span>
                </div>
                <div className="relative h-[15px] min-w-0">
                  <p className={`absolute inset-0 text-[0.6875rem] text-muted-foreground truncate transition-opacity duration-200 ${priceVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'}`}>
                    {stock.name}
                  </p>
                  <span className={`absolute inset-0 text-sm font-bold tabular leading-tight transition-opacity duration-200 ${priceVisible ? 'opacity-0 pointer-events-none' : 'opacity-100'}`}>
                    {stock.isLive ? <RollingNumber value={stock.price.toFixed(2)} /> : <Skeleton className="h-4 w-14 inline-block align-middle" />}
                  </span>
                </div>
              </div>
              <div className={`flex flex-col leading-tight shrink-0 transition-opacity duration-200 ${priceVisible ? 'opacity-0 pointer-events-none' : 'opacity-100'}`}>
                <span className={`text-xs font-semibold tabular ${dayChangeIsUp ? 'text-bull' : 'text-bear'}`}>
                  {stock.isLive ? <>{dayChangeIsUp ? '+' : ''}<RollingNumber value={stock.change.toFixed(2)} /></> : <Skeleton className="h-3 w-10" />}
                </span>
                <span className={`text-[0.6875rem] font-medium tabular flex items-center gap-0.5 ${dayChangeIsUp ? 'text-bull' : 'text-bear'}`}>
                  {stock.isLive ? (
                    <>
                      {dayChangeIsUp ? <TrendingUp className="h-2.5 w-2.5" /> : <TrendingDown className="h-2.5 w-2.5" />}
                      {dayChangeIsUp ? '+' : ''}{stock.changePercent}%
                    </>
                  ) : (
                    <Skeleton className="h-3 w-10" />
                  )}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {priceVisible && stock.sector && (
              <span className="hidden xs:inline-flex items-center rounded-full bg-primary/10 px-2.5 py-0.5 text-[0.625rem] font-semibold text-primary max-w-[110px] truncate">
                {stock.sector}
              </span>
            )}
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

      {/* HERO — Moomoo Mobile stock quote header & expandable 2×4 stats matrix */}
      <div className="px-4 pt-3.5 pb-2 animate-fade-in">
        <div className="flex items-start justify-between gap-3">
          <div ref={heroPriceRef} className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="text-xs font-medium text-muted-foreground tracking-tight truncate">{stock.name}</h1>
              {stock.sector && (
                <span className="shrink-0 rounded-md bg-muted/70 px-1.5 py-0.5 text-[0.5625rem] font-semibold text-muted-foreground">
                  {stock.sector}
                </span>
              )}
            </div>
            <div className="mt-1 flex items-baseline gap-2.5 flex-wrap">
              {stock.isLive ? (
                <span className={`text-4xl font-extrabold tabular tracking-tight leading-none ${priceChange == null ? "text-foreground" : displayIsUp ? "text-bull" : "text-bear"}`}>
                  <RollingNumber value={displayPrice.toFixed(2)} />
                </span>
              ) : (
                <Skeleton className="h-9 w-36" />
              )}
              <span className="text-xs font-semibold text-muted-foreground">{exchangeMeta.currency}</span>
            </div>
            <div className={`text-xs font-bold flex items-center gap-1.5 mt-1.5 tabular ${priceChange == null ? "text-muted-foreground" : displayIsUp ? "text-bull" : "text-bear"}`}>
              {stock.isLive ? (
                <>
                  {priceChange != null && (displayIsUp ? <TrendingUp className="h-3.5 w-3.5" /> : <TrendingDown className="h-3.5 w-3.5" />)}
                  <span>
                    <RollingNumber
                      value={
                        priceChange == null
                          ? "Period return unavailable"
                          : `${priceChange >= 0 ? "+" : "−"}${Math.abs(priceChange).toFixed(2)} (${priceChange >= 0 ? "+" : ""}${priceChangePercent}%)`
                      }
                    />
                  </span>
                  <span className="rounded-full bg-muted/60 px-2 py-0.5 text-[0.625rem] font-medium text-muted-foreground">
                    {hoverDate || TIMEFRAME_LABELS[selectedTimeframe] || selectedTimeframe}
                  </span>
                </>
              ) : (
                <Skeleton className="h-4 w-32" />
              )}
            </div>
          </div>

          <div className="flex flex-col items-end gap-1.5 shrink-0">
            <Button
              variant="outline"
              size="sm"
              aria-label="Open Engine research"
              onClick={() => navigate(`/engine?symbol=${encodeURIComponent(upperSymbol)}&tool=Briefing`)}
              className="h-7 rounded-full border-border bg-muted px-2.5 text-[0.6875rem] font-bold text-primary hover:bg-muted/80 gap-1"
            >
              <Zap className="h-3 w-3" />
              Engine
            </Button>
            <Button
              variant="ghost"
              size="sm"
              aria-label="Compare stock"
              onClick={() => navigate(`/compare?stock=${symbol}`)}
              className="h-7 rounded-full px-2.5 text-[0.6875rem] font-semibold text-muted-foreground hover:text-foreground gap-1"
            >
              <GitCompare className="h-3 w-3" />
              Compare
            </Button>
          </div>
        </div>

        {/* Moomoo Expandable Quote Matrix */}
        {stock.isLive ? (
          <div className="mt-3 rounded-xl border border-border/60 bg-muted/20 px-3 py-2.5">
            <div className="grid grid-cols-4 gap-x-3 gap-y-2 text-[0.625rem] tabular-nums">
              {[
                ["High", liveQuote?.high != null ? liveQuote.high.toFixed(2) : "—"],
                ["Open", liveQuote?.open != null ? liveQuote.open.toFixed(2) : "—"],
                ["Vol", stock.volume != null ? Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 2 }).format(stock.volume) : "—"],
                ["Mkt Cap", stock.marketCap ?? "—"],
                ["Low", liveQuote?.low != null ? liveQuote.low.toFixed(2) : "—"],
                ["Prev", liveQuote?.previousClose != null ? liveQuote.previousClose.toFixed(2) : "—"],
                ["Turnover", stock.volume != null && stock.price > 0 ? Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 2 }).format(stock.volume * stock.price) : "—"],
                ["P/E (TTM)", stock.pe],
                ...(statsExpanded
                  ? [
                      ["52W High", stock.high52],
                      ["52W Low", stock.low52],
                      ["EPS", stock.eps !== "—" && stock.eps !== "N/A" ? stock.eps : "—"],
                      ["Div Yield", divYield != null ? `${divYield}%` : "—"],
                      ["P/B", liveResearch?.ratios.pb != null ? `${liveResearch.ratios.pb.toFixed(2)}x` : "—"],
                      ["Beta", stock.beta || "—"],
                      ["Bid", liveQuote?.bid != null ? Number(liveQuote.bid).toFixed(2) : "—"],
                      ["Ask", liveQuote?.ask != null ? Number(liveQuote.ask).toFixed(2) : "—"],
                      ["Amplitude", liveQuote?.high != null && liveQuote?.low != null && liveQuote?.previousClose ? `${(((liveQuote.high - liveQuote.low) / liveQuote.previousClose) * 100).toFixed(2)}%` : "—"],
                      ["ROE", liveResearch?.ratios.roe != null ? `${(liveResearch.ratios.roe * 100).toFixed(1)}%` : "—"],
                      ["Range Basis", statistics?.rangeBasis === "observed_closing_prices" ? "Close" : "OHLC"],
                      ["Exchange", stock.exchange],
                    ]
                  : []),
              ].map(([label, val]) => (
                <div key={label} className="min-w-0">
                  <span className="block text-muted-foreground">{label}</span>
                  <span className="font-bold text-foreground truncate block mt-0.5">{val}</span>
                </div>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setStatsExpanded((v) => !v)}
              className="mt-2 flex w-full items-center justify-center gap-1 border-t border-border/40 pt-1.5 text-[0.6rem] font-semibold text-muted-foreground hover:text-foreground"
            >
              {statsExpanded ? "Hide details" : "Expand quote stats"}
              <ChevronDown className={`h-3 w-3 transition-transform ${statsExpanded ? "rotate-180" : ""}`} />
            </button>
          </div>
        ) : (
          <div className="mt-3 rounded-xl border border-border/60 bg-muted/20 px-3 py-2.5" aria-busy="true">
            <div className="grid grid-cols-4 gap-x-3 gap-y-2.5">
              {Array.from({ length: 8 }).map((_, i) => (
                <div key={i} className="space-y-1">
                  <Skeleton className="h-2.5 w-9" />
                  <Skeleton className="h-3.5 w-12" />
                </div>
              ))}
            </div>
            <div className="mt-2.5 border-t border-border/40 pt-1.5 flex justify-center">
              <Skeleton className="h-2.5 w-24" />
            </div>
          </div>
        )}
      </div>

      {/* Moomoo Inline Timeframe & Chart Controls Bar */}
      <div className="flex items-center justify-between gap-2 px-4 py-1.5 border-y border-border/50">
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

      {/* CHART — embedded, full bleed */}
      <div className="relative pt-1">
        <div className="px-1">
          {hasHistoricalData ? (
            priceCoverage.pointOnly?<div className="h-[280px]"><SingleObservation date={periodData[0].date} valueLabel={'KES '+periodData[0].price.toFixed(2)}/></div>:fullscreen ? <div className="h-[280px]" aria-hidden="true" /> : <StockPriceChart symbol={symbol} timeframe={selectedTimeframe} chartType={chartType} onHoverPrice={handleChartHover} data={periodData} indicators={indicatorSettings} mainHeight={280} />
          ) : historyLoading ? (
            <div className="h-[280px] flex items-stretch gap-3 px-3 py-4" role="status" aria-label="Loading price chart" aria-busy="true">
              <div className="flex-1 rounded-lg bg-muted/45 animate-pulse motion-reduce:animate-none flex items-end p-3">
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
              <PriceHistoryStatus loading={historyLoading} error={historyError} reason={priceCoverage.reason} onRetry={historyRefetch}/>
            </div>
          )}
        </div>
      </div>

      {/* Quick Indicator Strip (one-tap overlays & sub-charts) */}
      <div className="flex items-center gap-1.5 px-4 py-2 overflow-x-auto scrollbar-hide border-b border-border/40" aria-label="Quick chart indicators">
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
                ? "border-border bg-muted text-primary"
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
              ? "border-border bg-muted text-bull"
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
                ? "border-border bg-muted text-primary"
                : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
          >
            {sub}
          </button>
        ))}
        <button
          type="button"
          data-small-target
          onClick={() => scrollTo("analysis")}
          className="ml-auto shrink-0 rounded-md px-2 py-0.5 text-[0.625rem] font-semibold text-primary hover:bg-muted"
        >
          Indicators →
        </button>
      </div>

      {/* FULLSCREEN CHART — Moomoo-style landscape overlay */}
      {fullscreen && (
        <div className="fixed inset-0 z-[100] bg-background flex flex-col animate-fade-in">
          {!fsImmersive && (
            <div className="flex items-center justify-between px-4 py-3 border-b border-border/60 shrink-0">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-sm">{symbol}</span>
                  <span className="text-[0.625rem] text-muted-foreground">{stock.exchange}</span>
                </div>
                <div className="flex items-baseline gap-2">
                  <span className="text-xl font-bold tabular"><RollingNumber value={`KES ${displayPrice.toFixed(2)}`} /></span>
                  <span className={`text-xs font-semibold tabular ${displayIsUp ? 'text-bull' : 'text-bear'}`}>
                    {priceChange == null ? 'Return unavailable' : `${priceChange >= 0 ? '+' : ''}${priceChangePercent}%`}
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

          {/* Chart pane — real price scale on the right, draggable to zoom
              (drag the numbers up/down). The pencil tool's trendline drawing
              is handled inside StockPriceChart itself, anchored to real
              price/time so it survives axis zoom and resizing. */}
          <div className="relative flex-1 min-h-0 px-1 py-2">
            {hasHistoricalData ? (priceCoverage.pointOnly?<SingleObservation date={periodData[0].date} valueLabel={'KES '+periodData[0].price.toFixed(2)}/>:<StockPriceChart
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
            ) : (
              <div className="h-full flex flex-col items-center justify-center px-8 text-center">
                <LineChartIcon className="h-8 w-8 text-muted-foreground/35 mb-2" />
                <PriceHistoryStatus loading={historyLoading} error={historyError} reason={priceCoverage.reason} onRetry={historyRefetch}/>
              </div>
            )}
          </div>

          {/* Bottom toolbar — period picker on the left (opens the same
              timeframes as the pills above), tools on the right. No share
              button here by design. */}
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

      {historyError&&hasHistoricalData&&<p role="status" className="px-4 pb-3 text-xs text-muted-foreground">Refresh failed; showing cached observations. <button type="button" className="underline" onClick={()=>void historyRefetch()}>Retry</button></p>}
      {/* STICKY SUB-NAV — Moomoo Mobile flat underline tabs */}
      <div data-sticky-nav className="sticky top-[var(--sticky-header-height)] z-30 bg-background/95 backdrop-blur-xl border-b border-border/60">
        <div className="flex items-center justify-between px-4 overflow-x-auto scrollbar-hide gap-4">
          {SUB_NAV.map(s => (
            <button
              key={s.id}
              data-small-target
              onClick={() => scrollTo(s.id)}
              className={`py-2.5 text-xs font-bold whitespace-nowrap border-b-2 transition-colors ${
                section === s.id
                  ? "border-primary text-foreground"
                  : "border-transparent text-muted-foreground hover:text-foreground"
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>
      </div>

      {/* SECTIONS — canvas-first, hairline separated */}
      <div className="px-4 pt-5 pb-6 space-y-10">
        {/* OVERVIEW */}
        <section ref={(el) => { sectionNodesRef.current.overview = el; }} data-section="overview" className="space-y-5 scroll-mt-32">
          {myHolding && (
            <div>
              <Eyebrow>Your Position</Eyebrow>
              <div className="flex items-center justify-between border-t border-border/60 pt-3">
                <div className="grid grid-cols-3 gap-6 flex-1">
                  <div><p className="text-[0.625rem] text-muted-foreground">Shares</p><p className="text-sm font-semibold tabular"><RollingNumber value={myHolding.shares} /></p></div>
                  <div><p className="text-[0.625rem] text-muted-foreground">Avg cost</p><p className="text-sm font-semibold tabular">KES <RollingNumber value={myHolding.avg_cost.toFixed(2)} /></p></div>
                  <div><p className="text-[0.625rem] text-muted-foreground">P/L</p>
                    <p className={`text-sm font-semibold tabular ${(stock.price - myHolding.avg_cost) >= 0 ? 'text-bull' : 'text-bear'}`}>
                      {(stock.price - myHolding.avg_cost) >= 0 ? '+' : ''}<RollingNumber value={(((stock.price - myHolding.avg_cost) / myHolding.avg_cost) * 100).toFixed(2)} />%
                    </p>
                  </div>
                </div>
                <Suspense fallback={null}>
                  <AddInvestmentDialog lockedSymbol={symbol} lockedName={stock.name} lockedSector={stock.sector}
                    trigger={<Button size="sm" variant="ghost" className="h-8 text-xs text-primary"><Pencil className="h-3 w-3 mr-1" /> Edit</Button>} />
                </Suspense>
              </div>
            </div>
          )}

          <div>
            <Eyebrow>Continua Score</Eyebrow>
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
          </div>

          {stockNews.length > 0 && (
            <div>
              <div className="flex items-center justify-between mb-2">
                <p className="section-eyebrow">Recent News</p>
                <button data-small-target onClick={() => scrollTo("news")} className="text-[0.6875rem] text-primary font-semibold flex items-center">More <ChevronRight className="h-3 w-3" /></button>
              </div>
              <div className="border-t border-border/60">
                {stockNews.slice(0, 3).map(n => (
                  <Link
                    key={n.id}
                    to={mediaStoryUrl(n.id)}
                    data-small-target
                    className="w-full flex items-start justify-between py-3 border-b border-border/40 gap-3 text-left active:opacity-70 transition-opacity"
                  >
                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-medium leading-snug">{n.headline}</p>
                      <p className="text-[0.625rem] text-muted-foreground mt-0.5">{n.sourceName} · {n.publishedAt ? formatTimestamp(n.publishedAt) : "Date unknown"}</p>
                    </div>
                  </Link>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* MARKET POSITION OVERVIEW (Trend & Technical Sentiment · Money Flow · Cost & Liquidity · Notes) */}
        <section ref={(el) => { sectionNodesRef.current.analysis = el; }} data-section="analysis" className="space-y-3 border-t border-border/50 pt-5 scroll-mt-32">
          <div className="flex items-center justify-between gap-2">
            <Eyebrow>Market Position Overview</Eyebrow>
            <button
              type="button"
              onClick={() => navigate(`/engine?symbol=${encodeURIComponent(upperSymbol)}&tool=Technicals`)}
              className="inline-flex items-center gap-1 rounded-full bg-primary/12 px-2.5 py-1 text-[0.6875rem] font-semibold text-primary"
            >
              <Zap className="h-3 w-3" /> Open Engine →
            </button>
          </div>
          <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-hide pb-1" role="tablist" aria-label="Market position analysis">
            {([
              ["trend", "Trend & Sentiment"],
              ["flow", "Money Flow"],
              ["cost", "Cost & Liquidity"],
              ["notes", "My Note"],
            ] as const).map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={analysisTab === id}
                onClick={() => setAnalysisTab(id)}
                className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold transition-colors ${
                  analysisTab === id
                    ? "bg-primary text-primary-foreground"
                    : "bg-muted/50 text-muted-foreground hover:text-foreground"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          {analysisTab === "trend" && (
            <div className="space-y-2">
              {periodData.length >= 2 && (
                <div className="grid grid-cols-3 divide-x divide-border/50 border-y border-border/50 py-3 text-xs tabular-nums">
                  {(() => {
                    const last = periodData[periodData.length - 1]?.price ?? stock.price;
                    const first = periodData[0]?.price ?? last;
                    const hi = Math.max(...periodData.map((p) => p.price));
                    const lo = Math.min(...periodData.map((p) => p.price));
                    const windowPct = first > 0 ? ((last - first) / first) * 100 : 0;
                    const rangePos = hi > lo ? ((last - lo) / (hi - lo)) * 100 : 50;
                    return (
                      <>
                        <div className="pr-3">
                          <p className="text-[0.625rem] text-muted-foreground">{selectedTimeframe} Return</p>
                          <p className={`mt-0.5 text-sm font-bold ${windowPct >= 0 ? "text-bull" : "text-bear"}`}>
                            {windowPct >= 0 ? "+" : ""}{windowPct.toFixed(2)}%
                          </p>
                        </div>
                        <div className="px-3">
                          <p className="text-[0.625rem] text-muted-foreground">{selectedTimeframe} Range</p>
                          <p className="mt-0.5 text-xs font-semibold">{lo.toFixed(2)} – {hi.toFixed(2)}</p>
                        </div>
                        <div className="pl-3">
                          <p className="text-[0.625rem] text-muted-foreground">Range Position</p>
                          <p className="mt-0.5 text-sm font-bold text-primary">{rangePos.toFixed(0)}%</p>
                        </div>
                      </>
                    );
                  })()}
                </div>
              )}
              <Suspense fallback={<Skeleton className="h-32 w-full rounded-xl" />}>
                <MoomooTechnicalsStudio symbol={upperSymbol} exchange={exchangeMeta.code} currency={exchangeMeta.currency} compact />
              </Suspense>
            </div>
          )}
          {analysisTab === "flow" && (
            <Suspense fallback={<Skeleton className="h-32 w-full rounded-xl" />}>
              <MoomooChipCapitalDesk symbol={upperSymbol} exchange={exchangeMeta.code} currency={exchangeMeta.currency} mode="flow" />
            </Suspense>
          )}
          {analysisTab === "cost" && (
            <div className="divide-y divide-border/50">
              <Suspense fallback={<Skeleton className="h-32 w-full rounded-xl" />}>
                <MoomooChipCapitalDesk symbol={upperSymbol} exchange={exchangeMeta.code} currency={exchangeMeta.currency} mode="chips" />
              </Suspense>
              <div className="py-4 space-y-2">
                <p className="text-[0.625rem] font-semibold uppercase tracking-[0.12em] text-primary">
                  Trading Liquidity &amp; Short-Sale Context
                </p>
                <dl className="grid grid-cols-3 divide-x divide-border/50 border-y border-border/50 py-3 text-xs tabular-nums">
                  <div className="pr-3">
                    <dt className="text-[0.625rem] text-muted-foreground">Session Volume</dt>
                    <dd className="mt-0.5 text-sm font-bold">
                      {stock.volume != null ? Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 2 }).format(stock.volume) : "—"}
                    </dd>
                  </div>
                  <div className="px-3">
                    <dt className="text-[0.625rem] text-muted-foreground">Est. Turnover</dt>
                    <dd className="mt-0.5 text-sm font-bold">
                      {stock.volume != null && stock.price > 0
                        ? `${exchangeMeta.currency} ${Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 2 }).format(stock.volume * stock.price)}`
                        : "—"}
                    </dd>
                  </div>
                  <div className="pl-3">
                    <dt className="text-[0.625rem] text-muted-foreground">Short Interest</dt>
                    <dd className="mt-0.5 text-xs font-semibold text-muted-foreground">Not published</dd>
                  </div>
                </dl>
                <p className="text-[0.625rem] text-muted-foreground">
                  The Nairobi Securities Exchange does not publish a daily short-sale volume or short-interest tape for listed equities; short interest is withheld rather than estimated.
                </p>
              </div>
            </div>
          )}
          {analysisTab === "notes" && (
            <Suspense fallback={<Skeleton className="h-28 w-full rounded-xl" />}>
              <StockNotesCard symbol={upperSymbol} />
            </Suspense>
          )}
        </section>

        <section ref={(el) => { sectionNodesRef.current.fundamentals = el; }} data-section="fundamentals" className="space-y-4 scroll-mt-32">
          <Eyebrow>Fundamentals</Eyebrow>
          {financialsError ? <p role="status" className="text-xs text-muted-foreground">Refresh unavailable. Previously loaded statements, if any, remain visible.</p> : refreshingFinancials && financialsCheckedAt>0 ? <p role="status" className="text-xs text-muted-foreground">Showing saved statements. Checking for updates…</p> : null}
          <FundamentalsGate key={upperSymbol} symbol={exchangeMeta.code === "NSE" ? upperSymbol : `${exchangeMeta.code}:${upperSymbol}`}>
            <Suspense fallback={<Skeleton className="h-44 w-full rounded-xl" />}>
              <StockFundamentals symbol={upperSymbol} currency={exchangeMeta.currency} price={stock.price} name={stock.name} sector={stock.sector} marketCap={stock.marketCap ?? "—"} />
            </Suspense>
          </FundamentalsGate>
        </section>

        {/* NEWS */}
        <section ref={(el) => { sectionNodesRef.current.news = el; }} data-section="news" className="space-y-4 scroll-mt-32">
          <Eyebrow>News about {symbol}</Eyebrow>
          <Suspense fallback={<Skeleton className="h-32 w-full rounded-xl" />}>
            <NewsEventsTab
              symbol={symbol || ""} name={stock.name} sector={stock.sector}
              price={stock.price} changePercent={stock.changePercent}
              pe={stock.pe} eps={stock.eps} dividend={stock.dividend}
            />
          </Suspense>
        </section>

        {/* COMMUNITY */}
        <section ref={(el) => { sectionNodesRef.current.community = el; }} data-section="community" className="space-y-4 scroll-mt-32">
          <Eyebrow>Community</Eyebrow>
          <Suspense fallback={<Skeleton className="h-28 w-full rounded-xl" />}>
            <CommunityTab symbol={symbol || ""} />
          </Suspense>
        </section>

        {/* MORE */}
        <section ref={(el) => { sectionNodesRef.current.more = el; }} data-section="more" className="space-y-3 scroll-mt-32">
          <Eyebrow>More</Eyebrow>
          <div className="border-t border-border/60">
            {[
              { id: "profile", icon: Building2, label: "Company Profile", detail: company.description },
              { id: "management", icon: Users2, label: "Management", detail: `CEO · ${company.ceo}` },
              {
                id: "actions",
                icon: Briefcase,
                label: "Corporate Actions",
                detail: actionsLoading ? "Loading…" : corporateActions.length > 0 ? `${corporateActions.length} on record` : "None on record yet",
              },
              { id: "documents", icon: FileText, label: "Documents & Filings", detail: "NSE announcements and company reports" },
              { id: "export", icon: Download, label: "Export", detail: "Download verified OHLCV history as CSV" },
              { id: "discuss", icon: MessageSquare, label: "Discuss on TradersHub", detail: `Start a $${symbol} thread` },
              { id: "hq", icon: Eye, label: "Founded / HQ", detail: `${company.founded} · ${company.headquarters}` },
            ].map(row => (
              <button
                key={row.id}
                data-small-target
                onClick={() => {
                  switch (row.id) {
                    case "profile":
                      setInfoSheet({ title: "Company Profile", body: <p className="text-sm leading-relaxed">{company.description}</p> });
                      break;
                    case "management":
                      setInfoSheet({
                        title: "Management",
                        body: (
                          <div className="text-sm space-y-1">
                            <p><span className="text-muted-foreground">CEO:</span> {company.ceo}</p>
                            <p><span className="text-muted-foreground">Employees:</span> {company.employees}</p>
                            <p className="text-[0.6875rem] text-muted-foreground pt-2">Additional leadership details are not available yet.</p>
                          </div>
                        ),
                      });
                      break;
                    case "actions":
                      setInfoSheet({
                        title: "Corporate Actions",
                        body: corporateActions.length === 0 ? (
                          <p className="text-sm text-muted-foreground">No dividends, splits, or other corporate actions on record for {symbol} yet.</p>
                        ) : (
                          <div className="space-y-2.5 max-h-[50vh] overflow-y-auto">
                            {corporateActions.map(a => (
                              <div key={a.id} className="flex items-center justify-between border-b border-border/40 pb-2 last:border-0">
                                <div>
                                  <p className="text-xs font-semibold capitalize">{a.type.replace(/_/g, " ")}</p>
                                  <p className="text-[0.6875rem] text-muted-foreground">{a.exDate ? `Ex-date ${new Date(a.exDate).toLocaleDateString()}` : new Date(a.announcedAt).toLocaleDateString()}</p>
                                </div>
                                <Badge variant="outline" className="text-[0.625rem] capitalize">{a.status}</Badge>
                              </div>
                            ))}
                          </div>
                        ),
                      });
                      break;
                    case "documents":
                      scrollTo("news");
                      break;
                    case "watchlist":
                      void handleWatchlistToggle();
                      break;
                    case "compare":
                      navigate(`/compare?stock=${symbol}`);
                      break;
                    case "export":
                      exportHistoricalCsv();
                      break;
                    case "alerts":
                      setShowAlertsDialog(true);
                      break;
                    case "discuss":
                      navigate(`/traders-hub?compose=true&ticker=${symbol}`);
                      break;
                    case "hq":
                      setInfoSheet({
                        title: "Founded / HQ",
                        body: (
                          <div className="text-sm space-y-1">
                            <p><span className="text-muted-foreground">Founded:</span> {company.founded}</p>
                            <p><span className="text-muted-foreground">Headquarters:</span> {company.headquarters}</p>
                          </div>
                        ),
                      });
                      break;
                  }
                }}
                className="w-full flex items-center justify-between py-3 border-b border-border/40 text-left hover:bg-muted/30 -mx-4 px-4 transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <row.icon className="h-4 w-4 text-muted-foreground shrink-0" />
                  <div className="min-w-0">
                    <p className="text-xs font-semibold">{row.label}</p>
                    <p className="text-[0.625rem] text-muted-foreground truncate">{row.detail}</p>
                  </div>
                </div>
                <ChevronRight className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
              </button>
            ))}
          </div>
        </section>
      </div>

      <Dialog open={!!infoSheet} onOpenChange={(open) => !open && setInfoSheet(null)}>
        <DialogContent className="max-w-md rounded-2xl">
          <DialogHeader>
            <DialogTitle className="text-sm">{infoSheet?.title}</DialogTitle>
          </DialogHeader>
          {infoSheet?.body}
        </DialogContent>
      </Dialog>

      {/* Sticky Bottom Research & Portfolio Bar — Moomoo Mobile style (Research & Tracking only, no trading) */}
      <div
        className={`fixed left-0 right-0 bottom-0 z-30 border-t border-border/60 bg-background/95 backdrop-blur-xl transition-transform duration-300 ease-out ${ctaVisible ? "translate-y-0" : "translate-y-full"}`}
        style={{ paddingBottom: "max(env(safe-area-inset-bottom, 0px), 8px)" }}
      >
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
