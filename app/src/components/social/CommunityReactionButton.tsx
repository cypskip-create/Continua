import { RollingNumber } from "@/components/shared/RollingNumber";
import { useState } from "react";
import { Plus } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { ReactionIcon } from './ReactionIcon';

/**
 * Continua reaction palette — finance-first, Moomoo Moo Community inspired.
 * Legacy ids are kept so historical reactions still render.
 */
export type CommunityReaction =
  | "bullish" | "bearish" | "strong_hold" | "insightful" | "watch" | "fire" | "laugh" | "love"
  | "thumbs_up" | "thumbs_down" | "rocket" | "diamond_hands" | "agree" | "question" | "warning" | "thank_you" | "sad" | "angry"
  | "celebrate" | "trophy" | "heartbreak" | "shocked" | "thinking" | "cant_look" | "hopeful" | "mind_blown" | "cool" | "shark"
  // Moomoo-style market & fundamental signal reactions
  | "buy_dip" | "breakout" | "dividend" | "earnings" | "price_target" | "cash_flow" | "clap" | "eyes"
  // legacy
  | "cautious" | "support" | "disagree";

export type ReactionCategory = "all" | "market" | "community";

export interface ReactionMeta {
  id: CommunityReaction;
  label: string;
  category?: Exclude<ReactionCategory, "all">;
}

export const COMMUNITY_REACTIONS: ReactionMeta[] = [
  { id: "bullish", label: "Bullish", category: "market" },
  { id: "bearish", label: "Bearish", category: "market" },
  { id: "buy_dip", label: "Buy the dip", category: "market" },
  { id: "breakout", label: "Breakout", category: "market" },
  { id: "rocket", label: "To the moon", category: "market" },
  { id: "dividend", label: "Dividend", category: "market" },
  { id: "earnings", label: "Earnings", category: "market" },
  { id: "price_target", label: "Price target", category: "market" },
  { id: "cash_flow", label: "Cash flow", category: "market" },
  { id: "strong_hold", label: "Strong hold", category: "market" },
  { id: "diamond_hands", label: "Diamond hands", category: "market" },
  { id: "watch", label: "Watch", category: "market" },
  { id: "eyes", label: "Watching closely", category: "market" },
  { id: "warning", label: "Warning", category: "market" },
  { id: "insightful", label: "Insightful", category: "community" },
  { id: "fire", label: "Fire", category: "community" },
  { id: "thumbs_up", label: "Thumbs up", category: "community" },
  { id: "thumbs_down", label: "Thumbs down", category: "community" },
  { id: "agree", label: "Agree", category: "community" },
  { id: "clap", label: "Applause", category: "community" },
  { id: "question", label: "Question", category: "community" },
  { id: "thank_you", label: "Thank you", category: "community" },
  { id: "love", label: "Love", category: "community" },
  { id: "laugh", label: "Laugh", category: "community" },
  { id: "celebrate", label: "Celebrate", category: "community" },
  { id: "trophy", label: "Big win", category: "community" },
  { id: "hopeful", label: "Hopeful", category: "community" },
  { id: "thinking", label: "Thinking", category: "community" },
  { id: "cool", label: "Nailed it", category: "community" },
  { id: "mind_blown", label: "Mind blown", category: "community" },
  { id: "shocked", label: "Shocked", category: "community" },
  { id: "sad", label: "Sad", category: "community" },
  { id: "heartbreak", label: "Heartbreak", category: "community" },
  { id: "cant_look", label: "Can't look", category: "community" },
  { id: "angry", label: "Angry", category: "community" },
  { id: "shark", label: "Shark", category: "market" },
];

export const BULLISH_REACTIONS = new Set<CommunityReaction>([
  "bullish", "buy_dip", "breakout", "rocket", "strong_hold", "diamond_hands", "dividend", "hopeful", "trophy",
]);

export const BEARISH_REACTIONS = new Set<CommunityReaction>([
  "bearish", "warning", "cautious", "thumbs_down", "heartbreak", "cant_look",
]);

// Compact quick bar on a post — the six reactions investors reach for fastest.
const QUICK_REACTION_IDS: CommunityReaction[] = ["bullish", "bearish", "buy_dip", "fire", "insightful", "thumbs_up"];
const QUICK_REACTIONS = QUICK_REACTION_IDS
  .map(id => COMMUNITY_REACTIONS.find(r => r.id === id))
  .filter((r): r is ReactionMeta => !!r);
const PICKER_REACTIONS=COMMUNITY_REACTIONS.filter(r=>r.id!=='shark'&&r.id!=='diamond_hands');

const LEGACY: ReactionMeta[] = [
  { id: "cautious", label: "Cautious" },
  { id: "support", label: "Support" },
  { id: "disagree", label: "Disagree" },
];

export const ALL_REACTIONS = [...COMMUNITY_REACTIONS, ...LEGACY];

export function reactionMeta(id?: CommunityReaction | null): ReactionMeta | undefined {
  return ALL_REACTIONS.find(r => r.id === id);
}

export type ReactionCountMap = Partial<Record<CommunityReaction, number>>;

export function sortedReactions(counts: ReactionCountMap): { meta: ReactionMeta; count: number }[] {
  return ALL_REACTIONS
    .map(meta => ({ meta, count: counts[meta.id] || 0 }))
    .filter(r => r.count > 0)
    .sort((a, b) => b.count - a.count);
}

interface TrayProps {
  counts: ReactionCountMap;
  selected?: CommunityReaction | null;
  onSelect: (reaction: CommunityReaction) => void;
  compact?: boolean;
  /** Hide the aggregate count (used where chips already show totals). */
  hideTotal?: boolean;
}

