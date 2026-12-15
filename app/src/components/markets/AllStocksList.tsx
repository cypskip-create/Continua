import { RollingNumber } from "@/components/shared/RollingNumber";
import { useState, useMemo, useEffect, useRef } from "react";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Search, TrendingUp, TrendingDown, Filter, ChevronDown, Heart } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { prefetchStockSnapshot } from "@/hooks/useStockSnapshot";
import { SparklineChart } from "@/components/shared/SparklineChart";
import { useLiveQuotes } from "@/hooks/useLiveQuotes";
import { useSparklines } from "@/hooks/useSparklines";
import { useStockDirectory } from "@/hooks/useStockDirectory";
import { PriceCell } from "@/components/shared/PriceCell";
import { Skeleton } from "@/components/ui/skeleton";
import { useWatchlist } from "@/hooks/useWatchlist";
import { useToast } from "@/hooks/use-toast";
import { AddToWatchlistDialog } from "@/components/markets/AddToWatchlistDialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

// Canonical symbols only, so a company with two ticker aliases — e.g.
// Diamond Trust Bank, Stanbic — never appears twice.

interface AllStocksListProps {
  search?: string;
  /** Pre-applied sector filter, e.g. from tapping a sector card elsewhere on Markets. */
  initialSector?: string;
  /** Restrict the list to just these symbols, e.g. for a "Featured list" drill-down. */
  onlySymbols?: string[];
}

