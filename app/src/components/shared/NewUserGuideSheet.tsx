import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { ChevronLeft, ChevronRight, X, Compass } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { RobinhoodGuideCharacter, type GuideSceneKind } from "./RobinhoodGuideCharacter";

const DISMISS_STORAGE_KEY = "continua_new_user_guide_dismissed_v1";

interface GuideStep {
  scene: GuideSceneKind;
  eyebrow: string;
  title: string;
  body: string;
  tip: string;
  actionLabel: string;
  route: string;
}

const GUIDE_STEPS: GuideStep[] = [
  {
    scene: "watchlist",
    eyebrow: "Step 1 of 4 · Markets",
    title: "Track Kenyan stocks in real time",
    body: "Open Markets to browse NSE companies, inspect candlestick and technical charts, and star counters into your Watchlist so moves never catch you off guard.",
    tip: "Tap any ticker like $SCOM, $EQTY, or $KCB to see live price history, dividends, and price alerts.",
    actionLabel: "Browse Markets",
    route: "/markets",
  },
  {
    scene: "engine",
    eyebrow: "Step 2 of 4 · Continua Engine",
    title: "Let the Engine do the heavy lifting",
    body: "Continua Engine turns raw filings and market history into multi-year financial statements, technical gauges, money flow, and strategy backtests.",
    tip: "Open the Engine tab anytime to screen stocks, compare peers, or test entry rules before making a move.",
    actionLabel: "Open Engine",
    route: "/engine",
  },
  {
    scene: "portfolio",
    eyebrow: "Step 3 of 4 · Portfolio",
    title: "Keep your NSE holdings in one place",
    body: "Log your shares and average cost to see daily gains, sector concentration, dividend projections, and portfolio updates tailored to your actual counters.",
    tip: "You can hide sensitive balances with one tap whenever you are checking your portfolio in public.",
    actionLabel: "Open Portfolio",
    route: "/track-investments",
  },
  {
    scene: "community",
    eyebrow: "Step 4 of 4 · TradersHub",
    title: "Learn and discuss with Kenyan investors",
    body: "Follow analysts, explore Hot Discussions by ticker, vote on polls, react with market signals, and join Live Rooms during earnings season.",
    tip: "Tag stocks with $TICKER or #Topics so other NSE investors can discover and reply to your breakdown.",
    actionLabel: "Visit TradersHub",
    route: "/traders-hub",
  },
];