/** Reaction control: shows top reactions + total, opens the categorized Moomoo-style tray on tap. */
export function CommunityReactionButton({ counts, selected, onSelect, compact, hideTotal }: TrayProps) {
  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [category, setCategory] = useState<ReactionCategory>("all");
  const ranked = sortedReactions(counts);
  const total = ranked.reduce((sum, r) => sum + r.count, 0);
  const winner = ranked[0];
  const active = reactionMeta(selected);
  const visiblePicker = category === "all"
    ? PICKER_REACTIONS
    : PICKER_REACTIONS.filter(r => r.category === category);

  return (
    <Popover open={open} onOpenChange={(v) => { setOpen(v); if (!v) { setExpanded(false); setCategory("all"); } }}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label="React to this post"
          onClick={e => e.stopPropagation()}
          className={cn(
            "flex items-center gap-1.5 rounded-full text-muted-foreground transition-colors hover:text-foreground",
            compact ? "h-7 px-1.5" : "h-8 px-1.5",
            selected && "text-primary font-semibold"
          )}
          data-small-target
        >
          {active ? (
            <ReactionIcon id={active.id} size={20} />
          ) : winner ? (
            <ReactionIcon id={winner.meta.id} size={20} />
          ) : (
            <ReactionIcon id="thumbs_up" size={20} />
          )}
          {!hideTotal && <span className="text-[0.6875rem] font-medium tabular-nums">{total > 0 ? total : ""}</span>}
        </button>
      </PopoverTrigger>
      <PopoverContent
        side="top"
        align="start"
        className={cn("p-2 rounded-2xl border border-border bg-card shadow-none transition-all", expanded ? "w-[288px]" : "w-auto")}
        onClick={e => e.stopPropagation()}
      >
        {!expanded ? (
          <div className="flex items-center gap-0.5">
            {QUICK_REACTIONS.map(item => (
              <button
                key={item.id}
                type="button"
                title={item.label}
                aria-label={item.label}
                onClick={() => { onSelect(item.id); setOpen(false); }}
                className={cn(
                  "flex items-center justify-center h-9 w-9 rounded-full transition-colors hover:bg-muted/70 active:scale-95",
                  selected === item.id && "bg-primary/15 ring-1 ring-primary/40"
                )}
              >
                <ReactionIcon id={item.id} size={28} />
              </button>
            ))}
            <button
              type="button"
              title="More reactions"
              aria-label="More reactions"
              onClick={() => setExpanded(true)}
              className="flex items-center justify-center h-9 w-9 rounded-full text-muted-foreground transition-colors hover:bg-muted/70 hover:text-foreground active:scale-95"
            >
              <Plus className="h-4 w-4" strokeWidth={2.5} />
            </button>
          </div>
        ) : (
          <div className="space-y-2">
            <div className="flex items-center gap-1 border-b border-border/60 pb-1.5" role="tablist" aria-label="Reaction categories">
              {([
                ["all", "All"],
                ["market", "Market"],
                ["community", "Community"],
              ] as const).map(([catId, label]) => (
                <button
                  key={catId}
                  type="button"
                  role="tab"
                  aria-selected={category === catId}
                  onClick={() => setCategory(catId)}
                  className={cn(
                    "rounded-full px-2.5 py-1 text-[0.6875rem] font-semibold transition-colors",
                    category === catId
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:text-foreground hover:bg-muted/60"
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-6 gap-1 max-h-[210px] overflow-y-auto pr-0.5">
              {visiblePicker.map(item => (
                <button
                  key={item.id}
                  type="button"
                  title={item.label}
                  aria-label={item.label}
                  onClick={() => { onSelect(item.id); setOpen(false); }}
                  className={cn(
                    "flex items-center justify-center h-10 min-w-0 rounded-xl transition-colors hover:bg-muted/70 active:scale-95",
                    selected === item.id && "bg-primary/15 ring-1 ring-primary/40"
                  )}
                >
                  <ReactionIcon id={item.id} size={30} />
                </button>
              ))}
            </div>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}

/** Moomoo-style inline reaction chips (used on post cards and post detail). */
export function ReactionChips({
  counts, selected, onSelect, limit,
}: { counts: ReactionCountMap; selected?: CommunityReaction | null; onSelect?: (r: CommunityReaction) => void; limit?: number }) {
  const ranked = sortedReactions(counts);
  if (ranked.length === 0) return null;
  const shown = limit ? ranked.slice(0, limit) : ranked;
  return (
    <div className="flex flex-wrap gap-1.5">
      {shown.map(r => (
        <button
          key={r.meta.id}
          type="button"
          title={r.meta.label}
          aria-label={`${r.meta.label}: ${r.count}`}
          aria-pressed={selected===r.meta.id}
          onClick={e => { e.stopPropagation(); onSelect?.(r.meta.id); }}
          className={cn(
            "flex items-center gap-1 h-6 px-2 rounded-full bg-muted/50 border border-transparent text-[0.6875rem] font-medium tabular-nums transition-colors hover:bg-muted",
            selected === r.meta.id && "bg-primary/15 border-primary/40 text-foreground"
          )}
          data-small-target
        >
          <ReactionIcon id={r.meta.id} size={16} />
          <span className={selected === r.meta.id ? "text-primary font-semibold" : "text-muted-foreground"}>
            <RollingNumber value={r.count} />
          </span>
        </button>
      ))}
    </div>
  );
}
