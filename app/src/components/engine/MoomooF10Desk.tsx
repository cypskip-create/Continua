import { useQuery } from "@tanstack/react-query";
import { Building2, Gauge, Loader2, ShieldCheck } from "lucide-react";
import { fetchF10Analytics } from "@/api/moomooEngine";
import { RollingNumber } from "@/components/shared/RollingNumber";

export interface DuPontRow {
  fiscalYear?: number | null;
  periodEnd?: string | null;
  currency?: string | null;
  roePercent?: number | null;
  netMarginPercent?: number | null;
  assetTurnover?: number | null;
  equityMultiplier?: number | null;
  taxBurden?: number | null;
  interestBurden?: number | null;
  ebitMarginPercent?: number | null;
}

export interface EfficiencyRow {
  fiscalYear?: number | null;
  periodEnd?: string | null;
  cashConversionRatio?: number | null;
  fcfMarginPercent?: number | null;
  sustainableGrowthRatePercent?: number | null;
  retentionRatioPercent?: number | null;
  debtToAssetsPercent?: number | null;
  netDebt?: number | null;
}

export interface BandMetric {
  observations?: number;
  current?: number | null;
  percentileRank?: number | null;
  zone?: string | null;
  min?: number | null;
  p20?: number | null;
  median?: number | null;
  p80?: number | null;
  max?: number | null;
  mean?: number | null;
}

export interface F10Payload {
  symbol: string;
  exchange: string;
  generatedAt?: string;
  sectorKind?: string;
  yearsObserved?: number;
  economicMoat?: string | null;
  financialHealth?: string | null;
  capitalAllocation?: string | null;
  uncertainty?: string | null;
  bullsSay?: string[];
  bearsSay?: string[];
  averageRoePercent?: number | null;
  averageNetMarginPercent?: number | null;
  averageCashConversion?: number | null;
  dupont?: DuPontRow[];
  efficiency?: EfficiencyRow[];
  valuationBands?: Record<string, BandMetric | null>;
  basis?: string;
}

const fmt = (val: number | null | undefined, suffix = "") =>
  val == null || !Number.isFinite(Number(val)) ? "—" : `${Number(val).toFixed(2)}${suffix}`;

export function useDeepFundamentals(symbol: string, exchange = "NSE") {
  return useQuery({
    queryKey: ["continua", "moomoo-f10", exchange, symbol],
    queryFn: () => fetchF10Analytics<F10Payload>(symbol, exchange),
    enabled: !!symbol,
    staleTime: 120_000,
    retry: 1,
  });
}

export function ValuationBandTrack({ label, band }: { label: string; band: BandMetric }) {
  const pct = Math.max(0, Math.min(100, band.percentileRank ?? 50));
  const zoneColor =
    band.zone === "Deep Value" || band.zone === "Below Median" || pct <= 25
      ? "#00A870"
      : band.zone === "Elevated" || band.zone === "Above Median" || pct >= 75
        ? "#E02D48"
        : "hsl(var(--primary))";
  return (
    <div className="py-2.5">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-xs font-bold">{label}</span>
        <span className="text-xs font-semibold tabular-nums" style={{ color: zoneColor }}>
          {band.current != null ? `${band.current.toFixed(2)}×` : "—"}
          {band.zone ? ` · ${band.zone}` : ""}
        </span>
      </div>
      <div className="relative mt-2.5 h-2 w-full rounded-full bg-gradient-to-r from-bull/45 via-primary/40 to-bear/45">
        <div
          className="absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-background"
          style={{ left: `${pct}%`, backgroundColor: zoneColor }}
          title={`Percentile ${pct.toFixed(0)}%`}
        />
      </div>
      <div className="mt-1.5 flex justify-between text-[0.625rem] text-muted-foreground tabular-nums">
        <span>Min {fmt(band.min, "×")}</span>
        <span>Median {fmt(band.median, "×")}</span>
        <span>Max {fmt(band.max, "×")}</span>
      </div>
      {band.percentileRank != null && (
        <p className="mt-0.5 text-[0.625rem] text-muted-foreground tabular-nums">
          {band.percentileRank.toFixed(0)}th percentile · {band.observations ?? 0} obs
        </p>
      )}
    </div>
  );
}

