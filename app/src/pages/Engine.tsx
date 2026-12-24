import { RollingNumber } from "@/components/shared/RollingNumber";
import {PortfolioLiquidity} from '@/components/engine/PortfolioLiquidity';
import {InstitutionalWorkbench} from '@/components/engine/InstitutionalWorkbench';
import { EvidenceImportLab } from '@/components/engine/EvidenceImportLab';
import { InvestmentCoverage } from '@/components/engine/InvestmentCoverage';
import { InvestmentResearch } from '@/components/engine/InvestmentResearch';
import {RiskIntelligence} from '@/components/engine/RiskIntelligence';
import { EngineCompanyHero, EngineHeadlineMetrics } from "@/components/engine/EngineCompanyHero";
import { EngineNewsDesk } from "@/components/engine/EngineNewsDesk";
import {
  EngineInsights,
  EnginePreferencesPanel,
  EngineMonitoringPanel,
  EnginePortfolioPanel,
  EnginePeersPanel,
} from "@/components/engine/EngineWorkspace";
import { useEnginePreferences } from "@/hooks/useEnginePreferences";
import { engineWorkspaceApi } from "@/api/engineWorkspaceApi";
import { ResearchJournal } from "@/components/engine/ResearchJournal";
import { mediaStoryUrl } from "@/lib/mediaRoute";
import { useStickyHeights } from "@/hooks/useStickyHeights";
import { useState, useEffect, useRef, useMemo } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Bell, ChevronDown, Compass, RefreshCw, Search, X, Zap } from "lucide-react";
import { NewUserGuideSheet } from "@/components/shared/NewUserGuideSheet";
import { ContinuaScoreCard } from "@/components/stock/ContinuaScore";
import type { ContinuaScores } from "@/components/stock/ContinuaScore";
import { useResearch } from "@/hooks/useResearch";
import type { EngineBundle } from "@/api/engineApi";
import { ContinuaApiError } from '@/api/client';
import { useAuth } from "@/hooks/useAuth";
import { useProfile } from "@/hooks/useProfile";
import { useExchange } from "@/hooks/useExchange";
import { useInstruments } from "@/hooks/useInstruments";
import { useLiveQuotes } from "@/hooks/useLiveQuotes";
import { navigateBack } from "@/lib/navigation";
import { TechnicalsTab } from "@/components/stock/tabs/TechnicalsTab";
import { StockAlertDialog } from "@/components/alerts/StockAlertDialog";
import { EngineForecastDesk, EngineReportsDesk, BriefingDecisionDesk, EvidenceLedger, ValuationSensitivityDesk, OwnershipAuditDesk, TechnicalResearchDesk, ScenarioWorkbench } from "@/components/engine/EngineResearchTools";
import { ValuationPreview } from "@/components/stock/FundamentalResearch";
import { premiumEngineTools, canUseEngineTool } from "@/lib/subscription";
import { useEngineBundle, prefetchEngineBundle } from '@/hooks/useEngineBundle';
import { ToolHelp } from "@/components/shared/ToolHelp";
import { EngineRiskLab } from "@/components/engine/EngineRiskLab";
import { CompanyEvidenceDesk } from "@/components/engine/CompanyEvidenceDesk";
import {EngineReliabilityDesk} from '@/components/engine/EngineReliabilityDesk';
import {EarningsSensitivityLab} from '@/components/engine/EarningsSensitivityLab';
import {AdvancedResearchLab} from '@/components/engine/AdvancedResearchLab';
import {ForecastNotebook} from '@/components/engine/ForecastNotebook';
import {LearningResearchDesk} from '@/components/engine/LearningResearchDesk';
import {FinancialVersionDesk} from '@/components/engine/FinancialVersionDesk';
import { MoomooTechnicalsStudio, MyLangFormulaStudio } from "@/components/engine/MoomooTechnicalsStudio";
import { MoomooChipCapitalDesk } from "@/components/engine/MoomooChipCapitalDesk";
import { MoomooF10Desk } from "@/components/engine/MoomooF10Desk";
import { MoomooMarketMonitorDesk, StockNotesCard } from "@/components/engine/MoomooMarketMonitorDesk";
import { MoomooStrategyBuilder } from "@/components/engine/MoomooStrategyBuilder";
import { openGlobalCommandPalette } from "@/components/shared/GlobalCommandPalette";

const QUICK_NSE_TICKERS = ["SCOM", "EQTY", "KCB", "COOP", "NCBA", "EABL", "ABSA", "SCBK", "BAT"];

