import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Circle,
  Clock,
  GraduationCap,
  Search,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { TopBar } from "@/components/shared/TopBar";
import { RollingNumber } from "@/components/shared/RollingNumber";
import { navigateBack } from "@/lib/navigation";

interface Lesson {
  id: string;
  title: string;
  duration: string;
  summary: string;
  takeaways: string[];
  body: string[];
}

interface Course {
  id: string;
  title: string;
  track: "basics" | "technical" | "fundamentals" | "dividends";
  level: "Beginner" | "Intermediate" | "Advanced";
  description: string;
  lessons: Lesson[];
}

interface GlossaryEntry {
  term: string;
  category: string;
  definition: string;
}

const COMPLETED_KEY = "continua.learn.completed.v1";

function readCompletedLessons(): string[] {
  try {
    const raw = localStorage.getItem(COMPLETED_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((x): x is string => typeof x === "string")
      : [];
  } catch {
    return [];
  }
}

function writeCompletedLessons(ids: string[]) {
  try {
    localStorage.setItem(COMPLETED_KEY, JSON.stringify(ids));
  } catch {
    /* ignore quota */
  }
}

const TRACKS = [
  { id: "all", label: "All Tracks" },
  { id: "basics", label: "NSE Basics" },
  { id: "technical", label: "Charts & Tech" },
  { id: "fundamentals", label: "Fundamentals" },
  { id: "dividends", label: "Dividends & Risk" },
] as const;

const COURSES: Course[] = [
  {
    id: "nse-foundations",
    title: "NSE Kenya Foundations",
    track: "basics",
    level: "Beginner",
    description:
      "How the Nairobi Securities Exchange operates, CDSC accounts, trading hours, and settlement rules.",
    lessons: [
      {
        id: "nse-cdsc-account",
        title: "Opening a CDSC Account & Choosing a Licensed Broker",
        duration: "4 min",
        summary: "What CDSC holds and how CMA-licensed stockbrokers execute orders.",
        takeaways: [
          "Your shares are held electronically in your name at the Central Depository & Settlement Corporation (CDSC).",
          "Only CMA-licensed stockbrokers or investment banks can route buy and sell orders to the NSE matching engine.",
          "Settlement on the NSE runs on a T+3 cycle — shares and cash finalize three business days after execution.",
        ],
        body: [
          "Before buying your first Kenyan equity, you open a CDSC account through any Capital Markets Authority (CMA) licensed stockbroker or investment bank. You will need your national ID or passport, KRA PIN, bank account details, and passport photos.",
          "Because the CDSC holds share ownership independently of your broker, your securities remain yours even if you switch brokers later by submitting a CDS transfer form.",
        ],
      },
      {
        id: "nse-hours-lots",
        title: "NSE Trading Hours, Odd Lots & Transaction Costs",
        duration: "5 min",
        summary: "Session timing in EAT, standard board lots, and brokerage fee tiers.",
        takeaways: [
          "Regular NSE equity trading runs Monday to Friday, 09:30 to 15:00 East Africa Time (EAT), excluding public holidays.",
          "The main board trades in lots of 100 shares; smaller quantities trade on the odd-lot board.",
          "Total round-trip brokerage, CMA, NSE, and CDSC statutory levies typically sit around ~2.1% each side for retail orders.",
        ],
        body: [
          "Knowing exact trading hours helps you interpret volume and price swings. Pre-open order matching takes place before 09:30 EAT, establishing opening prices based on overlapping bids and asks.",
          "Because statutory commissions apply on both entry and exit, frequent short-term churning erodes returns quickly on Kenyan equities. Factor full transaction fees into your break-even price before placing orders.",
        ],
      },
      {
        id: "nse-indices",
        title: "Reading NASI, NSE 20 & NSE 25 Indices",
        duration: "4 min",
        summary: "How Kenya's headline benchmarks weight market-cap leaders.",
        takeaways: [
          "NASI (NSE All Share Index) is market-capitalization weighted across all listed equities.",
          "NSE 20 tracks 20 blue-chip companies selected on liquidity, market cap, and profitability.",
          "Because Safaricom and tier-1 banks make up a large share of NASI, index moves can mask narrower breadth across mid-caps.",
        ],
        body: [
          "When comparing your portfolio against the Kenyan market, check both NASI and Market Breadth (advancers vs. decliners). A rally led by two mega-caps looks very different from broad participation across Banking, Telecoms, Manufacturing, and Energy.",
        ],
      },
    ],
  },
  {
    id: "chart-technical",
    title: "Chart & Technical Analysis",
    track: "technical",
    level: "Intermediate",
    description:
      "Interpreting candlesticks, moving averages, volume confirmation, RSI, and MACD on NSE liquidity.",
    lessons: [
      {
        id: "tech-candles-volume",
        title: "Candlesticks & Volume Confirmation on Thinly Traded Counters",
        duration: "5 min",
        summary: "Why volume matters more than single-print wicks on the NSE.",
        takeaways: [
          "Each candle records Open, High, Low, and Close for the session.",
          "Price breakouts accompanied by volume above the 20-day average carry stronger conviction than low-volume spikes.",
          "On less liquid NSE stocks, a small odd-lot print can temporarily stretch daily highs or lows.",
        ],
        body: [
          "Always pair candlestick structure with the volume bars beneath the chart. Institutional accumulation on counters like EQTY, KCB, or SCOM typically shows up as sustained multi-session volume expansion rather than an isolated afternoon trade.",
        ],
      },
      {
        id: "tech-ma-ema",
        title: "SMA vs. EMA & Trend Alignment",
        duration: "5 min",
        summary: "Using 20-day and 50-day averages to separate trend from noise.",
        takeaways: [
          "Simple Moving Averages (SMA) weight every closing price equally over the lookback window.",
          "Exponential Moving Averages (EMA) react faster to recent price shifts.",
          "Price holding above rising MA20 and MA50 signals an established uptrend; whipsaws are common in sideways ranges.",
        ],
        body: [
          "In Continua's stock chart, you can toggle MA, EMA, and Bollinger Bands directly on the canvas. Use moving averages as dynamic support and resistance zones rather than rigid buy/sell triggers.",
        ],
      },
      {
        id: "tech-rsi-macd",
        title: "Momentum Oscillators: RSI, MACD & KDJ",
        duration: "6 min",
        summary: "Spotting overextended rallies, mean reversion, and momentum divergence.",
        takeaways: [
          "RSI above 70 flags stretched short-term buying; below 30 flags oversold conditions, though strong trends can stay stretched.",
          "MACD measures the distance between the 12-day and 26-day EMAs, with a 9-day signal line.",
          "Bullish or bearish divergence occurs when price makes a new extreme that momentum fails to confirm.",
        ],
        body: [
          "Oscillators work best when combined with market structure and fundamentals. An oversold RSI on a profitable bank approaching book closure is very different from an oversold RSI on a company reporting declining earnings.",
        ],
      },
    ],
  },
  {
    id: "fundamentals-valuation",
    title: "Fundamentals & Valuation",
    track: "fundamentals",
    level: "Intermediate",
    description:
      "Evaluating Kenyan company earnings, balance sheets, valuation multiples, and banking metrics.",
    lessons: [
      {
        id: "fund-pe-pb",
        title: "P/E, P/B & Sector Context on the NSE",
        duration: "5 min",
        summary: "Why a 5x P/E bank and a 15x P/E telecom cannot be compared blindly.",
        takeaways: [
          "Price-to-Earnings (P/E) compares market price to earnings per share; compare it to sector peers and the company's own history.",
          "Price-to-Book (P/B) is essential for Kenyan banks and insurers whose balance sheets are marked closer to financial value.",
          "A very low P/E can signal either undervaluation or expected earnings contraction — always verify revenue and margin trends.",
        ],
        body: [
          "Use Continua's Stock Detail → Financials and Stock Compare tools to place a company alongside direct NSE sector peers. Check whether earnings growth is driven by core operating margins or one-off accounting gains.",
        ],
      },
      {
        id: "fund-roe-dupont",
        title: "Return on Equity (ROE) & DuPont Decomposition",
        duration: "6 min",
        summary: "Separating true operational quality from financial leverage.",
        takeaways: [
          "ROE = Net Profit Margin × Asset Turnover × Financial Leverage.",
          "High ROE powered by strong margins and steady asset turnover is more durable than ROE driven purely by heavy debt.",
          "Compare ROE against Kenya's risk-free Treasury bill and bond yields to judge whether equity risk is compensated.",
        ],
        body: [
          "When Kenyan Treasury bills yield double digits, equities must deliver compelling ROE, earnings durability, or dividend growth to justify taking stock market volatility.",
        ],
      },
      {
        id: "fund-cashflow",
        title: "Operating Cash Flow vs. Reported Net Income",
        duration: "5 min",
        summary: "Verifying that accounting profits turn into real cash.",
        takeaways: [
          "Operating Cash Flow (OCF) shows cash generated by core operations after working-capital changes.",
          "Consistent Free Cash Flow (OCF minus CapEx) is what funds sustainable dividends and debt reduction.",
          "Persistent gaps where net income rises while operating cash flow falls warrant closer balance-sheet scrutiny.",
        ],
        body: [
          "Inside Continua's Financials tab, inspect the Cash Flow statement alongside Income Statement trends. Cash-generative companies weather interest-rate spikes and currency swings far better than heavily leveraged peers.",
        ],
      },
    ],
  },
  {
    id: "dividends-risk",
    title: "Dividends & Portfolio Risk",
    track: "dividends",
    level: "Advanced",
    description:
      "Dividend capture mechanics, book-closure dates, KRA withholding tax, and diversification.",
    lessons: [
      {
        id: "div-book-closure",
        title: "Book Closure, Ex-Dividend Dates & Withholding Tax",
        duration: "5 min",
        summary: "Understanding eligibility dates and net cash payouts in Kenya.",
        takeaways: [
          "To receive a declared dividend, you must purchase shares before the ex-dividend date so settlement clears by book closure.",
          "Share prices commonly adjust downward by roughly the dividend amount on the ex-dividend date.",
          "Kenyan resident individuals typically pay 5% final withholding tax on NSE dividends (15% for non-residents).",
        ],
        body: [
          "Track upcoming book-closure and payment dates in Markets → Dividend Calendar and your Portfolio → Dividends tab. Always evaluate the payout ratio alongside headline yield — a 12% yield funded out of shrinking cash reserves is rarely sustainable.",
        ],
      },
      {
        id: "risk-diversification",
        title: "Position Sizing & Sector Concentration",
        duration: "5 min",
        summary: "Preventing a single counter or sector from dominating portfolio drawdown.",
        takeaways: [
          "Spreading exposure across sectors (Banking, Telecoms, Consumer, Energy, Fixed Income) reduces single-industry shocks.",
          "Review portfolio weights quarterly as strong winners grow beyond your target allocation.",
          "Keep emergency liquidity outside equities so you are never forced to sell during a market drawdown.",
        ],
        body: [
          "Continua's Portfolio tab computes your sector allocation, diversification score, and per-position P&L ranking automatically so you can spot concentration drift early.",
        ],
      },
    ],
  },
];

const GLOSSARY: GlossaryEntry[] = [
  {
    term: "Book Closure Date",
    category: "Dividends",
    definition:
      "The record date on which a company closes its shareholder register to determine which investors are eligible for a declared dividend or bonus issue.",
  },
  {
    term: "CDSC",
    category: "Market Structure",
    definition:
      "Central Depository and Settlement Corporation — the institution that holds electronic share records and settles trades on the Nairobi Securities Exchange.",
  },
  {
    term: "Dividend Yield",
    category: "Dividends",
    definition:
      "Annual dividend per share divided by the current market price, expressed as a percentage.",
  },
  {
    term: "EPS (Earnings Per Share)",
    category: "Fundamentals",
    definition:
      "Net profit attributable to ordinary shareholders divided by the weighted average number of shares outstanding.",
  },
  {
    term: "Ex-Dividend Date",
    category: "Dividends",
    definition:
      "The first trading day on which buyers of a stock are no longer entitled to the most recently declared dividend.",
  },
  {
    term: "Market Breadth",
    category: "Markets",
    definition:
      "The ratio or count of advancing stocks versus declining stocks during a trading session, measuring how broad a market move is.",
  },
  {
    term: "NASI",
    category: "Indices",
    definition:
      "NSE All Share Index — a market-capitalization-weighted benchmark covering all equities listed on the Nairobi Securities Exchange.",
  },
  {
    term: "P/B (Price-to-Book)",
    category: "Valuation",
    definition:
      "Market capitalization divided by total shareholders' equity; widely used to value Kenyan banks and insurers.",
  },
  {
    term: "P/E (Price-to-Earnings)",
    category: "Valuation",
    definition:
      "Current share price divided by trailing or forward EPS, showing how many shillings investors pay for one shilling of annual earnings.",
  },
  {
    term: "ROE (Return on Equity)",
    category: "Fundamentals",
    definition:
      "Net income divided by shareholders' equity, measuring how efficiently a company generates profit from equity capital.",
  },
  {
    term: "T+3 Settlement",
    category: "Market Structure",
    definition:
      "Standard NSE settlement cycle where cash and share ownership exchange three business days after the trade execution date.",
  },
  {
    term: "Turnover",
    category: "Markets",
    definition:
      "Total shilling value of shares traded in a counter or across the exchange during a session (price multiplied by volume).",
  },
];

export default function Learn() {
  const navigate = useNavigate();
  const [sectionTab, setSectionTab] = useState<"courses" | "glossary">("courses");
  const [activeTrack, setActiveTrack] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [expandedCourseId, setExpandedCourseId] = useState<string | null>(
    COURSES[0].id,
  );
  const [completedIds, setCompletedIds] = useState<string[]>(() =>
    readCompletedLessons(),
  );
  const [activeLessonRef, setActiveLessonRef] = useState<{
    courseId: string;
    lessonId: string;
  } | null>(null);

  const completedSet = useMemo(() => new Set(completedIds), [completedIds]);

  const totalLessons = useMemo(
    () => COURSES.reduce((sum, c) => sum + c.lessons.length, 0),
    [],
  );
  const completedCount = completedSet.size;
  const overallPct =
    totalLessons > 0 ? Math.round((completedCount / totalLessons) * 100) : 0;

  const toggleLessonComplete = (lessonId: string) => {
    setCompletedIds((prev) => {
      const exists = prev.includes(lessonId);
      const next = exists
        ? prev.filter((id) => id !== lessonId)
        : [...prev, lessonId];
      writeCompletedLessons(next);
      return next;
    });
  };

  const filteredCourses = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return COURSES.filter((course) => {
      if (activeTrack !== "all" && course.track !== activeTrack) return false;
      if (!q) return true;
      return (
        course.title.toLowerCase().includes(q) ||
        course.description.toLowerCase().includes(q) ||
        course.lessons.some(
          (l) =>
            l.title.toLowerCase().includes(q) ||
            l.summary.toLowerCase().includes(q),
        )
      );
    });
  }, [activeTrack, searchQuery]);

  const filteredGlossary = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return GLOSSARY;
    return GLOSSARY.filter(
      (g) =>
        g.term.toLowerCase().includes(q) ||
        g.category.toLowerCase().includes(q) ||
        g.definition.toLowerCase().includes(q),
    );
  }, [searchQuery]);

  const activeLessonPayload = useMemo(() => {
    if (!activeLessonRef) return null;
    const course = COURSES.find((c) => c.id === activeLessonRef.courseId);
    if (!course) return null;
    const idx = course.lessons.findIndex(
      (l) => l.id === activeLessonRef.lessonId,
    );
    if (idx < 0) return null;
    return {
      course,
      lesson: course.lessons[idx],
      nextLesson: course.lessons[idx + 1] ?? null,
    };
  }, [activeLessonRef]);

  return (
    <div className="min-h-screen bg-background pb-24">
      <TopBar
        title="Learning Center"
        subtitle="NSE Kenya investing guides"
        showSearch={false}
        showNotifications
      />

      <div className="px-4 pt-3 space-y-4">
        <div className="flex items-center justify-between">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => navigateBack(navigate, "/")}
            className="-ml-2 h-8 px-2 text-xs text-muted-foreground"
          >
            <ArrowLeft className="h-3.5 w-3.5 mr-1.5" />
            Back
          </Button>
          <span className="inline-flex items-center gap-1 text-[0.6875rem] font-semibold text-primary tabular-nums">
            <GraduationCap className="h-3.5 w-3.5" />
            <RollingNumber value={completedCount} />/{totalLessons} lessons done
          </span>
        </div>

        {/* Flat progress header */}
        <section className="border-b border-border/60 pb-4">
          <div className="flex items-baseline justify-between gap-2 mb-1.5">
            <h2 className="text-base font-bold tracking-tight">
              Your Study Progress
            </h2>
            <span className="text-xs font-bold text-primary tabular-nums">
              <RollingNumber value={overallPct} />%
            </span>
          </div>
          <Progress value={overallPct} className="h-1.5" />
          <p className="mt-2 text-xs text-muted-foreground leading-relaxed">
            Self-paced Kenyan market lessons covering CDSC settlement, charts,
            valuation, and dividend mechanics. Progress is saved locally on this
            device.
          </p>
        </section>

        {/* Top segmented tabs: Courses / Glossary */}
        <div className="flex items-center gap-5 border-b border-border/60">
          {(
            [
              { id: "courses", label: `Courses (${COURSES.length})` },
              { id: "glossary", label: `Glossary (${GLOSSARY.length})` },
            ] as const
          ).map((tab) => {
            const active = sectionTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSectionTab(tab.id)}
                className={`relative pb-2.5 text-sm font-semibold transition-colors ${
                  active
                    ? "text-foreground"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {tab.label}
                {active && (
                  <span className="absolute inset-x-0 bottom-0 h-[2px] rounded-full bg-primary" />
                )}
              </button>
            );
          })}
        </div>

        {/* Inline search */}
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={
              sectionTab === "courses"
                ? "Search lessons, topics, indicators…"
                : "Search NSE terms (CDSC, NASI, P/E…)"
            }
            className="h-9 pl-8 text-xs bg-muted/35 border-border/60"
          />
        </div>

        {sectionTab === "courses" ? (
          <>
            {/* Track filter pills */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
              {TRACKS.map((track) => (
                <button
                  key={track.id}
                  type="button"
                  data-small-target
                  onClick={() => setActiveTrack(track.id)}
                  className={`shrink-0 h-7 rounded-full px-3 text-[0.72rem] font-semibold transition-colors ${
                    activeTrack === track.id
                      ? "bg-primary text-primary-foreground"
                      : "bg-muted/50 text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {track.label}
                </button>
              ))}
            </div>

            {/* Flat hairline course accordion */}
            <div className="divide-y divide-border/60 border-t border-border/60">
              {filteredCourses.length === 0 ? (
                <p className="py-12 text-center text-xs text-muted-foreground">
                  No lessons matched &ldquo;{searchQuery}&rdquo;.
                </p>
              ) : (
                filteredCourses.map((course) => {
                  const isExpanded = expandedCourseId === course.id;
                  const doneInCourse = course.lessons.filter((l) =>
                    completedSet.has(l.id),
                  ).length;
                  const pct = Math.round(
                    (doneInCourse / course.lessons.length) * 100,
                  );

                  return (
                    <section key={course.id} className="py-3.5">
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedCourseId(isExpanded ? null : course.id)
                        }
                        className="flex w-full items-start justify-between gap-3 text-left"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="rounded bg-primary/12 px-1.5 py-0.5 text-[0.6rem] font-semibold uppercase tracking-wide text-primary">
                              {course.level}
                            </span>
                            <span className="text-[0.6875rem] tabular-nums text-muted-foreground">
                              {doneInCourse}/{course.lessons.length} complete
                            </span>
                          </div>
                          <h3 className="mt-1 text-sm font-bold text-foreground">
                            {course.title}
                          </h3>
                          <p className="mt-0.5 text-xs text-muted-foreground leading-relaxed">
                            {course.description}
                          </p>
                          <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-muted/60">
                            <div
                              className="h-full rounded-full bg-primary transition-all"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                        {isExpanded ? (
                          <ChevronDown className="mt-1 h-4 w-4 shrink-0 text-muted-foreground" />
                        ) : (
                          <ChevronRight className="mt-1 h-4 w-4 shrink-0 text-muted-foreground" />
                        )}
                      </button>

                      {isExpanded && (
                        <div className="mt-3 divide-y divide-border/40 border-t border-border/40 pl-1">
                          {course.lessons.map((lesson) => {
                            const done = completedSet.has(lesson.id);
                            return (
                              <button
                                key={lesson.id}
                                type="button"
                                onClick={() =>
                                  setActiveLessonRef({
                                    courseId: course.id,
                                    lessonId: lesson.id,
                                  })
                                }
                                className="flex w-full items-start gap-2.5 py-2.5 text-left transition-colors active:bg-muted/25"
                              >
                                {done ? (
                                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-bull" />
                                ) : (
                                  <Circle className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground/50" />
                                )}
                                <div className="min-w-0 flex-1">
                                  <p className="text-xs font-semibold text-foreground">
                                    {lesson.title}
                                  </p>
                                  <p className="mt-0.5 text-[0.6875rem] text-muted-foreground line-clamp-2">
                                    {lesson.summary}
                                  </p>
                                </div>
                                <span className="inline-flex shrink-0 items-center gap-0.5 text-[0.625rem] tabular-nums text-muted-foreground">
                                  <Clock className="h-2.5 w-2.5" />
                                  {lesson.duration}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </section>
                  );
                })
              )}
            </div>
          </>
        ) : (
          /* Glossary tab */
          <div className="divide-y divide-border/60 border-t border-border/60">
            {filteredGlossary.length === 0 ? (
              <p className="py-12 text-center text-xs text-muted-foreground">
                No glossary terms matched &ldquo;{searchQuery}&rdquo;.
              </p>
            ) : (
              filteredGlossary.map((entry) => (
                <div key={entry.term} className="py-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-xs font-bold text-foreground flex items-center gap-1.5">
                      <BookOpen className="h-3.5 w-3.5 text-primary shrink-0" />
                      {entry.term}
                    </h3>
                    <span className="text-[0.625rem] font-semibold text-primary/90">
                      {entry.category}
                    </span>
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                    {entry.definition}
                  </p>
                </div>
              ))
            )}
          </div>
        )}
      </div>

      {/* Interactive Lesson Reader Dialog */}
      <Dialog
        open={activeLessonPayload !== null}
        onOpenChange={(open) => !open && setActiveLessonRef(null)}
      >
        <DialogContent className="max-w-md max-h-[85vh] overflow-y-auto">
          {activeLessonPayload && (
            <>
              <DialogHeader>
                <div className="flex items-center gap-2 text-[0.6875rem] font-semibold text-primary">
                  <span>{activeLessonPayload.course.title}</span>
                  <span>·</span>
                  <span>{activeLessonPayload.lesson.duration} read</span>
                </div>
                <DialogTitle className="text-base leading-snug">
                  {activeLessonPayload.lesson.title}
                </DialogTitle>
                <DialogDescription className="text-xs">
                  {activeLessonPayload.lesson.summary}
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-4 pt-1">
                <div className="space-y-2.5 text-xs leading-relaxed text-foreground/90">
                  {activeLessonPayload.lesson.body.map((paragraph, idx) => (
                    <p key={idx}>{paragraph}</p>
                  ))}
                </div>

                <div className="border-t border-border/60 pt-3">
                  <p className="text-[0.6875rem] font-bold uppercase tracking-wider text-primary mb-2">
                    Key Takeaways
                  </p>
                  <ul className="space-y-1.5 text-xs text-muted-foreground">
                    {activeLessonPayload.lesson.takeaways.map((point, idx) => (
                      <li key={idx} className="flex items-start gap-2">
                        <span className="mt-1.5 h-1.5 w-1.5 rounded-full bg-primary shrink-0" />
                        <span>{point}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="flex items-center justify-between gap-2 border-t border-border/60 pt-3">
                  <Button
                    type="button"
                    size="sm"
                    variant={
                      completedSet.has(activeLessonPayload.lesson.id)
                        ? "outline"
                        : "default"
                    }
                    className="flex-1 rounded-full text-xs font-semibold"
                    onClick={() =>
                      toggleLessonComplete(activeLessonPayload.lesson.id)
                    }
                  >
                    <CheckCircle2 className="h-3.5 w-3.5 mr-1.5" />
                    {completedSet.has(activeLessonPayload.lesson.id)
                      ? "Completed"
                      : "Mark Complete"}
                  </Button>
                  {activeLessonPayload.nextLesson && (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="text-xs font-semibold text-primary"
                      onClick={() =>
                        setActiveLessonRef({
                          courseId: activeLessonPayload.course.id,
                          lessonId: activeLessonPayload.nextLesson!.id,
                        })
                      }
                    >
                      Next
                      <ChevronRight className="h-3.5 w-3.5 ml-1" />
                    </Button>
                  )}
                </div>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
