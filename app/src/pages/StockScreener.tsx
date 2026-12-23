import { RollingNumber } from "@/components/shared/RollingNumber";
import { useEffect, useMemo, useState } from "react";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { useQuery } from "@tanstack/react-query";
import { useNavigate, useSearchParams } from "react-router-dom";
import { ArrowLeft, Download, Save, SlidersHorizontal, X, Zap } from "lucide-react";
import { screenerApi } from "@/api/screenerApi";
import { fetchScreenerPresets, runScreenerPreset } from "@/api/moomooEngine";
import { useLiveQuotes } from "@/hooks/useLiveQuotes";
import { useStockDirectory } from "@/hooks/useStockDirectory";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import "./markets.css";

type Filters = {
  sector: string;
  minPrice: string;
  maxPrice: string;
  minChange: string;
  maxChange: string;
  minYield: string;
  maxPe: string;
  minCap: string;
  minVolume: string;
  minRoe: string;
  minMargin: string;
  maxDebt: string;
  maxPb: string;
};
const empty: Filters = {
  sector: "All",
  minPrice: "",
  maxPrice: "",
  minChange: "",
  maxChange: "",
  minYield: "",
  maxPe: "",
  minCap: "",
  minVolume: "",
  minRoe: "",
  minMargin: "",
  maxDebt: "",
  maxPb: "",
};
const QUICK_FILTER_PARAMS: Record<string, Partial<Filters>> = {
  undervalued: { maxPe: "10", maxPb: "1.5" },
  growth: { minRoe: "15", minMargin: "10" },
  dividends: { minYield: "5" },
  health: { maxDebt: "1.5", minRoe: "10" },
};
type Saved = { name: string; filters: Filters };
function readSaved(): Saved[] {
  try {
    const data = JSON.parse(
      localStorage.getItem("continua:screeners:v1") ?? "[]",
    );
    return Array.isArray(data)
      ? data
          .filter(
            (s) =>
              typeof s?.name === "string" &&
              s.filters &&
              Object.keys(empty).every((k) => typeof s.filters[k] === "string"),
          )
          .slice(0, 20)
      : [];
  } catch {
    return [];
  }
}
export function StockScreener() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [filters, setFilters] = useState<Filters>({ ...empty }),
    [activePreset, setActivePreset] = useState<string | null>(() => searchParams.get("preset")),
    [category, setCategory] = useState("Market"),
    [search, setSearch] = useState(""),
    [name, setName] = useState(""),
    [saved, setSaved] = useState(readSaved),
    [sort, setSort] = useState("change"),
    [ascending, setAscending] = useState(false);

  useEffect(() => {
    const presetParam = searchParams.get("preset");
    const filterParam = searchParams.get("filter");
    if (presetParam) {
      setActivePreset(presetParam);
      setFilters({ ...empty });
    } else if (filterParam && QUICK_FILTER_PARAMS[filterParam]) {
      setActivePreset(null);
      setFilters({ ...empty, ...QUICK_FILTER_PARAMS[filterParam] });
    }
  }, [searchParams]);

  const { directory, symbols } = useStockDirectory();
  const { quotes } = useLiveQuotes(symbols, "NSE");
  const research = useQuery({
    queryKey: ["continua", "market-screener"],
    queryFn: () => screenerApi.run({ limit: 200 }),
    staleTime: 300_000,
    retry: 1,
  });
  const presetsQuery = useQuery({
    queryKey: ["continua", "moomoo-screener-presets"],
    queryFn: fetchScreenerPresets,
    staleTime: 300_000,
    retry: 1,
  });
  const presetRunQuery = useQuery({
    queryKey: ["continua", "moomoo-screener-preset-run", activePreset],
    queryFn: () => runScreenerPreset(activePreset!),
    enabled: Boolean(activePreset),
    staleTime: 120_000,
    retry: 1,
  });
  const presetSymbols = useMemo(() => {
    if (!activePreset || !Array.isArray(presetRunQuery.data)) return null;
    return new Set(presetRunQuery.data.map((item) => item.symbol.toUpperCase()));
  }, [activePreset, presetRunQuery.data]);
  const rows = useMemo(() => {
    const lookup = new Map((research.data ?? []).map((r) => [r.symbol, r]));
    return directory.map(({symbol,name,sector,aliases}) => {
      const q = quotes[symbol],
        r = lookup.get(symbol);
      return {
        symbol,
        name,
        sector,
        aliases,
        price: q?.lastPrice ?? null,
        change: q?.changePercent ?? null,
        volume: q?.volume ?? null,
        cap: q?.marketCap ?? r?.marketCap ?? null,
        pe: r?.pe ?? null,
        yield: r?.dividendYield == null ? null : r.dividendYield * 100,
        score: r?.afriScore ?? null,
        roe: r?.roe == null ? null : r.roe * 100,
        margin: r?.netMargin == null ? null : r.netMargin * 100,
        debt: r?.debtToEquity ?? null,
        pb: r?.pb ?? null,
      };
    });
  }, [quotes, research.data, directory]);
  const debouncedSearch = useDebouncedValue(search, 250);
  const result = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase();
    return rows
      .filter((r) => {
        if (presetSymbols && !presetSymbols.has(r.symbol.toUpperCase())) return false;
        if (filters.sector !== "All" && r.sector !== filters.sector) return false;
        if (q && !`${r.symbol} ${r.aliases.join(' ')} ${r.name}`.toLowerCase().includes(q))
          return false;
        const bounds: [keyof Filters, number | null, boolean, number][] = [
          ["minPrice", r.price, true, 1],
          ["maxPrice", r.price, false, 1],
          ["minChange", r.change, true, 1],
          ["maxChange", r.change, false, 1],
          ["minYield", r.yield, true, 1],
          ["maxPe", r.pe, false, 1],
          ["minCap", r.cap, true, 1e9],
          ["minVolume", r.volume, true, 1],
          ["minRoe", r.roe, true, 1],
          ["minMargin", r.margin, true, 1],
          ["maxDebt", r.debt, false, 1],
          ["maxPb", r.pb, false, 1],
        ];
        return bounds.every(
          ([key, value, min, scale]) =>
            filters[key] === "" ||
            (Number.isFinite(Number(filters[key])) &&
              value != null &&
              (key !== "maxPe" || value > 0) &&
              (min
                ? value >= Number(filters[key]) * scale
                : value <= Number(filters[key]) * scale)),
        );
      })
      .sort((a, b) => {
        const av = a[sort as "change"],
          bv = b[sort as "change"];
        if (av == null) return bv == null ? 0 : 1;
        if (bv == null) return -1;
        return (av - bv) * (ascending ? 1 : -1);
      });
  }, [rows, filters, debouncedSearch, sort, ascending, presetSymbols]);
  const change = (key: keyof Filters, value: string) => {
    setActivePreset(null);
    setFilters((f) => ({ ...f, [key]: value }));
  };
  const number = (value: number | null) =>
    value == null
      ? "—"
      : value.toLocaleString(undefined, { maximumFractionDigits: 2 });
  const exportCsv = () => {
    const csv = [
      "Symbol,Company,Price KES,Change %,Volume,Market cap KES,PE,Dividend yield %,C score",
      ...result.map((r) =>
        [
          r.symbol,
          `"${r.name.replaceAll('"', '""')}"`,
          r.price ?? "",
          r.change ?? "",
          r.volume ?? "",
          r.cap ?? "",
          r.pe ?? "",
          r.yield ?? "",
          r.score ?? "",
        ].join(","),
      ),
    ].join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "continua-screen.csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const fields: Record<string, [keyof Filters, string][]> = {
    Market: [
      ["minPrice", "Min price · KES"],
      ["maxPrice", "Max price · KES"],
      ["minChange", "Min change · %"],
      ["maxChange", "Max change · %"],
    ],
    Valuation: [
      ["maxPe", "Maximum positive P/E"],
      ["minCap", "Min market cap · KES billions"],
      ["maxPb", "Maximum P/B"],
    ],
    Income: [["minYield", "Min dividend yield · %"]],
    Activity: [["minVolume", "Minimum volume · shares"]],
    Profitability: [
      ["minRoe", "Minimum ROE · %"],
      ["minMargin", "Minimum net margin · %"],
    ],
    Health: [["maxDebt", "Maximum debt / equity"]],
  };
  return (
    <div className="page-canvas market-desk pb-24">
      <header className="market-detail-header">
        <Button
          variant="ghost"
          size="icon"
          aria-label="Back to markets"
          onClick={() => navigate("/markets")}
        >
          <ArrowLeft className="h-5 w-5" />
        </Button>
        <h1>Stock Screener</h1>
      </header>
      <main className="px-4 py-6 space-y-5">
        <div>
          <p className="section-eyebrow">NSE research lab</p>
          <h2 className="mt-2">Find your own shortlist.</h2>
          <p className="market-note">
            Combine market, valuation, income and activity criteria. Missing
            metrics never qualify for an active numeric filter.
          </p>
        </div>
        <div className="space-y-2.5">
          <div className="market-tool-rail">
            {[
              ["Gainers", { minChange: "0.01" }],
              ["Income", { minYield: "5" }],
              ["Value", { maxPe: "10" }],
              ["Banking", { sector: "Banking" }],
            ].map(([label, preset]) => (
              <Button
                key={label as string}
                variant="outline"
                onClick={() => {
                  setActivePreset(null);
                  setSearchParams({}, { replace: true });
                  setFilters({ ...empty, ...(preset as Partial<Filters>) });
                }}
              >
                {label as string}
              </Button>
            ))}
          </div>
          {!!presetsQuery.data?.length && (
            <div className="space-y-1.5">
              <p className="text-[0.6875rem] font-semibold uppercase tracking-wider text-primary">
                Moomoo Strategy Presets
              </p>
              <div className="flex flex-wrap gap-1.5">
                {presetsQuery.data.map((p) => {
                  const isActive = activePreset === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      title={p.description}
                      onClick={() => {
                        if (isActive) {
                          setActivePreset(null);
                          setSearchParams({}, { replace: true });
                        } else {
                          setActivePreset(p.id);
                          setFilters({ ...empty });
                          setSearchParams({ preset: p.id }, { replace: true });
                        }
                      }}
                      className={`rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${
                        isActive
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-border/80 bg-card text-foreground hover:border-primary/60 hover:text-primary"
                      }`}
                    >
                      {p.name}
                    </button>
                  );
                })}
              </div>
              {activePreset && (
                <div className="flex items-center justify-between gap-2 rounded-xl border border-primary/25 bg-primary/8 px-3 py-2 text-xs">
                  <span className="text-foreground">
                    Active strategy:{" "}
                    <strong className="text-primary">
                      {presetsQuery.data.find((p) => p.id === activePreset)?.name ?? activePreset}
                    </strong>
                    {presetRunQuery.isFetching ? " · Screening NSE…" : ""}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setActivePreset(null);
                      setSearchParams({}, { replace: true });
                    }}
                    className="font-semibold text-primary hover:underline"
                  >
                    Clear
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
        <Input
          aria-label="Search screener"
          placeholder="Company or symbol…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <div className="border-y py-4">
          <div className="flex justify-between items-center">
            <h3 className="flex items-center gap-2">
              <SlidersHorizontal className="h-4 w-4" />
              Filter builder
            </h3>
            <Button
              variant="ghost"
              onClick={() => {
                setActivePreset(null);
                setSearchParams({}, { replace: true });
                setFilters({ ...empty });
              }}
            >
              Reset
            </Button>
          </div>
          <div className="market-choices">
            {Object.keys(fields).map((c) => (
              <button
                key={c}
                className={`pill-tab ${c === category ? "contrast-active" : ""}`}
                onClick={() => setCategory(c)}
              >
                {c}
              </button>
            ))}
          </div>
          <label className="block text-xs mb-4">
            Sector
            <select
              aria-label="Sector"
              className="block w-full bg-background border rounded-full p-3 mt-2"
              value={filters.sector}
              onChange={(e) => change("sector", e.target.value)}
            >
              {["All", ...new Set(rows.map((r) => r.sector))].map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
          <div className="grid grid-cols-2 gap-4">
            {fields[category].map(([key, label]) => (
              <label className="text-xs" key={key}>
                {label}
                <Input
                  type="number"
                  min={key.toLowerCase().includes("change") ? undefined : 0}
                  step="any"
                  aria-label={label}
                  className="mt-2"
                  value={filters[key]}
                  onChange={(e) => change(key, e.target.value)}
                />
              </label>
            ))}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {Object.entries(filters)
            .filter(([k, v]) => (k === "sector" ? v !== "All" : v !== ""))
            .map(([k, v]) => (
              <Button
                key={k}
                variant="outline"
                size="sm"
                onClick={() =>
                  change(k as keyof Filters, k === "sector" ? "All" : "")
                }
              >
                {k}: {v}
                <X className="ml-2 h-3 w-3" />
              </Button>
            ))}
        </div>
        <div className="flex flex-wrap gap-2">
          <Input
            className="flex-1 min-w-40"
            aria-label="Screen name"
            placeholder="Name this screen"
            maxLength={60}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <Button
            variant="outline"
            disabled={!name.trim()}
            onClick={() => {
              const next = [
                { name: name.trim(), filters: { ...filters } },
                ...saved.filter((s) => s.name !== name.trim()),
              ].slice(0, 20);
              try {
                localStorage.setItem(
                  "continua:screeners:v1",
                  JSON.stringify(next),
                );
                setSaved(next);
                setName("");
              } catch {
                /* Storage unavailable: do not claim saved. */
              }
            }}
          >
            <Save className="h-4 w-4 mr-2" />
            Save
          </Button>
          <Button variant="ghost" onClick={exportCsv}>
            <Download className="h-4 w-4 mr-2" />
            CSV
          </Button>
        </div>
        {!!saved.length && (
          <div>
            <p className="market-note">Saved on this device</p>
            <div className="flex flex-wrap gap-2">
              {saved.map((s) => (
                <div key={s.name} className="flex">
                  <Button
                    variant="outline"
                    onClick={() => {
                      setActivePreset(null);
                      setFilters({ ...s.filters });
                    }}
                  >
                    {s.name}
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Delete saved screen ${s.name}`}
                    onClick={() => {
                      const next = saved.filter((x) => x.name !== s.name);
                      try {
                        localStorage.setItem(
                          "continua:screeners:v1",
                          JSON.stringify(next),
                        );
                        setSaved(next);
                      } catch {
                        /* storage unavailable */
                      }
                    }}
                  >
                    <X className="h-3 w-3" />
                  </Button>
                </div>
              ))}
            </div>
          </div>
        )}
        <div className="flex justify-between">
          <h3><RollingNumber value={result.length} /> matching stocks</h3>
          <Button variant="ghost" onClick={() => navigate("/compare")}>
            Compare →
          </Button>
        </div>
        <div className="market-table-scroll">
          <table className="market-table">
            <thead>
              <tr>
                <th>Company</th>
                {[
                  ["price", "Price · KES"],
                  ["change", "Change %"],
                  ["volume", "Volume"],
                  ["cap", "Market cap"],
                  ["pe", "P/E"],
                  ["yield", "Yield %"],
                  ["score", "C score"],
                ].map(([key, label]) => (
                  <th key={key}>
                    <button
                      onClick={() => {
                        setSort(key);
                        setAscending(sort === key ? !ascending : false);
                      }}
                    >
                      {label} {sort === key ? (ascending ? "↑" : "↓") : "↕"}
                    </button>
                  </th>
                ))}
                <th>Engine</th>
              </tr>
            </thead>
            <tbody>
              {result.map((r) => (
                <tr key={r.symbol}>
                  <th>
                    <button onClick={() => navigate(`/stock/${r.symbol}`)}>
                      {r.symbol}
                      <small>{r.name}</small>
                    </button>
                  </th>
                  <td>{number(r.price)}</td>
                  <td
                    className={
                      r.change == null || r.change === 0
                        ? "text-muted-foreground"
                        : r.change < 0
                          ? "text-bear"
                          : "text-bull"
                    }
                  >
                    {r.change == null ? "—" : `${r.change > 0 ? "+" : ""}${number(r.change)}%`}
                  </td>
                  <td>{number(r.volume)}</td>
                  <td>{number(r.cap)}</td>
                  <td>{number(r.pe)}</td>
                  <td>{number(r.yield)}</td>
                  <td>{number(r.score)}</td>
                  <td>
                    <button
                      type="button"
                      aria-label={`Open ${r.symbol} in Engine`}
                      onClick={() => navigate(`/engine?symbol=${encodeURIComponent(r.symbol)}&tool=Briefing`)}
                      className="inline-flex items-center gap-1 rounded-full bg-primary/12 px-2 py-1 text-[0.6875rem] font-semibold text-primary hover:bg-primary/20"
                    >
                      <Zap className="h-3 w-3" />
                      Engine
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!result.length && (
          <p className="market-empty">
            No matches. Widen or reset the filters.
          </p>
        )}
        {research.isError && (
          <p className="market-error">
            Research ratios could not load.{" "}
            <Button variant="ghost" onClick={() => void research.refetch()}>
              Retry ratios
            </Button>
          </p>
        )}
      </main>
    </div>
  );
}
