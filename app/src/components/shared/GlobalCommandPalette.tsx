import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "@/components/ui/command";
import {
  Activity,
  BarChart3,
  Briefcase,
  Code2,
  Compass,
  Filter,
  GitCompare,
  Layers,
  Radar,
  Sliders,
  Sparkles,
  TrendingUp,
  Zap,
} from "lucide-react";
import { useStockDirectory } from "@/hooks/useStockDirectory";
import { useLiveQuotes } from "@/hooks/useLiveQuotes";

const ENGINE_QUICK_TOOLS = [
  { label: "Engine Briefing", tool: "Briefing", icon: Zap, hint: "Company overview, C-Score & key facts" },
  { label: "Technicals Studio (79 Indicators)", tool: "Technicals", icon: Activity, hint: "Moomoo indicators, 26 signals & rating gauge" },
  { label: "Visual Strategy Lab (Algo Builder)", tool: "Strategy Lab", icon: Sliders, hint: "Condition cards, stop-loss & NSE backtesting" },
  { label: "Chips (CYQ) & Capital Flow", tool: "Chips & Flow", icon: Layers, hint: "Holder cost bands & 4-tier order flow" },
  { label: "F10 Deep Fundamentals", tool: "F10 Deep", icon: BarChart3, hint: "DuPont ROE, 5Y bands, moat & bull/bear" },
  { label: "MyLang Formula Studio", tool: "MyLang Studio", icon: Code2, hint: "Write custom technical indicator formulas" },
  { label: "Market Monitor & Signal Scanner", tool: "Market Monitor", icon: Radar, hint: "Exchange breadth, anomalies & live scanner" },
  { label: "Portfolio Risk Intelligence", tool: "Risk Intelligence", icon: Briefcase, hint: "VaR, correlation & stress scenarios" },
];

const QUICK_ROUTES = [
  { label: "Stock Screener & Moomoo Presets", path: "/screener", icon: Filter },
  { label: "Paper Trading & Portfolio Simulator", path: "/track-investments?tab=paper", icon: TrendingUp },
  { label: "Compare NSE Stocks Side-by-Side", path: "/compare", icon: GitCompare },
  { label: "NSE Sector Heatmap", path: "/sector-heatmap", icon: Compass },
  { label: "Watchlist & Multi-Column Quotes", path: "/watchlist", icon: Sparkles },
];

export function openGlobalCommandPalette() {
  window.dispatchEvent(new CustomEvent("continua:open-command"));
}

export function GlobalCommandPalette() {
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  const { directory, symbols } = useStockDirectory();
  const { quotes } = useLiveQuotes(open ? symbols : [], "NSE");

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((prev) => !prev);
      }
    };
    const onCustomOpen = () => setOpen(true);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("continua:open-command", onCustomOpen);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("continua:open-command", onCustomOpen);
    };
  }, []);

  const go = (path: string) => {
    setOpen(false);
    navigate(path);
  };

  return (
    <CommandDialog open={open} onOpenChange={setOpen}>
      <CommandInput placeholder="Search NSE ticker, company, or Engine tool… (⌘K)" />
      <CommandList className="max-h-[70vh]">
        <CommandEmpty>No matching NSE stock or Engine tool found.</CommandEmpty>
        <CommandGroup heading="NSE Stocks">
          {directory.slice(0, 65).map((stock) => {
            const q = quotes[stock.symbol];
            const pct = q?.changePercent;
            const hasPct = typeof pct === "number" && Number.isFinite(pct);
            return (
              <CommandItem
                key={stock.symbol}
                value={`${stock.symbol} ${stock.name} ${stock.sector ?? ""}`}
                onSelect={() => go(`/stock/${encodeURIComponent(stock.symbol)}`)}
                className="flex items-center justify-between gap-2 py-2.5"
              >
                <div className="min-w-0 flex items-center gap-2.5">
                  <span className="font-mono text-xs font-bold text-primary w-14 shrink-0">{stock.symbol}</span>
                  <span className="text-xs text-foreground truncate">{stock.name}</span>
                </div>
                <div className="flex items-center gap-2 shrink-0 tabular text-xs">
                  {typeof q?.lastPrice === "number" && Number.isFinite(q.lastPrice) && (
                    <span className="font-semibold text-foreground">{q.lastPrice.toFixed(2)}</span>
                  )}
                  {hasPct && (
                    <span className={pct > 0 ? "text-bull font-medium" : pct < 0 ? "text-bear font-medium" : "text-muted-foreground"}>
                      {pct > 0 ? "+" : ""}{pct.toFixed(2)}%
                    </span>
                  )}
                </div>
              </CommandItem>
            );
          })}
        </CommandGroup>
        <CommandSeparator />
        <CommandGroup heading="Continua Engine Workbenches">
          {ENGINE_QUICK_TOOLS.map((item) => {
            const Icon = item.icon;
            return (
              <CommandItem
                key={item.tool}
                value={`engine ${item.label} ${item.hint}`}
                onSelect={() => go(`/engine?tool=${encodeURIComponent(item.tool)}`)}
                className="flex items-center justify-between gap-2 py-2"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <Icon className="h-4 w-4 text-primary shrink-0" />
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-foreground truncate">{item.label}</p>
                    <p className="text-[0.65rem] text-muted-foreground truncate">{item.hint}</p>
                  </div>
                </div>
              </CommandItem>
            );
          })}
        </CommandGroup>
        <CommandSeparator />
        <CommandGroup heading="Tools & Markets">
          {QUICK_ROUTES.map((item) => {
            const Icon = item.icon;
            return (
              <CommandItem
                key={item.path}
                value={item.label}
                onSelect={() => go(item.path)}
                className="flex items-center gap-2.5 py-2"
              >
                <Icon className="h-4 w-4 text-primary shrink-0" />
                <span className="text-xs font-medium">{item.label}</span>
              </CommandItem>
            );
          })}
        </CommandGroup>
      </CommandList>
    </CommandDialog>
  );
}
