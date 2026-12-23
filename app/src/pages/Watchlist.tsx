import { AnimatedEmptyScene } from "@/components/shared/AnimatedEmptyScene";
import { RollingNumber } from "@/components/shared/RollingNumber";
import { useMemo, useState } from "react";
import {
  ArrowLeft,
  ArrowUp,
  ArrowDown,
  ArrowUpToLine,
  Plus,
  Search,
  X,
  Trash2,
  MoreHorizontal,
  Pencil,
  Lock,
  LayoutList,
  LayoutGrid,
  Table2,
  Flame,
  SlidersHorizontal,
  History,
  Check,
  Zap,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useNavigate } from "react-router-dom";
import { navigateBack } from "@/lib/navigation";
import { useWatchlist } from "@/hooks/useWatchlist";
import { useToast } from "@/hooks/use-toast";
import { useLiveQuotes } from "@/hooks/useLiveQuotes";
import { useInstruments } from "@/hooks/useInstruments";
import { useSparklines } from "@/hooks/useSparklines";
import { SparklineChart } from "@/components/shared/SparklineChart";
import { Skeleton, SkeletonRegion } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

type ViewMode = "list" | "table" | "multi" | "heatmap";
type DataBlockMetric = "pct" | "abs" | "vol" | "mktcap";

interface WatchlistPrefs {
  viewMode: ViewMode;
  metric: DataBlockMetric;
  showSparklines: boolean;
  showMarketTag: boolean;
  showCompanyName: boolean;
  showBreadthStrip: boolean;
}

interface WatchlistLogEntry {
  id: string;
  action: string;
  detail: string;
  timestamp: string;
}

const PREFS_KEY = "continua.watchlist.prefs.v1";
const ORDER_KEY = "continua.watchlist.order.v1";
const LOG_KEY = "continua.watchlist.log.v1";

const DEFAULT_PREFS: WatchlistPrefs = {
  viewMode: "list",
  metric: "pct",
  showSparklines: true,
  showMarketTag: true,
  showCompanyName: true,
  showBreadthStrip: true,
};

function loadPrefs(): WatchlistPrefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return DEFAULT_PREFS;
    return { ...DEFAULT_PREFS, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_PREFS;
  }
}