export function NewUserGuideSheet({
  open,
  onOpenChange,
  initialStep = 0,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialStep?: number;
}) {
  const navigate = useNavigate();
  const [step, setStep] = useState(initialStep);
  const current = GUIDE_STEPS[Math.min(Math.max(step, 0), GUIDE_STEPS.length - 1)];
  const isFirst = step === 0;
  const isLast = step === GUIDE_STEPS.length - 1;

  const markDismissed = () => {
    try { localStorage.setItem(DISMISS_STORAGE_KEY, "1"); } catch { /* ignore storage restrictions */ }
  };

  const handleClose = (nextOpen: boolean) => {
    if (!nextOpen) markDismissed();
    onOpenChange(nextOpen);
  };

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="max-w-md rounded-2xl border border-border bg-card p-5 shadow-none">
        <DialogHeader className="text-left space-y-1">
          <p className="text-[0.6875rem] font-bold uppercase tracking-wider text-primary">
            {current.eyebrow}
          </p>
          <DialogTitle className="text-base font-bold text-foreground">
            {current.title}
          </DialogTitle>
          <DialogDescription className="sr-only">
            Interactive visual walkthrough of Continua features
          </DialogDescription>
        </DialogHeader>

        <div className="py-1">
          <RobinhoodGuideCharacter scene={current.scene} size="lg" />
        </div>

        <p className="text-[0.8125rem] leading-relaxed text-foreground/90">
          {current.body}
        </p>

        <div className="rounded-xl border border-border/70 bg-background px-3 py-2.5 text-[0.75rem] text-muted-foreground leading-snug">
          <span className="font-bold text-primary">Tip: </span>
          {current.tip}
        </div>

        {/* Step dots */}
        <div className="flex items-center justify-center gap-1.5 py-1" role="tablist" aria-label="Guide steps">
          {GUIDE_STEPS.map((s, idx) => (
            <button
              key={s.title}
              type="button"
              role="tab"
              data-small-target
              aria-selected={idx === step}
              aria-label={`Go to step ${idx + 1}`}
              onClick={() => setStep(idx)}
              className={`h-2 rounded-full transition-all ${
                idx === step ? "w-6 bg-primary" : "w-2 bg-muted-foreground/30 hover:bg-muted-foreground/50"
              }`}
            />
          ))}
        </div>

        <div className="flex items-center justify-between gap-2 pt-2 border-t border-border/60">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={isFirst}
            onClick={() => setStep((v) => Math.max(0, v - 1))}
            className="h-9 px-3 text-xs"
          >
            <ChevronLeft className="h-3.5 w-3.5 mr-1" />
            Back
          </Button>

          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-9 rounded-full px-3 text-xs"
              onClick={() => {
                markDismissed();
                onOpenChange(false);
                navigate(current.route);
              }}
            >
              {current.actionLabel}
            </Button>

            {isLast ? (
              <Button
                type="button"
                size="sm"
                className="h-9 rounded-full px-4 text-xs font-bold bg-primary text-primary-foreground"
                onClick={() => {
                  markDismissed();
                  onOpenChange(false);
                }}
              >
                Got it
              </Button>
            ) : (
              <Button
                type="button"
                size="sm"
                className="h-9 rounded-full px-4 text-xs font-bold bg-primary text-primary-foreground"
                onClick={() => setStep((v) => Math.min(GUIDE_STEPS.length - 1, v + 1))}
              >
                Next
                <ChevronRight className="h-3.5 w-3.5 ml-1" />
              </Button>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Compact, dismissible animated guide card for first-time users on Home.
 * Renders cleanly with zero glow and lets users open the full 4-step walkthrough.
 */
export function FirstTimeGuideBanner({ onOpenGuide }: { onOpenGuide: () => void }) {
  const [dismissed, setDismissed] = useState(() => {
    try { return localStorage.getItem(DISMISS_STORAGE_KEY) === "1"; } catch { return false; }
  });

  if (dismissed) return null;

  const dismiss = () => {
    setDismissed(true);
    try { localStorage.setItem(DISMISS_STORAGE_KEY, "1"); } catch { /* ignore */ }
  };

  return (
    <section
      aria-label="Interactive getting started guide"
      className="rounded-2xl border border-border/70 bg-card p-3.5 flex items-center gap-3"
    >
      <div className="shrink-0 -ml-1">
        <RobinhoodGuideCharacter scene="welcome" size="sm" />
      </div>
      <div className="flex-1 min-w-0">
        <div className="flex items-start justify-between gap-2">
          <p className="text-[0.625rem] font-bold uppercase tracking-wider text-primary flex items-center gap-1">
            <Compass className="h-3 w-3" /> Quick Tour
          </p>
          <button
            type="button"
            data-small-target
            aria-label="Dismiss quick tour"
            onClick={dismiss}
            className="text-muted-foreground hover:text-foreground -mt-0.5"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
        <h3 className="text-xs font-bold text-foreground mt-0.5">New to Continua? Let us show you around</h3>
        <p className="text-[0.6875rem] text-muted-foreground mt-0.5 leading-snug">
          A 30-second visual walkthrough of live NSE charts, the Engine, and TradersHub.
        </p>
        <Button
          type="button"
          size="sm"
          className="mt-2.5 h-7 rounded-full px-3 text-[0.6875rem] font-bold bg-primary text-primary-foreground"
          onClick={onOpenGuide}
        >
          Start guide
        </Button>
      </div>
    </section>
  );
}