export function MoomooF10Desk({
  symbol,
  exchange = "NSE",
  mode = "all",
}: {
  symbol: string;
  exchange?: string;
  mode?: "all" | "moat" | "bands" | "dupont";
}) {
  const query = useDeepFundamentals(symbol, exchange);

  if (query.isLoading) {
    return (
      <div className="flex items-center gap-2 py-5 text-xs text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin text-primary" />
        Loading DuPont decomposition, valuation bands &amp; quality metrics…
      </div>
    );
  }

  if (query.isError || !query.data) {
    if (mode !== "all") return null;
    return (
      <div className="flex items-center justify-between gap-2 py-3 text-xs text-muted-foreground">
        <span>Deep fundamentals are not available yet for {symbol}. Ensure annual financial statements are recorded.</span>
        {query.isError && (
          <button type="button" onClick={() => query.refetch()} className="text-primary font-semibold hover:underline shrink-0">
            Retry
          </button>
        )}
      </div>
    );
  }

  const data = query.data as typeof query.data & { sectorKind?: string; bullsSay?: string[]; bearsSay?: string[] };
  const dupontRows = [...(data.dupont ?? [])].reverse();
  const latestDupont = dupontRows[0] ?? null;
  const latestEff = (data.efficiency ?? []).at(-1) ?? null;
  const bands = Object.entries(data.valuationBands ?? {}).filter(
    (entry): entry is [string, BandMetric] =>
      entry[1] != null && (entry[1].current != null || entry[1].median != null),
  );
  const bullsSay = Array.isArray(data.bullsSay) ? data.bullsSay : [];
  const bearsSay = Array.isArray(data.bearsSay) ? data.bearsSay : [];

  const showMoat = mode === "all" || mode === "moat";
  const showBands = mode === "all" || mode === "bands";
  const showDupont = mode === "all" || mode === "dupont";

  return (
    <div className="divide-y divide-border/50">
      {/* Quality & Economic Moat Summary */}
      {showMoat && (
        <section className="space-y-4 py-4" aria-label="Operational Efficiency and Moat">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-[0.625rem] font-semibold uppercase tracking-[0.12em] text-primary">
                Quality &amp; Moat Diagnostics {data.sectorKind === "financial" ? "· Banking / Financial Model" : ""}
              </p>
              <h3 className="flex items-center gap-2 text-sm font-bold tracking-tight">
                <Building2 className="h-4 w-4 text-primary" />
                Efficiency &amp; Economic Moat · {symbol}
              </h3>
            </div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/12 px-3 py-1 text-xs font-bold text-primary tabular-nums">
              <ShieldCheck className="h-3.5 w-3.5" />
              Moat: {data.economicMoat ?? "Pending ≥3y ROE"} ·{" "}
              <RollingNumber value={data.yearsObserved ?? dupontRows.length} />y
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {[
              ["Economic Moat", data.economicMoat ?? "Pending"],
              ["Financial Health", data.financialHealth ?? "Pending"],
              ["Capital Allocation", data.capitalAllocation ?? "Not Rated"],
              ["Uncertainty", data.uncertainty ?? "Pending"],
            ].map(([pillar, grade]) => (
              <div key={pillar} className="rounded-xl border border-border/60 bg-muted/25 px-3 py-2">
                <p className="text-[0.625rem] uppercase tracking-wide text-muted-foreground">{pillar}</p>
                <p className="mt-0.5 text-xs font-bold text-foreground">{grade}</p>
              </div>
            ))}
          </div>

          {(bullsSay.length > 0 || bearsSay.length > 0) && (
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-bull/25 bg-bull/5 p-3 space-y-1.5">
                <p className="text-[0.6875rem] font-bold uppercase tracking-wider text-bull">Bulls Say (Recorded Strengths)</p>
                {bullsSay.length > 0 ? (
                  <ul className="space-y-1 text-xs text-foreground/90 list-disc pl-4">
                    {bullsSay.map((point, idx) => <li key={idx}>{point}</li>)}
                  </ul>
                ) : (
                  <p className="text-xs text-muted-foreground">No standout multi-year bull criteria met yet.</p>
                )}
              </div>
              <div className="rounded-xl border border-bear/25 bg-bear/5 p-3 space-y-1.5">
                <p className="text-[0.6875rem] font-bold uppercase tracking-wider text-bear">Bears Say (Recorded Risks)</p>
                {bearsSay.length > 0 ? (
                  <ul className="space-y-1 text-xs text-foreground/90 list-disc pl-4">
                    {bearsSay.map((point, idx) => <li key={idx}>{point}</li>)}
                  </ul>
                ) : (
                  <p className="text-xs text-muted-foreground">No structural multi-year risk flags triggered.</p>
                )}
              </div>
            </div>
          )}

          <dl className="grid grid-cols-2 gap-x-4 gap-y-3 border-y border-border/50 py-3 sm:grid-cols-4">
            {[
              ["5Y Avg ROE", fmt(data.averageRoePercent, "%")],
              ["5Y Avg Net Margin", fmt(data.averageNetMarginPercent, "%")],
              ["3Y Cash Conversion", fmt(data.averageCashConversion, "×")],
              ["Latest FCF Margin", fmt(latestEff?.fcfMarginPercent, "%")],
              ["Sustainable Growth", fmt(latestEff?.sustainableGrowthRatePercent, "%")],
              ["Retention Ratio", fmt(latestEff?.retentionRatioPercent, "%")],
              ["Debt / Assets", fmt(latestEff?.debtToAssetsPercent, "%")],
              ["Latest EBIT Margin", fmt(latestDupont?.ebitMarginPercent, "%")],
            ].map(([label, val]) => (
              <div key={label}>
                <dt className="text-[0.625rem] text-muted-foreground">{label}</dt>
                <dd className="mt-0.5 text-sm font-bold tabular-nums">{val}</dd>
              </div>
            ))}
          </dl>

          {data.basis && <p className="text-[0.625rem] text-muted-foreground">{data.basis}</p>}
        </section>
      )}

      {/* Historical Valuation Bands */}
      {showBands && bands.length > 0 && (
        <section className="space-y-3 py-4" aria-label="Historical Valuation Bands">
          <h4 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-muted-foreground">
            <Gauge className="h-3.5 w-3.5 text-primary" />
            5-Year Valuation Band Percentiles
          </h4>
          <div className="grid gap-x-6 gap-y-2 divide-y divide-border/40 sm:grid-cols-3 sm:divide-y-0">
            {bands.map(([key, band]) => (
              <ValuationBandTrack key={key} label={key.toUpperCase()} band={band} />
            ))}
          </div>
        </section>
      )}

      {/* DuPont 3-Factor & 5-Factor ROE Table */}
      {showDupont && dupontRows.length > 0 && (
        <section className="space-y-3 py-4" aria-label="DuPont ROE Decomposition">
          <div>
            <h4 className="text-sm font-bold">DuPont ROE Decomposition (3-Factor &amp; 5-Factor)</h4>
            <p className="text-xs text-muted-foreground">
              ROE = Net Profit Margin × Asset Turnover × Equity Multiplier
            </p>
          </div>
          <div
            tabIndex={0}
            role="region"
            aria-label="DuPont ROE Decomposition table"
            className="overflow-x-auto border-t border-border/50"
          >
            <table className="w-full text-xs tabular-nums" style={{ minWidth: "560px" }}>
              <thead className="text-[0.625rem] uppercase text-muted-foreground">
                <tr className="border-b border-border/50">
                  <th className="py-2 pr-3 text-left font-medium">Fiscal Year</th>
                  <th className="px-2 py-2 text-right font-medium">ROE</th>
                  <th className="px-2 py-2 text-right font-medium">Net Margin</th>
                  <th className="px-2 py-2 text-right font-medium">Asset Turnover</th>
                  <th className="px-2 py-2 text-right font-medium">Equity Multiplier</th>
                  <th className="px-2 py-2 text-right font-medium">Tax Burden</th>
                  <th className="py-2 pl-2 text-right font-medium">Interest Burden</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/40">
                {dupontRows.map((r, i) => (
                  <tr key={r.fiscalYear ?? i}>
                    <th className="py-2 pr-3 text-left font-semibold">FY{r.fiscalYear ?? "—"}</th>
                    <td className="px-2 py-2 text-right font-bold text-primary">{fmt(r.roePercent, "%")}</td>
                    <td className="px-2 py-2 text-right">{fmt(r.netMarginPercent, "%")}</td>
                    <td className="px-2 py-2 text-right">{fmt(r.assetTurnover, "×")}</td>
                    <td className="px-2 py-2 text-right">{fmt(r.equityMultiplier, "×")}</td>
                    <td className="px-2 py-2 text-right">{fmt(r.taxBurden, "×")}</td>
                    <td className="py-2 pl-2 text-right">{fmt(r.interestBurden, "×")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