const tools = [
  "Briefing",
  "F10 Deep",
  "Forecast",
  "News",
  "Earnings & Reports",
  "Valuation",
  "Ownership",
  "Technicals",
  "Chips & Flow",
  "MyLang Studio",
  "Strategy Lab",
  "Market Monitor",
  "Scenario lab",
  "Risk lab",
  "Risk Intelligence",
  "Peers",
  "Portfolio",
  "Events",
  "Macro",
  "Factors",
  "Optimization",
  "Backtesting",
  "Monte Carlo",
  "Liquidity",
  "Exposure Graph",
  "Research case",
  "Monitoring",
  "Preferences",
  "Evidence",
  "Journal",
  "Research questions",
] as const;
type Tool = (typeof tools)[number];
const groups: { name: string; tools: Tool[] }[] = [
  {
    name: "Company",
    tools: [
      "Briefing",
      "F10 Deep",
      "Forecast",
      "News",
      "Earnings & Reports",
      "Valuation",
      "Ownership",
      "Events",
      "Liquidity",
      "Research case",
    ],
  },
  {
    name: "Analysis",
    tools: [
      "Technicals",
      "Chips & Flow",
      "MyLang Studio",
      "Strategy Lab",
      "Market Monitor",
      "Backtesting",
      "Evidence",
      "Scenario lab",
      "Risk lab",
      "Risk Intelligence",
      "Peers",
      "Macro",
      "Factors",
      "Optimization",
      "Monte Carlo",
      "Exposure Graph",
    ],
  },
  {
    name: "My workspace",
    tools: ["Portfolio", "Monitoring", "Journal", "Research questions", "Preferences"],
  },
];
const toolHelp: Record<Tool, string> = {
  "F10 Deep": "DuPont 3/5-factor ROE decomposition, operational efficiency, 5-year historical valuation bands, and moat health.",
  "Chips & Flow": "Holder cost distribution, profit ratio, 70%/90% concentration bands, and 4-tier order-size capital inflows.",
  "MyLang Studio": "Write and execute custom technical indicator formulas against recorded NSE bars.",
  "Strategy Lab": "Visual condition-card algo strategy builder with stop-loss, take-profit, NSE fees, equity curve, and trade ledger.",
  "Market Monitor": "Live exchange breadth (ADD/ADR), session price/volume anomalies, quant signal scanner, and screener presets.",
  "Monte Carlo": "Simulate source-backed owned portfolio paths, tail losses and explicit stress assumptions.",
  Liquidity: "Inspect reported trading activity, missing observations and hypothetical position capacity.",
  "Exposure Graph": "Explore dated verified relationships separately from hypothetical shock propagation.",
  "Research case": "Connect canonical evidence, contradictory facts, private thesis notes and explicit scenarios.",
  Forecast: "Explore estimates, growth diagnostics, model research and price sensitivity. Separate evidence from assumptions.",
  Briefing: "Start with the reported facts, then open the supporting evidence or risks that matter to you.",
  News: "Read dated issuer stories and check the original publisher before acting.",
  "Earnings & Reports": "Inspect reported results, cash conversion and statements. Forward estimates are in Forecast.",
  Valuation: "Compare model assumptions, not just the headline value. Missing inputs are shown explicitly.",
  Ownership: "Explore disclosed shareholders. These snapshots are not a record of buying or selling.",
  Evidence: "Review changes, source coverage and gaps before drawing a conclusion.",
  Technicals: "Explore price history and signals, then set an alert for a level you want to follow.",
  "Scenario lab": "Change assumptions to explore outcomes. Scenarios are not forecasts or guarantees.",
  "Risk lab": "Test portfolio shocks, bond cash flows and futures exposure. See the assumptions and limits beside each result.",
  "Risk Intelligence": "Inspect portfolio risk drivers, correlations, stress scenarios and manual reallocation with dated evidence.",
  Peers: "Choose a peer and a specific metric to compare on a like-for-like basis.",
  Portfolio: "Review holdings, allocation and observed income together, with coverage limits visible.",
  Monitoring: "Track a research question, inspect check results and review triggered alerts.",
  Journal: "Record your thesis, evidence and next review so you can revisit your decisions.",
  Events: "Inspect verified announcements, corporate action dates and original evidence.",
  Macro: "Compare released economic observations and their vintage dates.",
  Factors: "Inspect sourced company descriptors and aligned return-factor models.",
  Optimization: "Compare constrained hypothetical allocations without changing holdings.",
  Backtesting: "Replay a dated historical basket with explicit action coverage and costs.",
  Preferences: "Set your research focus and notification preferences.",
  'Research questions':'Record private probabilities, fixed resolution rules and evidence. Review calibration without betting, rewards or rankings.',
};
function toolFromParam(value: string | null): Tool {
  if (value === "Ask Engine") return "Briefing";
  if (value === "Focus") return "Forecast";
  if (value === "Earnings & forecasts") return "Earnings & Reports";
  return tools.includes(value as Tool) ? (value as Tool) : "Briefing";
}
const money = (value: number | null | undefined, currency: string) =>
  value == null || !Number.isFinite(Number(value))
    ? "—"
    : `${currency} ${Number(value).toLocaleString(undefined, { maximumFractionDigits: 2 })}`;