export function AllStocksList({ initialSector, onlySymbols, search }: AllStocksListProps = {}) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [searchDraft, setSearchDraft] = useState<{ base: string | undefined; value: string }>({ base: search, value: search ?? "" });
  const searchQuery = searchDraft.base === search ? searchDraft.value : (search ?? "");
  const setSearchQuery = (value: string) => setSearchDraft({ base: search, value });
  const [sectorDraft, setSectorDraft] = useState<{ base: string | undefined; value: string }>({ base: initialSector, value: initialSector || "All Sectors" });
  const selectedSector = sectorDraft.base === initialSector ? sectorDraft.value : (initialSector || "All Sectors");
  const setSelectedSector = (value: string) => setSectorDraft({ base: initialSector, value });
  const [sortBy, setSortBy] = useState<"name" | "change" | "price">("name");
  const [pillMode, setPillMode] = useState<"pct" | "abs">("pct");
  const { isInWatchlist, addToWatchlist, removeFromWatchlist, folders, foldersLoading } = useWatchlist();
  const { toast } = useToast();
  const [pickerStock, setPickerStock] = useState<{ symbol: string; name: string } | null>(null);
  const { directory, symbols } = useStockDirectory();
  const sectors = useMemo(() => ["All Sectors", ...Array.from(new Set(directory.map(stock => stock.sector))).sort()], [directory]);

  // Live Continua Data Layer quotes — a symbol the Data Layer's current NSE
  // universe doesn't have yet (see docs/api/API.md / instruments endpoint)
  // shows a loading skeleton in the list rather than a fabricated price.
  const { quotes } = useLiveQuotes(symbols);
  const { getSparkline } = useSparklines(symbols);

  const allStocks = useMemo(
    () => directory.map(({symbol, name, sector, aliases}) => {
      const quote = quotes[symbol];
      return {
        symbol,
        name,
        sector,
        aliases,
        price: quote?.lastPrice ?? null,
        change: quote?.changePercent ?? null,
        changeAbs: quote?.change ?? null,
        volume: quote?.volume ?? null,
        isUp: (quote?.change ?? 0) >= 0,
        isLive: !!quote,
      };
    }),
    [quotes, directory]
  );

  const baseStocks = useMemo(
    () => onlySymbols ? allStocks.filter(s => onlySymbols.includes(s.symbol)) : allStocks,
    [onlySymbols, allStocks]
  );

  const debouncedSearch = useDebouncedValue(searchQuery, 200);

  const filteredStocks = useMemo(() => {
    const query = debouncedSearch.trim().toLowerCase();
    const stocks = baseStocks.filter(stock => {
      const matchesSearch = !query || [stock.symbol,...stock.aliases].join(' ').toLowerCase().includes(query) ||
                           stock.name.toLowerCase().includes(query);
      const matchesSector = selectedSector === "All Sectors" || stock.sector === selectedSector;
      return matchesSearch && matchesSector;
    });

    return stocks.sort((a, b) => {
      switch(sortBy) {
        case "change":
          return (b.change ?? -Infinity) - (a.change ?? -Infinity);
        case "price":
          return (b.price ?? -Infinity) - (a.price ?? -Infinity);
        default:
          return a.symbol.localeCompare(b.symbol);
      }
    });
  }, [baseStocks, debouncedSearch, selectedSector, sortBy]);

  // Infinite scroll: reveal 20 more each time sentinel enters view
  const PAGE = 20;
  const filterKey = `${searchQuery}|${selectedSector}|${sortBy}`;
  const [visibleState, setVisibleState] = useState<{ key: string; count: number }>({ key: filterKey, count: PAGE });
  const visible = visibleState.key === filterKey ? visibleState.count : PAGE;
  const sentinelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!sentinelRef.current) return;
    const io = new IntersectionObserver(entries => {
      if (entries[0]?.isIntersecting) {
        setVisibleState(prev => ({
          key: filterKey,
          count: Math.min(filteredStocks.length, (prev.key === filterKey ? prev.count : PAGE) + PAGE),
        }));
      }
    }, { rootMargin: "300px" });
    io.observe(sentinelRef.current);
    return () => io.disconnect();
  }, [filteredStocks.length, filterKey]);

  const toggleFavorite = async (symbol: string, name: string, e: React.MouseEvent) => {
    e.stopPropagation();
    // Only one watchlist exists (the common free-tier case) — just toggle it,
    // no need to make the person pick from a list of one.
    if (!foldersLoading && folders.length <= 1) {
      if (isInWatchlist(symbol)) {
        await removeFromWatchlist(symbol);
        toast({ title: "Removed from watchlist" });
      } else {
        const { error } = await addToWatchlist(symbol, name) || {};
        if (!error) toast({ title: "Added to watchlist" });
      }
      return;
    }
    // Multiple named watchlists (Premium) — let them choose which one(s).
    setPickerStock({ symbol, name });
  };

  return (
    <>
    <section className="overflow-hidden border-t border-border/50">
      <div className="flex items-center justify-between pt-4 pb-3">
        <span className="text-sm font-bold">All Stocks (<RollingNumber value={filteredStocks.length} />)</span>
        <div className="flex gap-2">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="sm" className="h-8 text-xs rounded-full">
                <Filter className="h-3 w-3 mr-1" />
                {selectedSector === "All Sectors" ? "Sector" : selectedSector}
                <ChevronDown className="h-3 w-3 ml-1" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              {sectors.map(sector => (
                <DropdownMenuItem key={sector} onClick={() => setSelectedSector(sector)}>
                  {sector}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="sm" className="h-8 text-xs rounded-full">
                Sort
                <ChevronDown className="h-3 w-3 ml-1" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuItem onClick={() => setSortBy("name")}>Name A-Z</DropdownMenuItem>
              <DropdownMenuItem onClick={() => setSortBy("change")}>Top Gainers</DropdownMenuItem>
              <DropdownMenuItem onClick={() => setSortBy("price")}>Highest Price</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {/* Search */}
      <div className="relative pb-3">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
        <Input
          placeholder="Search stocks..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          className="pl-9 rounded-full h-9"
        />
      </div>

      {/* Quote Table Header */}
      <div className="flex items-center gap-3 py-2 border-y border-border/50 text-[0.625rem] font-semibold uppercase tracking-wider text-muted-foreground">
        <span className="w-6 shrink-0" aria-hidden="true" />
        <button type="button" onClick={() => setSortBy("name")} className="flex-1 text-left hover:text-foreground">
          Stock · NSE{sortBy === "name" ? " ↑" : ""}
        </button>
        <span className="w-[48px] text-center">Trend</span>
        <button type="button" onClick={() => setSortBy("price")} className="w-[58px] text-right hover:text-foreground">
          Price{sortBy === "price" ? " ↓" : ""}
        </button>
        <button type="button" onClick={() => setSortBy("change")} className="w-[68px] text-right hover:text-foreground">
          {pillMode === "pct" ? "% Chg" : "Chg"}{sortBy === "change" ? " ↓" : ""}
        </button>
      </div>

      {/* Stocks List */}
      <div>
        {filteredStocks.slice(0, visible).map((stock) => (
          <div
            key={stock.symbol}
            onClick={() => navigate(`/stock/${stock.symbol}`)}
            onPointerEnter={() => prefetchStockSnapshot(queryClient, stock.symbol)}
            onTouchStart={() => prefetchStockSnapshot(queryClient, stock.symbol)}
            data-small-target
            className="cv-row-stock flex items-center gap-3 py-3 border-b border-border/40 last:border-0 cursor-pointer active:bg-muted/30 transition-colors"
          >
            <button
              onClick={(e) => toggleFavorite(stock.symbol, stock.name, e)}
              className="shrink-0 -ml-1 p-1"
              aria-label="Toggle watchlist"
            >
              <Heart className={`h-4 w-4 ${isInWatchlist(stock.symbol) ? 'fill-primary text-primary' : 'text-muted-foreground'}`} />
            </button>

            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <p className="text-[0.84375rem] font-bold leading-tight">{stock.symbol}</p>
                <span className="rounded bg-primary/12 px-1 py-0.5 text-[0.5rem] font-bold text-primary">NSE</span>
              </div>
              <p className="text-[0.6875rem] text-muted-foreground truncate leading-tight mt-0.5">{stock.name} · {stock.sector}</p>
            </div>

            <SparklineChart isPositive={stock.isUp} width={48} height={20} data={getSparkline(stock.symbol)} isLoading={!stock.isLive} />

            <div className="text-right shrink-0 w-[58px]">
              {stock.isLive && stock.price != null ? (
                <p className="text-[0.8125rem] font-bold tabular-nums leading-tight">
                  <RollingNumber value={stock.price.toFixed(2)} />
                </p>
              ) : (
                <Skeleton className="h-4 w-12 ml-auto" />
              )}
            </div>

            <div className="shrink-0 w-[68px] flex justify-end">
              {stock.isLive && stock.change != null ? (
                <button
                  type="button"
                  title="Tap to toggle % Chg / KES Chg"
                  onClick={(e) => { e.stopPropagation(); setPillMode(m => m === "pct" ? "abs" : "pct"); }}
                  className={`min-w-[64px] rounded-md px-2 py-1 text-center text-[0.6875rem] font-bold tabular-nums text-white ${
                    stock.change > 0 ? "bg-bull" : stock.change < 0 ? "bg-bear" : "bg-muted-foreground/60"
                  }`}
                >
                  {pillMode === "pct"
                    ? `${stock.change > 0 ? "+" : ""}${stock.change.toFixed(2)}%`
                    : `${(stock.changeAbs ?? 0) > 0 ? "+" : ""}${(stock.changeAbs ?? 0).toFixed(2)}`}
                </button>
              ) : (
                <Skeleton className="h-6 w-16 rounded-md" />
              )}
            </div>
          </div>
        ))}
        {filteredStocks.length === 0 && (
          <p className="text-center text-sm text-muted-foreground py-8">No stocks match this filter</p>
        )}
        {visible < filteredStocks.length && (
          <div ref={sentinelRef} className="py-4 text-center text-xs text-muted-foreground">
            Loading more…
          </div>
        )}
      </div>
    </section>

    {pickerStock && (
      <AddToWatchlistDialog
        open={!!pickerStock}
        onOpenChange={(o) => !o && setPickerStock(null)}
        symbol={pickerStock.symbol}
        name={pickerStock.name}
      />
    )}
    </>
  );
}