function loadOrderMap(): Record<string, string[]> {
  try {
    const raw = localStorage.getItem(ORDER_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function loadLogs(): WatchlistLogEntry[] {
  try {
    const raw = localStorage.getItem(LOG_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function compactNum(val: number | null | undefined) {
  if (val == null || !Number.isFinite(val) || val <= 0) return "—";
  return Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(val);
}

const METRIC_ORDER: DataBlockMetric[] = ["pct", "abs", "vol", "mktcap"];
const METRIC_LABELS: Record<DataBlockMetric, string> = {
  pct: "% Chg",
  abs: "Chg",
  vol: "Vol",
  mktcap: "Mkt Cap",
};

export default function Watchlist() {
  const navigate = useNavigate();
  const {
    watchlist,
    loading,
    isError: watchlistError,
    removeFromWatchlist,
    addToWatchlist,
    isInFolder,
    folders,
    foldersLoading,
    defaultFolderId,
    canCreateFolder,
    isPremium,
    createFolder,
    renameFolder,
    deleteFolder,
  } = useWatchlist();
  const { toast } = useToast();

  const [prefs, setPrefs] = useState<WatchlistPrefs>(() => loadPrefs());
  const [orderMap, setOrderMap] = useState<Record<string, string[]>>(() => loadOrderMap());
  const [logs, setLogs] = useState<WatchlistLogEntry[]>(() => loadLogs());

  const [addOpen, setAddOpen] = useState(false);
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [logOpen, setLogOpen] = useState(false);
  const [editMode, setEditMode] = useState(false);
  const [inlineFilter, setInlineFilter] = useState("");
  const [query, setQuery] = useState("");
  const [activeFolderId, setActiveFolderId] = useState<string | null>(null);
  const [newListOpen, setNewListOpen] = useState(false);
  const [newListName, setNewListName] = useState("");
  const [renameTarget, setRenameTarget] = useState<{ id: string; name: string } | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [sortCol, setSortCol] = useState<"default" | "price" | "change">("default");
  const [sortDesc, setSortDesc] = useState(true);

  const updatePrefs = (patch: Partial<WatchlistPrefs>) => {
    setPrefs((prev) => {
      const next = { ...prev, ...patch };
      try {
        localStorage.setItem(PREFS_KEY, JSON.stringify(next));
      } catch {
        /* ignore storage limits */
      }
      return next;
    });
  };

  const appendLog = (action: string, detail: string) => {
    setLogs((prev) => {
      const next = [
        { id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, action, detail, timestamp: new Date().toISOString() },
        ...prev,
      ].slice(0, 40);
      try {
        localStorage.setItem(LOG_KEY, JSON.stringify(next));
      } catch {
        /* ignore storage limits */
      }
      return next;
    });
  };

  const currentFolderId = activeFolderId || defaultFolderId || folders[0]?.id;
  const currentFolder = folders.find((f) => f.id === currentFolderId);

  const folderItems = useMemo(
    () => watchlist.filter((item) => item.folder_id === currentFolderId),
    [watchlist, currentFolderId],
  );

  const watchlistSymbols = useMemo(() => folderItems.map((item) => item.symbol), [folderItems]);
  const { quotes } = useLiveQuotes(watchlistSymbols);
  const { instruments } = useInstruments();
  const { getSparkline } = useSparklines(watchlistSymbols);

  const rows = useMemo(() => {
    const customOrder = (currentFolderId && orderMap[currentFolderId]) || [];
    const orderIdx = new Map(customOrder.map((sym, i) => [sym.toUpperCase(), i]));

    const list = folderItems.map((item) => {
      const sym = item.symbol.toUpperCase();
      const quote = quotes[sym];
      return {
        ...item,
        price: quote?.lastPrice ?? null,
        change: quote?.change ?? null,
        changePercent: quote?.changePercent ?? null,
        volume: quote?.volume ?? null,
        marketCap: quote?.marketCap ?? null,
        isUp: (quote?.change ?? 0) >= 0,
        isLive: !!quote,
      };
    });

    if (sortCol === "price") {
      list.sort((a, b) =>
        sortDesc ? (b.price ?? -Infinity) - (a.price ?? -Infinity) : (a.price ?? Infinity) - (b.price ?? Infinity),
      );
    } else if (sortCol === "change") {
      list.sort((a, b) =>
        sortDesc
          ? (b.changePercent ?? -Infinity) - (a.changePercent ?? -Infinity)
          : (a.changePercent ?? Infinity) - (b.changePercent ?? Infinity),
      );
    } else if (orderIdx.size > 0) {
      list.sort((a, b) => {
        const ia = orderIdx.get(a.symbol.toUpperCase()) ?? 9999;
        const ib = orderIdx.get(b.symbol.toUpperCase()) ?? 9999;
        return ia - ib;
      });
    }

    const q = inlineFilter.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (r) => r.symbol.toLowerCase().includes(q) || (r.name || "").toLowerCase().includes(q),
    );
  }, [folderItems, quotes, sortCol, sortDesc, orderMap, currentFolderId, inlineFilter]);

  const toggleSort = (col: "price" | "change") => {
    if (sortCol === col) setSortDesc((d) => !d);
    else {
      setSortCol(col);
      setSortDesc(true);
    }
  };

  const cycleMetric = () => {
    const idx = METRIC_ORDER.indexOf(prefs.metric);
    updatePrefs({ metric: METRIC_ORDER[(idx + 1) % METRIC_ORDER.length] });
  };

  const moveSymbol = (symbol: string, direction: "top" | "up" | "down") => {
    if (!currentFolderId) return;
    const base = rows.map((r) => r.symbol.toUpperCase());
    const idx = base.indexOf(symbol.toUpperCase());
    if (idx === -1) return;
    const next = [...base];
    const [removed] = next.splice(idx, 1);
    if (direction === "top") next.unshift(removed);
    else if (direction === "up") next.splice(Math.max(0, idx - 1), 0, removed);
    else next.splice(Math.min(next.length, idx + 1), 0, removed);
    setSortCol("default");
    setOrderMap((prev) => {
      const updated = { ...prev, [currentFolderId]: next };
      try {
        localStorage.setItem(ORDER_KEY, JSON.stringify(updated));
      } catch {
        /* ignore */
      }
      return updated;
    });
  };

  const liveRows = rows.filter((r) => r.isLive && r.changePercent != null);
  const gainers = liveRows.filter((r) => (r.changePercent ?? 0) > 0).length;
  const losers = liveRows.filter((r) => (r.changePercent ?? 0) < 0).length;
  const flatCount = liveRows.length - gainers - losers;
  const avgChg = liveRows.length
    ? liveRows.reduce((s, r) => s + (r.changePercent ?? 0), 0) / liveRows.length
    : null;

  const searchResults = useMemo(() => {
    if (!query.trim()) return instruments;
    const q = query.trim().toLowerCase();
    return instruments.filter(
      (s) => s.symbol.toLowerCase().includes(q) || s.companyName.toLowerCase().includes(q),
    );
  }, [query, instruments]);

  const handleAdd = async (symbol: string, name: string) => {
    if (!currentFolderId) return;
    const result = await addToWatchlist(symbol, name, currentFolderId);
    if (result?.error) {
      toast({ title: "Couldn't add stock", description: result.error.message, variant: "destructive" });
    } else {
      appendLog("Added symbol", `${symbol} → ${currentFolder?.name || "Watchlist"}`);
      toast({ title: `${symbol} added to ${currentFolder?.name || "watchlist"}` });
    }
  };

  const handleRemove = async (symbol: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!currentFolderId) return;
    const result = await removeFromWatchlist(symbol, currentFolderId);
    if (!result?.error) {
      appendLog("Removed symbol", `${symbol} from ${currentFolder?.name || "Watchlist"}`);
    }
    toast(
      result?.error
        ? { title: "Couldn't remove from watchlist", variant: "destructive" }
        : { title: `Removed ${symbol} from watchlist` },
    );
  };

  const submitNewList = async () => {
    if (!newListName.trim()) return;
    const { data, error } = await createFolder(newListName.trim());
    if (error) {
      toast({ title: "Couldn't create watchlist", description: error.message, variant: "destructive" });
    } else if (data) {
      setActiveFolderId(data.id);
      appendLog("Created list", data.name);
      toast({ title: `Created "${data.name}"` });
    }
    setNewListName("");
    setNewListOpen(false);
  };

  const submitRename = async () => {
    if (!renameTarget || !renameValue.trim()) return;
    const { error } = await renameFolder(renameTarget.id, renameValue.trim());
    if (error) toast({ title: "Couldn't rename watchlist", variant: "destructive" });
    else appendLog("Renamed list", `${renameTarget.name} → ${renameValue.trim()}`);
    setRenameTarget(null);
  };

  const handleDeleteFolder = async (folderId: string) => {
    const folderName = folders.find((f) => f.id === folderId)?.name ?? "Watchlist";
    const { error } = await deleteFolder(folderId);
    if (error) {
      toast({ title: "Couldn't delete watchlist", description: error.message, variant: "destructive" });
      return;
    }
    if (activeFolderId === folderId) setActiveFolderId(null);
    appendLog("Deleted list", folderName);
    toast({ title: "Watchlist deleted" });
  };

  const formatMetricPill = (stock: (typeof rows)[number]) => {
    if (prefs.metric === "abs") {
      const c = stock.change ?? 0;
      return `${c > 0 ? "+" : ""}${c.toFixed(2)}`;
    }
    if (prefs.metric === "vol") return compactNum(stock.volume);
    if (prefs.metric === "mktcap") return compactNum(stock.marketCap);
    const pct = stock.changePercent ?? 0;
    return `${pct > 0 ? "+" : ""}${pct.toFixed(2)}%`;
  };

  if (loading || foldersLoading) {
    return (
      <SkeletonRegion label="Loading watchlist" className="page-canvas min-h-screen bg-background pb-24">
        <div className="border-b border-border/50 px-4 py-3 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Skeleton className="h-9 w-9 rounded-full" />
            <Skeleton className="h-5 w-32" />
          </div>
          <Skeleton className="h-9 w-9 rounded-full" />
        </div>
        <div className="px-4 pt-3 flex gap-2">
          <Skeleton className="h-8 w-24 rounded-full" />
          <Skeleton className="h-8 w-20 rounded-full" />
          <Skeleton className="h-8 w-20 rounded-full" />
        </div>
        <div className="px-4 pt-4 divide-y divide-border/40">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="flex items-center justify-between py-3.5 gap-3">
              <div className="space-y-1.5 flex-1">
                <Skeleton className="h-4 w-20" />
                <Skeleton className="h-3 w-40" />
              </div>
              <Skeleton className="h-5 w-14" />
              <Skeleton className="h-7 w-16 rounded-md" />
            </div>
          ))}
        </div>
      </SkeletonRegion>
    );
  }

  return (
    <div className="page-canvas min-h-screen bg-background pb-24">
      <header className="sticky top-0 z-40 bg-background/95 backdrop-blur-xl border-b border-border/50">
        <div className="flex items-center justify-between px-4 py-3">
          <div className="flex items-center gap-3 min-w-0">
            <Button
              variant="ghost"
              size="icon"
              onClick={() => navigateBack(navigate, "/markets")}
              className="h-9 w-9 rounded-full tap-scale shrink-0"
            >
              <ArrowLeft className="h-5 w-5" />
            </Button>
            <div className="min-w-0">
              <h1 className="text-base font-bold leading-tight truncate">
                {currentFolder?.name || "Watchlist"}
              </h1>
              <p className="text-[0.6875rem] text-muted-foreground leading-tight tabular-nums">
                <RollingNumber value={folderItems.length} />{" "}
                {folderItems.length === 1 ? "stock" : "stocks"}
                {liveRows.length > 0 && (
                  <>
                    {" "}
                    · <span className="text-bull font-medium"><RollingNumber value={gainers} /> up</span> ·{" "}
                    <span className="text-bear font-medium"><RollingNumber value={losers} /> down</span>
                  </>
                )}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {/* Switch View (List · Table · Multi-Watch · Heatmap) */}
            <div
              className="flex items-center rounded-full bg-muted/50 p-0.5"
              role="group"
              aria-label="Switch watchlist view"
            >
              {(
                [
                  ["list", LayoutList, "List view"],
                  ["table", Table2, "Multi-column table"],
                  ["multi", LayoutGrid, "Multi-watch grid"],
                  ["heatmap", Flame, "Performance heatmap"],
                ] as const
              ).map(([mode, Icon, label]) => (
                <button
                  key={mode}
                  type="button"
                  data-small-target
                  aria-label={label}
                  aria-pressed={prefs.viewMode === mode}
                  onClick={() => updatePrefs({ viewMode: mode })}
                  className={cn(
                    "grid h-7 w-7 place-items-center rounded-full transition-colors",
                    prefs.viewMode === mode
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <Icon className="h-3.5 w-3.5" />
                </button>
              ))}
            </div>

            <Button
              variant="ghost"
              size="icon"
              aria-label="Customize watchlist"
              onClick={() => setCustomizeOpen(true)}
              className="h-9 w-9 rounded-full tap-scale"
            >
              <SlidersHorizontal className="h-4 w-4" />
            </Button>

            {currentFolder && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon" aria-label="Watchlist menu" className="h-9 w-9 rounded-full tap-scale">
                    <MoreHorizontal className="h-4 w-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onClick={() => setEditMode((v) => !v)}>
                    <Pencil className="h-3.5 w-3.5 mr-2" /> {editMode ? "Done editing" : "Edit & reorder symbols"}
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => { setRenameTarget(currentFolder); setRenameValue(currentFolder.name); }}>
                    <Pencil className="h-3.5 w-3.5 mr-2" /> Rename list
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => setLogOpen(true)}>
                    <History className="h-3.5 w-3.5 mr-2" /> Activity log
                  </DropdownMenuItem>
                  {!currentFolder.is_default && (
                    <DropdownMenuItem className="text-destructive" onClick={() => handleDeleteFolder(currentFolder.id)}>
                      <Trash2 className="h-3.5 w-3.5 mr-2" /> Delete list
                    </DropdownMenuItem>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            )}

            <Button size="icon" aria-label="Add symbol" className="h-9 w-9 rounded-full" onClick={() => setAddOpen(true)}>
              <Plus className="h-4 w-4" />
            </Button>
          </div>
        </div>

        {/* Named watchlist folder strip */}
        {(folders.length > 1 || isPremium) && (
          <div className="flex items-center gap-2 px-4 pb-2.5 overflow-x-auto no-scrollbar">
            {folders.map((folder) => (
              <button
                key={folder.id}
                data-small-target
                onClick={() => setActiveFolderId(folder.id)}
                className={cn(
                  "shrink-0 px-3.5 py-1.5 rounded-full text-[0.78125rem] font-semibold transition-colors",
                  currentFolderId === folder.id
                    ? "bg-primary text-primary-foreground"
                    : "bg-muted/45 text-muted-foreground hover:bg-muted/70",
                )}
              >
                {folder.name}
              </button>
            ))}
            {canCreateFolder ? (
              <button
                data-small-target
                onClick={() => setNewListOpen(true)}
                className="shrink-0 flex items-center gap-1 px-3 py-1.5 rounded-full text-[0.78125rem] font-semibold border border-dashed border-border text-muted-foreground hover:bg-muted/40 transition-colors"
              >
                <Plus className="h-3 w-3" /> New list
              </button>
            ) : (
              <button
                data-small-target
                onClick={() => navigate("/upgrade")}
                className="shrink-0 flex items-center gap-1 px-3 py-1.5 rounded-full text-[0.78125rem] font-semibold border border-dashed border-border text-muted-foreground hover:bg-muted/40 transition-colors"
              >
                <Lock className="h-3 w-3" /> Upgrade for more
              </button>
            )}
          </div>
        )}

        {/* Inline search & edit banner */}
        {folderItems.length > 0 && (
          <div className="flex items-center gap-2 px-4 pb-2.5">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
              <Input
                value={inlineFilter}
                onChange={(e) => setInlineFilter(e.target.value)}
                placeholder="Filter this watchlist…"
                className="h-8 pl-8 pr-8 rounded-full bg-muted/45 border-0 text-xs"
              />
              {inlineFilter && (
                <button
                  type="button"
                  data-small-target
                  aria-label="Clear filter"
                  onClick={() => setInlineFilter("")}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            {editMode && (
              <Button size="sm" variant="default" className="h-8 rounded-full text-xs px-3" onClick={() => setEditMode(false)}>
                <Check className="h-3.5 w-3.5 mr-1" /> Done
              </Button>
            )}
          </div>
        )}
      </header>

      {/* Optional Breadth Summary Strip */}
      {prefs.showBreadthStrip && liveRows.length > 0 && (
        <div className="px-4 py-2.5 border-b border-border/50 space-y-1.5">
          <div className="flex items-center justify-between text-[0.6875rem] tabular-nums">
            <span className="text-bull font-semibold">↑ {gainers} Up</span>
            <span className="text-muted-foreground">
              Avg{" "}
              <strong className={avgChg != null && avgChg >= 0 ? "text-bull" : "text-bear"}>
                {avgChg != null ? `${avgChg >= 0 ? "+" : ""}${avgChg.toFixed(2)}%` : "—"}
              </strong>
            </span>
            <span className="text-bear font-semibold">↓ {losers} Down</span>
          </div>
          <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-muted">
            <div className="bg-bull" style={{ width: `${(gainers / liveRows.length) * 100}%` }} />
            <div className="bg-muted-foreground/35" style={{ width: `${(flatCount / liveRows.length) * 100}%` }} />
            <div className="bg-bear" style={{ width: `${(losers / liveRows.length) * 100}%` }} />
          </div>
        </div>
      )}

      {watchlistError && rows.length === 0 ? (
        <div role="alert" className="px-6 py-12 text-center text-sm">
          Your watchlist could not load.{" "}
          <button type="button" className="underline text-primary" onClick={() => window.location.reload()}>
            Retry watchlist
          </button>
        </div>
      ) : folderItems.length === 0 ? (
        <div className="flex flex-col items-center justify-center text-center px-8 py-20">
          <AnimatedEmptyScene scene="watchlist" />
          <h3 className="font-semibold text-[0.9375rem] mb-1">
            {currentFolder?.name ? `"${currentFolder.name}" is empty` : "Your watchlist is empty"}
          </h3>
          <p className="text-[0.8125rem] text-muted-foreground mb-5 max-w-[240px]">
            Add stocks you're tracking to keep an eye on their price right here.
          </p>
          <Button className="rounded-full" onClick={() => setAddOpen(true)}>
            <Plus className="h-4 w-4 mr-2" />
            Add a stock
          </Button>
        </div>
      ) : rows.length === 0 ? (
        <p className="px-6 py-12 text-center text-xs text-muted-foreground">
          No symbols in this watchlist match "{inlineFilter}".
        </p>
      ) : prefs.viewMode === "table" ? (
        /* MOOMOO MULTI-COLUMN SWIPEABLE QUOTE TABLE (sticky symbol column) */
        <div className="overflow-x-auto border-b border-border/50">
          <table className="w-full text-xs tabular-nums border-collapse" style={{ minWidth: "640px" }}>
            <thead>
              <tr className="border-b border-border/60 text-[0.625rem] font-semibold uppercase tracking-wider text-muted-foreground">
                <th className="sticky left-0 z-10 bg-background px-4 py-2.5 text-left">Symbol</th>
                <th className="px-3 py-2.5 text-right">
                  <button type="button" onClick={() => toggleSort("price")} className="hover:text-foreground">
                    Price{sortCol === "price" ? (sortDesc ? " ↓" : " ↑") : ""}
                  </button>
                </th>
                <th className="px-3 py-2.5 text-right">
                  <button type="button" onClick={() => toggleSort("change")} className="hover:text-foreground">
                    Chg %{sortCol === "change" ? (sortDesc ? " ↓" : " ↑") : ""}
                  </button>
                </th>
                <th className="px-3 py-2.5 text-right">Chg</th>
                <th className="px-3 py-2.5 text-right">Volume</th>
                <th className="px-3 py-2.5 text-right">Turnover</th>
                <th className="px-3 py-2.5 text-right">Mkt Cap</th>
                <th className="px-3 py-2.5 text-right">Engine</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/40">
              {rows.map((stock) => {
                const pct = stock.changePercent ?? 0;
                const turnover =
                  stock.isLive && stock.volume != null && stock.price != null
                    ? stock.volume * stock.price
                    : null;
                return (
                  <tr
                    key={stock.symbol}
                    onClick={() => navigate(`/stock/${stock.symbol}`)}
                    className="cursor-pointer hover:bg-muted/30 transition-colors"
                  >
                    <td className="sticky left-0 z-10 bg-background px-4 py-2.5">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono font-bold text-foreground">{stock.symbol}</span>
                        {prefs.showMarketTag && (
                          <span className="rounded bg-primary/12 px-1 py-0.5 text-[0.5rem] font-bold text-primary">
                            NSE
                          </span>
                        )}
                      </div>
                      {prefs.showCompanyName && (
                        <p className="max-w-[115px] truncate text-[0.625rem] text-muted-foreground">{stock.name}</p>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-right font-semibold text-foreground">
                      {stock.isLive ? stock.price!.toFixed(2) : "—"}
                    </td>
                    <td
                      className={cn(
                        "px-3 py-2.5 text-right font-bold",
                        !stock.isLive || pct === 0
                          ? "text-muted-foreground"
                          : pct > 0
                            ? "text-bull"
                            : "text-bear",
                      )}
                    >
                      {stock.isLive ? `${pct > 0 ? "+" : ""}${pct.toFixed(2)}%` : "—"}
                    </td>
                    <td
                      className={cn(
                        "px-3 py-2.5 text-right",
                        !stock.isLive || (stock.change ?? 0) === 0
                          ? "text-muted-foreground"
                          : (stock.change ?? 0) > 0
                            ? "text-bull"
                            : "text-bear",
                      )}
                    >
                      {stock.isLive && stock.change != null
                        ? `${stock.change > 0 ? "+" : ""}${stock.change.toFixed(2)}`
                        : "—"}
                    </td>
                    <td className="px-3 py-2.5 text-right text-muted-foreground">
                      {stock.volume != null
                        ? Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 2 }).format(stock.volume)
                        : "—"}
                    </td>
                    <td className="px-3 py-2.5 text-right text-muted-foreground">
                      {turnover != null
                        ? Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 2 }).format(turnover)
                        : "—"}
                    </td>
                    <td className="px-3 py-2.5 text-right text-muted-foreground">
                      {stock.marketCap != null
                        ? Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 2 }).format(stock.marketCap)
                        : "—"}
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <button
                        type="button"
                        aria-label={`Analyze ${stock.symbol} in Engine`}
                        onClick={(e) => {
                          e.stopPropagation();
                          navigate(`/engine?symbol=${encodeURIComponent(stock.symbol)}&tool=Briefing`);
                        }}
                        className="inline-flex items-center gap-0.5 rounded-full bg-primary/12 px-2 py-1 text-[0.625rem] font-semibold text-primary hover:bg-primary/20"
                      >
                        <Zap className="h-3 w-3" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : prefs.viewMode === "multi" ? (
        /* MULTI-WATCH MINI-CHART GRID VIEW (flat hairline cells, zero cards) */
        <div className="grid grid-cols-2 divide-x divide-y divide-border/50 border-b border-border/50">
          {rows.map((stock) => {
            const pct = stock.changePercent ?? 0;
            return (
              <div
                key={stock.symbol}
                role="button"
                tabIndex={0}
                onClick={() => navigate(`/stock/${stock.symbol}`)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") navigate(`/stock/${stock.symbol}`);
                }}
                className="p-3.5 text-left cursor-pointer active:bg-muted/25 transition-colors space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1">
                      <span className="text-sm font-bold">{stock.symbol}</span>
                      {prefs.showMarketTag && (
                        <span className="rounded bg-primary/12 px-1 py-0.5 text-[0.5rem] font-bold text-primary">
                          NSE
                        </span>
                      )}
                    </div>
                    {prefs.showCompanyName && (
                      <p className="text-[0.625rem] text-muted-foreground truncate">{stock.name}</p>
                    )}
                  </div>
                  <div className="text-right tabular-nums shrink-0">
                    {stock.isLive ? (
                      <>
                        <p className="text-xs font-bold">
                          <RollingNumber value={stock.price!.toFixed(2)} />
                        </p>
                        <p className={cn("text-[0.6875rem] font-bold", pct > 0 ? "text-bull" : pct < 0 ? "text-bear" : "text-muted-foreground")}>
                          {pct > 0 ? "+" : ""}
                          {pct.toFixed(2)}%
                        </p>
                      </>
                    ) : (
                      <Skeleton className="h-7 w-12" />
                    )}
                  </div>
                </div>
                <div className="flex justify-center pt-1">
                  <SparklineChart
                    width={140}
                    height={36}
                    isPositive={stock.isUp}
                    data={getSparkline(stock.symbol)}
                    isLoading={!stock.isLive}
                  />
                </div>
              </div>
            );
          })}
        </div>
      ) : prefs.viewMode === "heatmap" ? (
        /* WATCHLIST HEATMAP VIEW (color-coded performance tiles) */
        <div className="grid grid-cols-3 gap-1 p-2">
          {[...rows]
            .sort((a, b) => (b.changePercent ?? -999) - (a.changePercent ?? -999))
            .map((stock) => {
              const pct = stock.changePercent ?? 0;
              const intensity = Math.min(1, Math.abs(pct) / 5);
              const isColored = stock.isLive && pct !== 0;
              const bg =
                !isColored
                  ? "hsl(var(--muted))"
                  : pct > 0
                    ? `rgba(0, 168, 112, ${0.32 + intensity * 0.6})`
                    : `rgba(224, 45, 72, ${0.32 + intensity * 0.6})`;
              return (
                <button
                  key={stock.symbol}
                  type="button"
                  onClick={() => navigate(`/stock/${stock.symbol}`)}
                  style={{ backgroundColor: bg }}
                  className={cn(
                    "flex flex-col items-center justify-center rounded-md px-2 py-4 text-center transition-opacity active:opacity-80",
                    isColored ? "text-white" : "text-foreground",
                  )}
                >
                  <span className="text-xs font-bold tracking-tight">{stock.symbol}</span>
                  <span className="mt-0.5 text-[0.75rem] font-bold tabular-nums">
                    {stock.isLive ? `${pct > 0 ? "+" : ""}${pct.toFixed(2)}%` : "—"}
                  </span>
                  <span className="mt-0.5 text-[0.625rem] opacity-85 tabular-nums">
                    {stock.isLive ? stock.price!.toFixed(2) : ""}
                  </span>
                </button>
              );
            })}
        </div>
      ) : (
        /* STANDARD LIST VIEW */
        <div>
          <div className="flex items-center gap-3 px-4 py-2 border-b border-border/50 text-[0.625rem] font-semibold uppercase tracking-wider text-muted-foreground">
            <span className="flex-1">Symbol · NSE</span>
            {prefs.showSparklines && !editMode && <span className="w-[52px] text-center">Trend</span>}
            {!editMode && (
              <>
                <button type="button" onClick={() => toggleSort("price")} className="w-[62px] text-right hover:text-foreground">
                  Price{sortCol === "price" ? (sortDesc ? " ↓" : " ↑") : ""}
                </button>
                <button type="button" onClick={() => toggleSort("change")} className="w-[70px] text-right hover:text-foreground">
                  {METRIC_LABELS[prefs.metric]}
                  {sortCol === "change" ? (sortDesc ? " ↓" : " ↑") : ""}
                </button>
              </>
            )}
            <span className={editMode ? "w-28 text-right" : "w-8"} aria-hidden={!editMode}>
              {editMode ? "Order" : ""}
            </span>
          </div>

          {rows.map((stock, idx) => (
            <div
              key={stock.symbol}
              onClick={() => !editMode && navigate(`/stock/${stock.symbol}`)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (!editMode && (e.key === "Enter" || e.key === " ")) navigate(`/stock/${stock.symbol}`);
              }}
              data-small-target
              className="w-full flex items-center gap-3 px-4 py-3 border-b border-border/40 text-left active:bg-muted/30 cursor-pointer transition-colors"
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <p className="text-[0.84375rem] font-bold leading-tight">{stock.symbol}</p>
                  {prefs.showMarketTag && (
                    <span className="rounded bg-primary/12 px-1 py-0.5 text-[0.5rem] font-bold text-primary">
                      NSE
                    </span>
                  )}
                </div>
                {prefs.showCompanyName && (
                  <p className="text-[0.6875rem] text-muted-foreground truncate leading-tight mt-0.5">
                    {stock.name}
                  </p>
                )}
              </div>

              {prefs.showSparklines && !editMode && (
                <SparklineChart
                  width={52}
                  height={22}
                  isPositive={stock.isUp}
                  data={getSparkline(stock.symbol)}
                  isLoading={!stock.isLive}
                />
              )}

              {!editMode ? (
                <>
                  <div className="text-right shrink-0 w-[62px]">
                    {stock.isLive ? (
                      <p className="text-[0.8125rem] font-bold tabular-nums leading-tight">
                        <RollingNumber value={stock.price!.toFixed(2)} />
                      </p>
                    ) : (
                      <Skeleton className="h-4 w-14 ml-auto" />
                    )}
                  </div>

                  <div className="shrink-0 w-[70px] flex justify-end">
                    {stock.isLive ? (
                      <button
                        type="button"
                        title="Tap to cycle % Chg / Chg / Vol / Mkt Cap"
                        onClick={(e) => {
                          e.stopPropagation();
                          cycleMetric();
                        }}
                        className={cn(
                          "min-w-[66px] rounded-md px-2 py-1 text-center text-[0.6875rem] font-bold tabular-nums text-white transition-opacity active:opacity-80",
                          prefs.metric === "vol" || prefs.metric === "mktcap"
                            ? "bg-primary"
                            : (stock.change ?? 0) > 0
                              ? "bg-bull"
                              : (stock.change ?? 0) < 0
                                ? "bg-bear"
                                : "bg-muted-foreground/60",
                        )}
                      >
                        {formatMetricPill(stock)}
                      </button>
                    ) : (
                      <Skeleton className="h-6 w-16 rounded-md" />
                    )}
                  </div>

                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Remove ${stock.symbol}`}
                    className="h-8 w-8 shrink-0 text-muted-foreground hover:text-destructive"
                    onClick={(e) => handleRemove(stock.symbol, e)}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </>
              ) : (
                <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Pin ${stock.symbol} to top`}
                    disabled={idx === 0}
                    className="h-7 w-7"
                    onClick={() => moveSymbol(stock.symbol, "top")}
                  >
                    <ArrowUpToLine className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Move ${stock.symbol} up`}
                    disabled={idx === 0}
                    className="h-7 w-7"
                    onClick={() => moveSymbol(stock.symbol, "up")}
                  >
                    <ArrowUp className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Move ${stock.symbol} down`}
                    disabled={idx === rows.length - 1}
                    className="h-7 w-7"
                    onClick={() => moveSymbol(stock.symbol, "down")}
                  >
                    <ArrowDown className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Delete ${stock.symbol}`}
                    className="h-7 w-7 text-destructive"
                    onClick={(e) => handleRemove(stock.symbol, e)}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Customize Watchlist Dialog */}
      <Dialog open={customizeOpen} onOpenChange={setCustomizeOpen}>
        <DialogContent className="max-w-sm rounded-2xl">
          <DialogHeader>
            <DialogTitle className="text-[0.9375rem]">Customize Watchlist</DialogTitle>
          </DialogHeader>
          <div className="divide-y divide-border/50 text-sm">
            <div className="py-3 space-y-2">
              <p className="text-xs font-semibold text-muted-foreground">Data Block Metric</p>
              <div className="grid grid-cols-4 gap-1.5">
                {METRIC_ORDER.map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => updatePrefs({ metric: m })}
                    className={cn(
                      "rounded-full py-1.5 text-xs font-semibold transition-colors",
                      prefs.metric === m
                        ? "bg-primary text-primary-foreground"
                        : "bg-muted/50 text-muted-foreground",
                    )}
                  >
                    {METRIC_LABELS[m]}
                  </button>
                ))}
              </div>
            </div>
            {(
              [
                ["showSparklines", "Mini trend sparklines", "Show 30-day sparkline curve per stock"],
                ["showMarketTag", "Exchange badge", "Display NSE tag beside each symbol"],
                ["showCompanyName", "Company name subtitle", "Show full issuer name below ticker"],
                ["showBreadthStrip", "Watchlist breadth bar", "Show up/down bar and average move"],
              ] as const
            ).map(([key, title, desc]) => (
              <div key={key} className="flex items-center justify-between gap-3 py-3">
                <div>
                  <p className="text-xs font-semibold">{title}</p>
                  <p className="text-[0.6875rem] text-muted-foreground">{desc}</p>
                </div>
                <Switch
                  checked={prefs[key]}
                  onCheckedChange={(checked) => updatePrefs({ [key]: checked })}
                />
              </div>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      {/* Activity Log Dialog */}
      <Dialog open={logOpen} onOpenChange={setLogOpen}>
        <DialogContent className="max-w-sm rounded-2xl">
          <DialogHeader>
            <DialogTitle className="text-[0.9375rem]">Watchlist Activity Log</DialogTitle>
          </DialogHeader>
          {logs.length === 0 ? (
            <p className="py-6 text-center text-xs text-muted-foreground">
              Changes you make to your watchlists (adds, removals, renames) will appear here.
            </p>
          ) : (
            <div className="max-h-[50vh] overflow-y-auto divide-y divide-border/40">
              {logs.map((entry) => (
                <div key={entry.id} className="py-2.5 flex items-baseline justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold">{entry.action}</p>
                    <p className="text-[0.6875rem] text-muted-foreground truncate">{entry.detail}</p>
                  </div>
                  <span className="text-[0.625rem] text-muted-foreground shrink-0 tabular-nums">
                    {new Date(entry.timestamp).toLocaleDateString("en-KE", { month: "short", day: "numeric" })}
                  </span>
                </div>
              ))}
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Add to watchlist */}
      <Dialog open={addOpen} onOpenChange={(v) => { setAddOpen(v); if (!v) setQuery(""); }}>
        <DialogContent className="max-w-sm rounded-2xl">
          <DialogHeader>
            <DialogTitle className="text-[0.9375rem]">
              Add to {currentFolder?.name || "watchlist"}
            </DialogTitle>
          </DialogHeader>
          <div className="relative">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search ticker or company name"
              className="h-10 pl-10 pr-9 rounded-full text-[0.84375rem]"
            />
            {query && (
              <button onClick={() => setQuery("")} className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground">
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
          <div className="max-h-[50vh] overflow-y-auto -mx-1 px-1">
            {searchResults.length === 0 ? (
              <p className="text-[0.8125rem] text-muted-foreground text-center py-8">No matching stocks</p>
            ) : (
              searchResults.map((s) => {
                const already = currentFolderId ? isInFolder(s.symbol, currentFolderId) : false;
                return (
                  <div key={s.symbol} className="flex items-center justify-between gap-3 py-2.5 border-b border-border/40 last:border-0">
                    <div className="min-w-0">
                      <p className="text-[0.8125rem] font-bold">{s.symbol}</p>
                      <p className="text-[0.6875rem] text-muted-foreground truncate">{s.companyName}</p>
                    </div>
                    <Button
                      size="sm"
                      variant={already ? "outline" : "default"}
                      className="h-8 rounded-full text-[0.75rem] shrink-0"
                      disabled={already}
                      onClick={() => handleAdd(s.symbol, s.companyName)}
                    >
                      {already ? "Added" : "Add"}
                    </Button>
                  </div>
                );
              })
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* New named watchlist */}
      <Dialog open={newListOpen} onOpenChange={(v) => { setNewListOpen(v); if (!v) setNewListName(""); }}>
        <DialogContent className="max-w-sm rounded-2xl">
          <DialogHeader>
            <DialogTitle className="text-[0.9375rem]">New watchlist</DialogTitle>
          </DialogHeader>
          <Input
            autoFocus
            value={newListName}
            maxLength={40}
            onChange={(e) => setNewListName(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && submitNewList()}
            placeholder="e.g. Banking, Dividend Picks…"
            className="h-10 rounded-full text-[0.84375rem]"
          />
          <Button className="rounded-full w-full mt-1" disabled={!newListName.trim()} onClick={submitNewList}>
            Create list
          </Button>
        </DialogContent>
      </Dialog>

      {/* Rename watchlist */}
      <Dialog open={!!renameTarget} onOpenChange={(v) => !v && setRenameTarget(null)}>
        <DialogContent className="max-w-sm rounded-2xl">
          <DialogHeader>
            <DialogTitle className="text-[0.9375rem]">Rename watchlist</DialogTitle>
          </DialogHeader>
          <Input
            autoFocus
            value={renameValue}
            maxLength={40}
            onChange={(e) => setRenameValue(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && submitRename()}
            className="h-10 rounded-full text-[0.84375rem]"
          />
          <Button className="rounded-full w-full mt-1" disabled={!renameValue.trim()} onClick={submitRename}>
            Save
          </Button>
        </DialogContent>
      </Dialog>
    </div>
  );
}