export default function Engine() {
  const navigate = useNavigate();
  const stickyRef = useStickyHeights();
  const [params, setParams] = useSearchParams();
  const { user } = useAuth();
  const { profile, loading: profileLoading, error: profileError, refetch: retryProfile } = useProfile();
  const { exchange, exchangeMeta } = useExchange();
  const { instruments } = useInstruments();
  const symbol = (
    params.get("symbol") ||
    instruments[0]?.symbol ||
    "KCB"
  ).toUpperCase();
  const [goalDraft, setGoalDraft] = useState<{ base: string; value: string } | null>(null);
  const [toolSearch, setToolSearch] = useState("");
  const [toolFinderOpen, setToolFinderOpen] = useState(false);
  const [tickerPickerOpen, setTickerPickerOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [tickerQuery, setTickerQuery] = useState("");
  const tickerPickerRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!tickerPickerOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (tickerPickerRef.current && !tickerPickerRef.current.contains(e.target as Node)) {
        setTickerPickerOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, [tickerPickerOpen]);
  const allInstrumentSymbols = useMemo(
    () => (instruments.length ? instruments.map((item) => item.symbol) : QUICK_NSE_TICKERS),
    [instruments],
  );
  const { quotes: engineQuotes } = useLiveQuotes(
    tickerPickerOpen ? allInstrumentSymbols : [symbol],
    exchange,
  );
  const filteredInstruments = useMemo(() => {
    const q = tickerQuery.trim().toLowerCase();
    const list = instruments.length
      ? instruments.map((item) => ({
          symbol: item.symbol,
          name: item.companyName || item.symbol,
          sector: item.sector ?? null,
        }))
      : QUICK_NSE_TICKERS.map((tk) => ({ symbol: tk, name: tk, sector: null as string | null }));
    if (!q) return list.slice(0, 65);
    return list.filter(
      (item) =>
        item.symbol.toLowerCase().includes(q) ||
        item.name.toLowerCase().includes(q) ||
        (item.sector || "").toLowerCase().includes(q),
    );
  }, [instruments, tickerQuery]);
  const activeInstrument = useMemo(() => {
    const found = instruments.find((item) => item.symbol === symbol);
    const q = engineQuotes[symbol];
    return {
      symbol,
      name: found?.companyName ?? null,
      price: q?.lastPrice ?? null,
      changePercent: q?.changePercent ?? null,
    };
  }, [instruments, symbol, engineQuotes]);
  const tool = toolFromParam(params.get("tool"));
  const { research: symbolResearch } = useResearch(symbol);
  const symbolScores: ContinuaScores =
    symbolResearch?.score?.inputs?.methodologyVersion === "continua-c-score-v2"
      ? {
          value: symbolResearch.score.afriValue ?? null,
          growth: symbolResearch.score.afriGrowth ?? null,
          health: symbolResearch.score.afriHealth ?? null,
          dividend: symbolResearch.score.afriIncome ?? null,
          risk: symbolResearch.score.afriRisk ?? null,
          position: symbolResearch.score.afriMomentum ?? null,
          quality: symbolResearch.score.afriQuality ?? null,
          overall: symbolResearch.score.afriScore ?? null,
          evidence: symbolResearch.score.inputs,
        }
      : {
          value: null,
          growth: null,
          health: null,
          dividend: null,
          risk: null,
          position: null,
          quality: null,
          overall: null,
        };
  const rememberedTools = useRef<Record<string, Tool>>({});
  const group = groups.find((item) => item.tools.includes(tool))!;
  useEffect(() => { rememberedTools.current[group.name] = tool; }, [group.name, tool]);
  const setTool = (next: Tool) =>
    setParams(
      (current) => {
        const updated = new URLSearchParams(current);
        updated.set("tool", next);
        return updated;
      },
      { replace: true },
    );
  const [alertsOpen, setAlertsOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const queryClient = useQueryClient();
  const refreshAnalysis = async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      await queryClient.invalidateQueries({
        queryKey: ["continua"],
        refetchType: "active",
      });
    } finally {
      setRefreshing(false);
    }
  };
  const subscriptionNotExpired =
    !profile?.subscription_expires_at ||
    Number.isNaN(Date.parse(profile.subscription_expires_at)) ||
    Date.parse(profile.subscription_expires_at) > Date.now();
  const effectivePlan = subscriptionNotExpired ? profile?.subscription_plan : null;
  const paid = ["premium", "premium_plus"].includes(effectivePlan ?? "");
  const fullEngine = effectivePlan === "premium_plus";
  const toolAllowed = canUseEngineTool(effectivePlan, tool);
  const query = useEngineBundle(symbol,exchange,toolAllowed&&group.name!=='My workspace'&&tool!=='Risk lab'&&tool!=='Risk Intelligence'&&!['Macro','Factors','Optimization','Backtesting','Events','Monte Carlo','Liquidity','Exposure Graph','Research case','Market Monitor','Strategy Lab'].includes(tool),tool==='News');
  const data = query.data;
  const {
    settings: researchPreferences,
    save: savePreferences,
    query: preferencesQuery,
  } = useEnginePreferences();
  const goal =
    goalDraft && goalDraft.base === researchPreferences.goal
      ? goalDraft.value
      : researchPreferences.goal;
  const setGoal = (value: string) =>
    setGoalDraft({ base: researchPreferences.goal, value });
  const lastVisit = useRef("");
  useEffect(() => {
    const key = user?.id + ":" + exchange + ":" + symbol;
    if (
      fullEngine &&
      researchPreferences.learnInterests &&
      lastVisit.current !== key
    ) {
      lastVisit.current = key;
      void engineWorkspaceApi.visit(symbol, exchange).then(()=>queryClient.invalidateQueries({queryKey:['continua','engine-recommendations',user?.id]})).catch(() => {});
    }
  }, [fullEngine, user?.id, exchange, symbol, researchPreferences.learnInterests, queryClient]);
  return (
    <div
      ref={stickyRef}
      className="engine-workspace engine-workbench page-canvas min-h-screen bg-background pb-24"
    >
      <header
        data-sticky-header
        className="sticky top-0 z-30 border-b border-border/70 bg-background/95 backdrop-blur-xl"
      >
        <div className="mx-auto flex max-w-5xl items-center gap-2 px-4 py-2.5">
          <button
            type="button"
            aria-label="Back"
            onClick={() => navigateBack(navigate, "/")}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full hover:bg-muted/60 transition-colors"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
          <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-primary/15 text-primary">
            <Zap className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <h1 className="text-sm font-extrabold tracking-tight leading-tight">Continua Engine</h1>
            <p className="text-[0.625rem] font-medium text-muted-foreground truncate">
              {symbol} · {exchangeMeta.code} · {tool}
            </p>
          </div>
          <div className="ml-auto flex items-center gap-1.5">
            <button
              type="button"
              aria-label="Open visual guide"
              onClick={() => setGuideOpen(true)}
              className="inline-flex items-center gap-1 h-8 rounded-full border border-border/70 bg-card px-2.5 text-[0.6875rem] font-semibold text-primary hover:border-border transition-colors"
            >
              <Compass className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Guide</span>
            </button>
            <button
              type="button"
              aria-label="Quick search (⌘K)"
              onClick={() => openGlobalCommandPalette()}
              className="hidden sm:inline-flex items-center gap-1.5 h-8 rounded-full border border-border/70 bg-muted/40 px-2.5 text-[0.6875rem] font-medium text-muted-foreground hover:text-foreground hover:border-primary/50 transition-colors"
            >
              <Search className="h-3.5 w-3.5" />
              <span>Search</span>
              <kbd className="rounded bg-background/80 px-1 text-[0.625rem] font-mono">⌘K</kbd>
            </button>
            {paid && (
              <>
                <button
                  type="button"
                  aria-label="Find an Engine tool"
                  onClick={() => setToolFinderOpen((v) => !v)}
                  className={`inline-flex h-8 w-8 items-center justify-center rounded-full transition-colors ${toolFinderOpen ? "bg-primary text-primary-foreground" : "bg-muted/50 text-muted-foreground hover:text-foreground"}`}
                >
                  {toolFinderOpen ? <X className="h-4 w-4" /> : <Search className="h-4 w-4" />}
                </button>
                <button
                  type="button"
                  aria-label="Create price alert"
                  onClick={() => setAlertsOpen(true)}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-muted/50 text-muted-foreground hover:text-foreground transition-colors"
                >
                  <Bell className="h-4 w-4" />
                </button>
              </>
            )}
            <span className="rounded-full bg-primary/12 px-2.5 py-1 text-[0.625rem] font-bold text-primary">
              {fullEngine ? "Plus" : paid ? "Premium" : "Free"}
            </span>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-4">

        <section className={paid ? "hidden" : "border-b border-border/70 py-5"}>
          {paid ? (
            <>
              <h2 className="text-xl font-semibold tracking-tight">
                Your research workspace
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Company evidence. Portfolio insight. Your perspective.
              </p>
            </>
          ) : (
            <>
              <p className="text-xs font-semibold uppercase tracking-widest text-primary">
                Research, connected
              </p>
              <h2 className="mt-2 text-3xl font-semibold tracking-tight">
                A clearer view of your investments.
              </h2>
              <p className="mt-3 max-w-lg text-sm leading-relaxed text-muted-foreground">
                Understand the company. Examine the evidence. Keep track of what
                matters to you.
              </p>
            </>
          )}
        </section>
        {profileLoading ? (
          <p role="status" className="py-10 text-sm text-muted-foreground">
            Checking membership…
          </p>
        ) : user && !profile && profileError ? (
          <section className="py-6"><p>Your account could not be loaded. Your subscription has not been changed.</p><button className="mt-3 text-primary" onClick={()=>void retryProfile()}>Retry account connection</button></section>
        ) : !paid && !["Macro","Events","Liquidity"].includes(tool) ? (
          <section className="py-6 space-y-5"><div className="flex flex-wrap gap-3"><Link className="text-primary font-semibold" to="/engine?tool=Macro">Free macro overview →</Link><Link className="text-primary font-semibold" to="/engine?tool=Events">Free event calendar →</Link><Link className="text-primary font-semibold" to="/engine?tool=Liquidity">Free liquidity check →</Link></div>
            <h3 className="text-lg font-semibold">
              Full Engine is included with Premium Plus
            </h3>
            <div className="divide-y divide-border/70">
              {[
                [
                  "Fundamental Engine",
                  "Calculated company briefings, earnings, forecasts, model valuations and disclosed shareholders.",
                ],
                [
                  "Technical Engine",
                  "Indicators, daily volume profiles, historical signal backtesting and custom alerts.",
                ],
                [
                  "Scenario lab",
                  "Explore revenue and profit growth assumptions using company filings.",
                ],
              ].map(([title, detail]) => (
                <div key={title} className="py-4">
                  <h4 className="font-semibold">{title}</h4>
                  <p className="mt-1 text-sm text-muted-foreground">{detail}</p>
                </div>
              ))}
            </div>
            <Link
              to="/upgrade"
              className="inline-block rounded-full bg-foreground px-5 py-3 text-sm font-semibold text-background"
            >
              Unlock Continua Engine
            </Link>
            <p className="text-xs text-muted-foreground">
              Your free Fundamentals allowance remains available on stock pages.
            </p>
          </section>
        ) : (
          <>
            {!fullEngine && <p className="py-4 text-sm text-muted-foreground">Premium includes all company research and the Evidence ledger. Premium Plus adds technical analysis, scenario labs, peer comparisons and personal workspace tools.</p>}
            <section className="space-y-2.5 border-b border-border/70 py-3">
              <div className="flex items-center justify-between gap-2">
                <div ref={tickerPickerRef} className="relative">
                  <button
                    type="button"
                    aria-label="Engine stock"
                    aria-expanded={tickerPickerOpen}
                    onClick={() => {
                      setTickerPickerOpen((prev) => !prev);
                      setTickerQuery("");
                    }}
                    className="inline-flex items-center gap-2 rounded-xl border border-border/80 bg-card px-3 py-1.5 text-xs hover:border-primary/60 transition-colors"
                  >
                    <span className="text-[0.625rem] font-semibold uppercase tracking-wider text-muted-foreground">
                      {exchangeMeta.code}
                    </span>
                    <span className="font-mono font-bold text-primary">{symbol}</span>
                    {activeInstrument?.name && (
                      <span className="hidden sm:inline max-w-[160px] truncate text-foreground font-medium">
                        {activeInstrument.name}
                      </span>
                    )}
                    {typeof activeInstrument?.price === "number" && Number.isFinite(activeInstrument.price) && (
                      <span className="tabular font-semibold text-foreground">
                        {activeInstrument.price.toFixed(2)}
                      </span>
                    )}
                    {typeof activeInstrument?.changePercent === "number" && Number.isFinite(activeInstrument.changePercent) && (
                      <span
                        className={`tabular font-semibold text-[0.6875rem] ${
                          activeInstrument.changePercent > 0
                            ? "text-bull"
                            : activeInstrument.changePercent < 0
                              ? "text-bear"
                              : "text-muted-foreground"
                        }`}
                      >
                        {activeInstrument.changePercent > 0 ? "+" : ""}
                        {activeInstrument.changePercent.toFixed(2)}%
                      </span>
                    )}
                    <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />
                  </button>
                  {tickerPickerOpen && (
                    <div className="absolute left-0 top-full z-40 mt-1.5 w-72 sm:w-80 rounded-xl border border-border bg-popover p-2 animate-fade-in">
                      <div className="relative mb-2">
                        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                        <input
                          type="search"
                          autoFocus
                          value={tickerQuery}
                          onChange={(e) => setTickerQuery(e.target.value)}
                          placeholder="Search NSE ticker or company…"
                          aria-label="Search NSE ticker"
                          className="h-8 w-full rounded-lg border border-border bg-background pl-8 pr-2.5 text-xs text-foreground"
                        />
                      </div>
                      <div className="max-h-64 overflow-y-auto divide-y divide-border/40">
                        {filteredInstruments.length === 0 ? (
                          <p className="py-4 text-center text-xs text-muted-foreground">
                            No matching NSE ticker.
                          </p>
                        ) : (
                          filteredInstruments.map((item) => {
                            const q = engineQuotes[item.symbol];
                            const pct = q?.changePercent;
                            const hasPct = typeof pct === "number" && Number.isFinite(pct);
                            return (
                              <button
                                key={item.symbol}
                                type="button"
                                onPointerEnter={() => prefetchEngineBundle(queryClient, { owner: user?.id, plan: profile?.subscription_plan, exchange, symbol: item.symbol })}
                                onClick={() => {
                                  const next = new URLSearchParams(params);
                                  next.set("symbol", item.symbol);
                                  setParams(next);
                                  setTickerPickerOpen(false);
                                }}
                                className={`flex w-full items-center justify-between gap-2 px-2 py-2 text-left text-xs transition-colors hover:bg-muted/50 rounded-md ${
                                  item.symbol === symbol ? "bg-primary/10" : ""
                                }`}
                              >
                                <div className="min-w-0">
                                  <span className="font-mono font-bold text-primary">{item.symbol}</span>
                                  <p className="truncate text-[0.6875rem] text-muted-foreground">{item.name}</p>
                                </div>
                                <div className="shrink-0 text-right tabular">
                                  {typeof q?.lastPrice === "number" && Number.isFinite(q.lastPrice) ? (
                                    <p className="font-semibold text-foreground">{q.lastPrice.toFixed(2)}</p>
                                  ) : null}
                                  {hasPct ? (
                                    <p className={`text-[0.65rem] font-semibold ${pct > 0 ? "text-bull" : pct < 0 ? "text-bear" : "text-muted-foreground"}`}>
                                      {pct > 0 ? "+" : ""}
                                      {pct.toFixed(2)}%
                                    </p>
                                  ) : null}
                                </div>
                              </button>
                            );
                          })
                        )}
                      </div>
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  aria-label="Refresh Engine analysis"
                  onClick={() => void refreshAnalysis()}
                  disabled={refreshing || query.isFetching}
                  className="inline-flex items-center gap-1.5 rounded-full bg-muted/50 px-3 py-1.5 text-xs font-semibold hover:bg-primary/15 hover:text-primary transition-colors"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${refreshing || query.isFetching ? "animate-spin text-primary" : ""}`}
                  />
                  <span>Refresh</span>
                </button>
              </div>
              <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-hide pb-0.5" aria-label="Quick NSE tickers">
                {QUICK_NSE_TICKERS.map((tk) => (
                  <button
                    key={tk}
                    type="button"
                    onPointerEnter={() => prefetchEngineBundle(queryClient, { owner: user?.id, plan: profile?.subscription_plan, exchange, symbol: tk })}
                    onFocus={() => prefetchEngineBundle(queryClient, { owner: user?.id, plan: profile?.subscription_plan, exchange, symbol: tk })}
                    onClick={() => {
                      const next = new URLSearchParams(params);
                      next.set("symbol", tk);
                      setParams(next);
                    }}
                    className={`shrink-0 rounded-full px-2.5 py-1 text-[0.6875rem] font-semibold transition-colors ${
                      symbol === tk
                        ? "bg-primary text-primary-foreground"
                        : "bg-muted/45 text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {tk}
                  </button>
                ))}
              </div>
            </section>
            <nav
              data-sticky-nav
              style={{ top: "var(--sticky-header-height, 64px)" }}
              className="sticky z-20 -mx-4 border-b border-border/70 bg-background/95 px-4 backdrop-blur-xl"
              aria-label="Engine navigation"
            >
              <div className="flex gap-5 overflow-x-auto scrollbar-hide" aria-label="Engine sections">
                {groups.map((item) => (
                  <button
                    key={item.name}
                    type="button"
                    aria-pressed={group.name === item.name}
                    onClick={() => setTool(rememberedTools.current[item.name] ?? item.tools[0])}
                    className={`min-h-10 shrink-0 whitespace-nowrap border-b-2 text-xs font-bold tracking-tight transition-colors ${group.name === item.name ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"}`}
                  >
                    {item.name}
                  </button>
                ))}
              </div>
              <div
                className="engine-tool-tabs flex gap-1.5 overflow-x-auto py-2.5 scrollbar-hide"
                role="tablist"
                aria-label="Engine tools"
              >
                {group.tools.map((item) => (
                  <button
                    key={item}
                    type="button"
                    role="tab"
                    aria-label={`${item}${!fullEngine && !premiumEngineTools.includes(item) ? ' · Plus' : ''}`}
                    aria-selected={tool === item}
                    tabIndex={tool === item ? 0 : -1}
                    onKeyDown={event => {
                      const list=group.tools; const current=list.indexOf(item);
                      const next=event.key==='ArrowRight'?(current+1)%list.length:event.key==='ArrowLeft'?(current-1+list.length)%list.length:event.key==='Home'?0:event.key==='End'?list.length-1:-1;
                      if(next<0)return; event.preventDefault(); setTool(list[next]);
                      (event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next])?.focus();
                    }}
                    onClick={(event) => {
                      setTool(item);
                      event.currentTarget.scrollIntoView({ block: "nearest", inline: "nearest" });
                    }}
                    className={`h-8 shrink-0 rounded-full px-3.5 text-xs font-semibold transition-colors ${tool === item ? "bg-primary text-primary-foreground" : "bg-muted/45 text-muted-foreground hover:bg-muted hover:text-foreground"}`}
                  >
                    {item}
                    {!fullEngine && !premiumEngineTools.includes(item) && <span className="ml-1.5 text-[0.65rem] opacity-80">· Plus</span>}
                  </button>
                ))}
              </div>
            </nav>
            {toolFinderOpen && (
              <section className="my-3 rounded-2xl border border-border/70 bg-card p-3.5 space-y-3 animate-fade-in" aria-label="Research shortcuts">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                  <input
                    aria-label="Find an Engine tool"
                    type="search"
                    value={toolSearch}
                    onChange={(e) => setToolSearch(e.target.value)}
                    placeholder="Jump to any Engine desk (F10, Technicals, Valuation, Chips, Risk…)"
                    className="w-full rounded-xl border border-border bg-background py-2 pl-9 pr-3 text-sm text-foreground"
                  />
                </div>
                {toolSearch.trim() ? (
                  <div className="flex flex-wrap gap-1.5">
                    {tools
                      .filter((t) => `${t} ${toolHelp[t]}`.toLowerCase().includes(toolSearch.trim().toLowerCase()))
                      .map((t) => (
                        <button
                          key={t}
                          type="button"
                          className="rounded-full border border-border bg-muted/40 px-3 py-1.5 text-xs font-semibold hover:border-primary hover:text-primary"
                          onClick={() => {
                            setTool(t);
                            setToolSearch("");
                            setToolFinderOpen(false);
                          }}
                        >
                          {t}
                          {!canUseEngineTool(effectivePlan, t) ? " · Plus" : ""}
                        </button>
                      ))}
                    {!tools.some((t) => `${t} ${toolHelp[t]}`.toLowerCase().includes(toolSearch.trim().toLowerCase())) && (
                      <p className="text-xs text-muted-foreground">No matching tool. Try “F10”, “Valuation”, “Technicals”, “Strategy Lab” or “Risk”.</p>
                    )}
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-1.5 text-xs">
                    {[
                      ["Check Evidence", "Evidence"],
                      ["F10 & Moat", "F10 Deep"],
                      ["Technicals & Signals", "Technicals"],
                      ["Strategy Lab (Algo)", "Strategy Lab"],
                      ["Cost & Money Flow", "Chips & Flow"],
                      ["Market Radar", "Market Monitor"],
                    ].map(([label, target]) => (
                      <button
                        key={target}
                        type="button"
                        className="rounded-full border border-border/80 bg-muted/30 px-3 py-1.5 font-semibold hover:border-primary hover:text-primary"
                        onClick={() => {
                          setTool(target as Tool);
                          setToolFinderOpen(false);
                        }}
                      >
                        {label} →{!canUseEngineTool(effectivePlan, target) ? " Plus" : ""}
                      </button>
                    ))}
                  </div>
                )}
              </section>
            )}
            {!toolAllowed ? <section className="py-6 space-y-3"><h3 className="text-lg font-semibold">{tool} is included with Premium Plus</h3><p className="text-sm text-muted-foreground">Your Premium company research and all expanded Fundamentals Forecast details remain available.</p><Link to="/upgrade" className="text-primary font-semibold">Explore Premium Plus →</Link></section> : group.name === "My workspace" || (tool==='Risk lab'||tool==='Risk Intelligence'||['Macro','Factors','Optimization','Backtesting','Events','Monte Carlo','Liquidity','Exposure Graph','Research case','Market Monitor','Strategy Lab'].includes(tool)) ? null : query.isLoading ? (
              <div role="status" aria-busy="true" className="py-5 space-y-4">
                <p className="text-xs font-medium text-muted-foreground">Preparing {symbol} analysis…</p>
                <div className="rounded-2xl border border-border/60 bg-card p-4 space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <div className="space-y-1.5 flex-1">
                      <div className="h-3.5 w-28 rounded bg-muted animate-pulse" />
                      <div className="h-6 w-44 rounded bg-muted animate-pulse" />
                    </div>
                    <div className="h-10 w-24 rounded-xl bg-muted animate-pulse" />
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-1">
                    {[0, 1, 2, 3].map((k) => (
                      <div key={k} className="rounded-xl border border-border/50 bg-background p-3 space-y-1.5">
                        <div className="h-2.5 w-14 rounded bg-muted animate-pulse" />
                        <div className="h-4 w-20 rounded bg-muted animate-pulse" />
                      </div>
                    ))}
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {[0, 1].map((k) => (
                    <div key={k} className="rounded-2xl border border-border/60 bg-card p-4 space-y-2.5">
                      <div className="h-3.5 w-32 rounded bg-muted animate-pulse" />
                      <div className="h-3 w-full rounded bg-muted/80 animate-pulse" />
                      <div className="h-3 w-5/6 rounded bg-muted/80 animate-pulse" />
                      <div className="h-3 w-2/3 rounded bg-muted/80 animate-pulse" />
                    </div>
                  ))}
                </div>
              </div>
            ) : query.isError && (!data || (query.error instanceof ContinuaApiError && [401,403].includes(query.error.status))) ? (
              <div className="py-8 space-y-3">
                <p role="alert" className="text-sm text-muted-foreground">
                  {query.error.message}
                </p>
                <button
                  className="text-sm font-semibold text-primary"
                  onClick={() => void query.refetch()}
                >
                  Retry analysis
                </button>
              </div>
            ) : (
              data && (
                <div key={`${exchange}:${symbol}`} className="py-6 space-y-6">
                  {tool==='Evidence'&&<EngineReliabilityDesk data={data} expanded onTool={target=>setTool(toolFromParam(target))}/>}
                  {tool==='Evidence'&&<><FinancialVersionDesk symbol={symbol}/>{fullEngine&&<><InvestmentCoverage/><InstitutionalWorkbench key={`models:${user?.id}:${profile?.subscription_plan}`} mode="Model evidence" symbol={symbol}/><EvidenceImportLab title="Industry statement extraction review" kinds={['financial-extension']}/></>}</>}
                  {query.isError&&<p role="status" className="text-sm text-muted-foreground">The background update could not connect. Showing your last saved research with its original date. <button className="text-primary" onClick={()=>void query.refetch()}>Retry update</button></p>}
                  <EngineCompanyHero data={data} sector={instruments.find(item=>item.symbol===symbol)?.sector} onAlert={() => setAlertsOpen(true)} />
                  {!!data.unavailable?.length && (
                    <p role="status" className="text-sm text-muted-foreground">
                      Some feeds could not be loaded:{" "}
                      {data.unavailable.join(", ")}. Available analysis is shown
                      below; refresh to retry.
                    </p>
                  )}
                  {tool === "Briefing" && (
                    <>
                      <label className="flex flex-wrap items-center justify-between gap-3 text-xs text-muted-foreground">
                        Research focus
                        <select
                          aria-label="Research goal"
                          value={goal}
                          disabled={
                            savePreferences.isPending ||
                            preferencesQuery.isLoading
                          }
                          onChange={(e) => {
                            setGoal(e.target.value);
                            if (preferencesQuery.data)
                              savePreferences.mutate({
                                ...researchPreferences,
                                goal: e.target.value,
                              });
                          }}
                          className="max-w-full rounded-full border border-border bg-background px-3 py-2 text-sm text-foreground"
                        >
                          {[
                            "Balanced",
                            "Income",
                            "Growth",
                            "Capital preservation",
                            "Short-term trading",
                          ].map((value) => (
                            <option key={value}>{value}</option>
                          ))}
                        </select>
                      </label>
                      {savePreferences.isError && (
                        <p
                          role="status"
                          className="text-xs text-muted-foreground"
                        >
                          Focus could not sync. Try again in Preferences.
                        </p>
                      )}
                      <div className="flex gap-2 overflow-x-auto border-y border-border/60 py-2.5 text-xs font-medium text-foreground scrollbar-hide" aria-label="Briefing next steps">
                        <button className="shrink-0 whitespace-nowrap rounded-full border border-border bg-background px-3 py-1 hover:bg-muted/60" onClick={() => setTool("Technicals")}>
                          Technical Sentiment &amp; Signals →
                        </button>
                        <button className="shrink-0 whitespace-nowrap rounded-full border border-border bg-background px-3 py-1 hover:bg-muted/60" onClick={() => setTool("Strategy Lab")}>
                          Visual Strategy Lab →
                        </button>
                        <button className="shrink-0 whitespace-nowrap rounded-full border border-border bg-background px-3 py-1 hover:bg-muted/60" onClick={() => setTool("F10 Deep")}>
                          DuPont &amp; Valuation Bands →
                        </button>
                        <button className="shrink-0 whitespace-nowrap rounded-full border border-border bg-background px-3 py-1 hover:bg-muted/60" onClick={() => setTool("Chips & Flow")}>
                          Cost &amp; Money Flow →
                        </button>
                        <button className="shrink-0 whitespace-nowrap rounded-full border border-border bg-background px-3 py-1 hover:bg-muted/60" onClick={() => setTool("Market Monitor")}>
                          Market Radar →
                        </button>
                        <button className="shrink-0 whitespace-nowrap rounded-full border border-border bg-background px-3 py-1 hover:bg-muted/60" onClick={() => setTool("Evidence")}>
                          What changed? →
                        </button>
                        <button className="shrink-0 whitespace-nowrap rounded-full border border-border bg-background px-3 py-1 hover:bg-muted/60" onClick={() => setTool("Journal")}>
                          Stock notes →
                        </button>
                      </div>
                      <ContinuaScoreCard scores={symbolScores} symbol={symbol} currency={data.currency} />
                      <Briefing data={data} goal={goal} />
                      <StockNotesCard symbol={symbol} />
                      <BriefingDecisionDesk key={symbol} data={data}/>
                    </>
                  )}
                  {tool === "Evidence" && (
                    <>
                      <EvidenceLedger key={symbol} data={data}/>
                      <CompanyEvidenceDesk data={data}/>
                      {data.quality ? (
                        <EngineInsights data={data} />
                      ) : (
                        <section>
                          <h3 className="text-lg font-semibold">
                            Evidence coverage
                          </h3>
                          <p className="mt-2 text-sm text-muted-foreground">
                            Detailed change comparisons are not available in
                            this response. Coverage:{" "}
                            <RollingNumber value={data.coverage.annualPeriods} /> annual periods,{" "}
                            <RollingNumber value={data.coverage.valuationModels} /> valuation models and{" "}
                            <RollingNumber value={data.coverage.analystEstimates} /> analyst estimates.
                          </p>
                        </section>
                      )}
                      {data.synthesis && (
                        <section className="space-y-3 border-t border-border pt-5">
                          <h3 className="text-lg font-semibold">
                            Connected research summary
                          </h3>
                          {[
                            ...data.synthesis.observations,
                            ...data.synthesis.checklist,
                          ].map((item, index) => (
                            <div key={index}>
                              <p className="text-xs font-semibold">
                                {item.topic}
                                {item.asOf ? ` · ${item.asOf}` : ""}
                              </p>
                              <p className="mt-1 text-sm text-muted-foreground">
                                {item.text}
                              </p>
                            </div>
                          ))}
                          <p className="text-xs text-muted-foreground">
                            {data.synthesis.methodology}
                          </p>
                        </section>
                      )}
                    </>
                  )}
                  {tool === "News" && <EngineNewsDesk key={symbol} data={data}/>}
                  {tool === "Forecast" && <><EngineForecastDesk key={symbol} symbol={symbol} currency={data.currency}/><InstitutionalWorkbench key={`forecast:${user?.id}:${profile?.subscription_plan}:${symbol}`} mode="Forecast" symbol={symbol}/></>}
                  {tool === "Earnings & Reports" && <><EngineReportsDesk key={symbol} data={data}/><CompanyEvidenceDesk data={data}/></>}
                  {tool === "Valuation" && (
                    <section className="space-y-4">
                      <ContinuaScoreCard scores={symbolScores} symbol={symbol} currency={data.currency} />
                      <div className="divide-y divide-border/70">
                      <ValuationPreview symbol={symbol} currency={data.currency} name={data.companyName} sector={instruments.find(item=>item.symbol===symbol)?.sector??""} price={Number(data.quote?.lastPrice??0)}/>
                      <ValuationSensitivityDesk key={symbol} data={data}/>
                      {data.valuation?.models.map((model) => (
                        <div key={model.model} className="py-4 space-y-2">
                          <div className="flex justify-between gap-3">
                            <h3 className="text-sm font-semibold">
                              {model.model}
                            </h3>
                            <span className="text-sm font-semibold">
                              <RollingNumber value={money(model.fairValue, data.currency)} />
                            </span>
                          </div>
                          <p className="text-xs text-muted-foreground">
                            <RollingNumber value={model.fairValue == null
                              ? model.unavailableReason
                              : `${Number(model.upsidePercent).toFixed(2)}% model-implied upside`} />
                          </p>
                          <p className="text-xs leading-relaxed text-muted-foreground">
                            {model.methodology}
                          </p>
                        </div>
                      )) ?? (
                        <p className="text-sm text-muted-foreground">
                          No usable valuation inputs yet.
                        </p>
                      )}
                      </div>
                    </section>
                  )}
                  {tool === "F10 Deep" && <MoomooF10Desk key={symbol} symbol={symbol} exchange={exchange} />}
                  {tool === "Chips & Flow" && <MoomooChipCapitalDesk key={symbol} symbol={symbol} exchange={exchange} currency={data.currency} />}
                  {tool === "MyLang Studio" && <MyLangFormulaStudio key={symbol} symbol={symbol} exchange={exchange} />}
                  {tool === "Ownership" && <OwnershipAuditDesk key={symbol} data={data}/>}
                  {tool === "Technicals" && (
                    <div className="space-y-6">
                      <MoomooTechnicalsStudio key={`studio:${symbol}`} symbol={symbol} exchange={exchange} currency={data.currency} />
                      <TechnicalsTab symbol={symbol} currency={data.currency} />
                      <TechnicalResearchDesk key={symbol} symbol={symbol}/>
                      <div className="flex flex-wrap gap-3">
                        <button
                          className="rounded-full bg-foreground px-4 py-2.5 text-sm font-semibold text-background"
                          onClick={() => setAlertsOpen(true)}
                        >
                          Create a custom alert
                        </button>
                        <button
                          type="button"
                          className="rounded-full border border-primary/50 px-4 py-2.5 text-sm font-semibold text-primary"
                          onClick={() => setTool("Strategy Lab")}
                        >
                          Backtest in Strategy Lab →
                        </button>
                        <button
                          type="button"
                          className="rounded-full border border-primary/50 px-4 py-2.5 text-sm font-semibold text-primary"
                          onClick={() => setTool("Chips & Flow")}
                        >
                          Open Cost &amp; Money Flow →
                        </button>
                        <button
                          type="button"
                          className="rounded-full border border-border px-4 py-2.5 text-sm font-semibold"
                          onClick={() => setTool("MyLang Studio")}
                        >
                          Open Formula Studio →
                        </button>
                      </div>
                    </div>
                  )}
                  {tool === "Scenario lab" && <><EarningsSensitivityLab key={`sensitivity:${symbol}`} symbol={symbol}/><ScenarioWorkbench key={symbol} symbol={symbol} currency={data.currency}/></>}
                  <div className="flex gap-4 border-t border-border/70 pt-4 text-xs font-semibold text-primary">
                    <Link to={`/stock/${encodeURIComponent(symbol)}`}>
                      Open stock Fundamentals →
                    </Link>
                    <Link to={`/compare?stock=${encodeURIComponent(symbol)}`}>
                      Compare peers →
                    </Link>
                  </div>
                </div>
              )
            )}
            {[
              "Strategy Lab",
              "Market Monitor",
              "Peers",
              "Portfolio",
              "Events",
              "Macro",
              "Factors",
              "Optimization",
              "Backtesting",
              "Monte Carlo",
              "Liquidity",
              "Exposure Graph",
              "Research case",
              "Monitoring",
              "Preferences",
              "Journal",
              "Risk lab",
              "Risk Intelligence",
              "Research questions",
            ].includes(tool) && toolAllowed && (
              <div className="py-5">
                {tool === "Strategy Lab" && (
                  <MoomooStrategyBuilder
                    key={`strategy:${exchange}:${symbol}`}
                    symbol={symbol}
                    exchange={exchange}
                    currency={exchangeMeta.currency}
                  />
                )}
                {tool === "Market Monitor" && (
                  <MoomooMarketMonitorDesk
                    symbol={symbol}
                    exchange={exchange}
                    onSelectSymbol={(sym) => {
                      const next = new URLSearchParams(params);
                      next.set("symbol", sym);
                      next.set("tool", fullEngine ? "Technicals" : "Briefing");
                      setParams(next);
                    }}
                  />
                )}
                {tool === "Risk Intelligence" && <RiskIntelligence exchange={exchange} stockSymbol={symbol}/>}
                {tool === "Risk lab" && <><EngineRiskLab /><div className="mt-8"><AdvancedResearchLab key={symbol} symbol={symbol}/></div></>}
                {tool === 'Research questions' && <ForecastNotebook key={`${user?.id}:${symbol}`} symbol={symbol}/>}
                {tool === "Journal" && (
                  <div className="space-y-6">
                    <StockNotesCard symbol={symbol} />
                    <ResearchJournal
                      account={user?.id ?? "guest"}
                      exchange={exchange}
                      symbol={symbol}
                    />
                  </div>
                )}
                {tool === "Peers" && (
                  <EnginePeersPanel symbol={symbol} exchange={exchange} />
                )}
                {tool === "Portfolio" && (
                  <><EnginePortfolioPanel exchange={exchange} /><PortfolioLiquidity/></>
                )}
                {['Monte Carlo','Liquidity','Exposure Graph','Research case'].includes(tool)&&<InstitutionalWorkbench key={`${user?.id}:${profile?.subscription_plan}:${symbol}:${tool}`} mode={tool as 'Monte Carlo'|'Liquidity'|'Exposure Graph'|'Research case'} symbol={symbol}/>}
                {['Macro','Factors','Optimization','Backtesting','Events'].includes(tool)&&<InvestmentResearch key={`${user?.id}:${symbol}:${tool}`} tool={tool} symbol={symbol}/>}
                {tool === "Monitoring" && (
                  <EngineMonitoringPanel symbol={symbol} exchange={exchange} />
                )}
                {tool === "Preferences" && <EnginePreferencesPanel />}
              </div>
            )}
          </>
        )}
        {fullEngine&&group.name==="My workspace"&&<details className="py-4 border-t border-border"><summary className="text-xs font-semibold text-muted-foreground">Suggested research for you</summary><LearningResearchDesk onTool={target=>setTool(toolFromParam(target))} onCompany={next=>setParams(current=>{const p=new URLSearchParams(current);p.set('symbol',next);p.set('tool','Evidence');return p;},{replace:true})}/></details>}
      </main>
      {paid && (
        <StockAlertDialog
          open={alertsOpen}
          onOpenChange={setAlertsOpen}
          symbol={symbol}
          currentPrice={data?.quote?.lastPrice ?? 0}
        />
      )}
      <NewUserGuideSheet open={guideOpen} onOpenChange={setGuideOpen} initialStep={1} />
    </div>
  );
}

function Briefing({ data, goal }: { data: EngineBundle; goal: string }) {
  const priority: Record<string, RegExp> = {
    Income: /dividend|margin|income/i,
    Growth: /revenue|EPS|increased/i,
    "Capital preservation": /debt|loss|margin/i,
    "Short-term trading": /EPS|income/i,
    Balanced: /./,
  };
  const facts = [...data.briefing.facts].sort(
    (a, b) => Number(priority[goal].test(b)) - Number(priority[goal].test(a)),
  );

  return (
    <section className="engine-briefing space-y-3">
      <EngineHeadlineMetrics data={data}/><details><summary className="text-xs font-semibold text-muted-foreground">Research coverage</summary><div className="engine-evidence-summary" aria-label="Research coverage">
        <div><span>Annual periods</span><strong><RollingNumber value={data.coverage.annualPeriods} /></strong></div>
        <div><span>Valuation models</span><strong><RollingNumber value={data.coverage.valuationModels} /></strong></div>
        <div><span>Earnings records</span><strong><RollingNumber value={data.coverage.earningsEvents} /></strong></div>
        <div><span>Analyst estimates</span><strong><RollingNumber value={data.coverage.analystEstimates} /></strong></div>
      </div>
      </details><div>
        <h3 className="text-lg font-semibold">Investment summary</h3>
        <p className="mt-1 text-xs text-primary">
          Evidence ordered for your {goal.toLowerCase()} research goal
        </p>
        <p className="mt-1 text-xs text-muted-foreground">
          {data.briefing.coverage}
        </p>
        <div className="mt-3 divide-y divide-border/70">
          {facts.map((fact) => (
            <p key={fact} className="py-3 text-sm leading-relaxed">
              {fact}
            </p>
          ))}
        </div>
        {!data.briefing.facts.length && (
          <p className="py-4 text-sm text-muted-foreground">
            There are not enough reported financial inputs for a company
            briefing yet.
          </p>
        )}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-xl border border-border/70 bg-card p-4 space-y-2">
          <div className="flex items-center justify-between">
            <h4 className="text-sm font-semibold text-foreground">Supporting evidence</h4>
            <span className="rounded-full bg-muted px-2 py-0.5 text-[0.625rem] font-semibold text-muted-foreground tabular-nums">
              <RollingNumber value={data.briefing.strengths.length} />
            </span>
          </div>
          {data.briefing.strengths.length ? (
            <ul className="space-y-1.5 text-xs leading-relaxed text-muted-foreground">
              {data.briefing.strengths.map((item) => (
                <li key={item} className="flex gap-1.5">
                  <span className="text-foreground">•</span>
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-muted-foreground">No additional signal from the available inputs.</p>
          )}
        </div>
        <div className="rounded-xl border border-border/70 bg-card p-4 space-y-2">
          <div className="flex items-center justify-between">
            <h4 className="text-sm font-semibold text-foreground">Risks to examine</h4>
            <span className="rounded-full bg-muted px-2 py-0.5 text-[0.625rem] font-semibold text-muted-foreground tabular-nums">
              <RollingNumber value={data.briefing.risks.length} />
            </span>
          </div>
          {data.briefing.risks.length ? (
            <ul className="space-y-1.5 text-xs leading-relaxed text-muted-foreground">
              {data.briefing.risks.map((item) => (
                <li key={item} className="flex gap-1.5">
                  <span className="text-foreground">•</span>
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-muted-foreground">No additional signal from the available inputs.</p>
          )}
        </div>
      </div>
      <details><summary>How this briefing was calculated</summary><p className="mt-1 text-sm text-muted-foreground">{data.briefing.methodology}</p></details>
    </section>
  );
}
