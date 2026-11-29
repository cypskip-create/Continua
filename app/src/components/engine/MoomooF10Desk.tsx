import { useQuery } from "@tanstack/react-query";
import { Building2, Gauge, Loader2, ShieldCheck } from "lucide-react";
import { fetchF10Analytics } from "@/api/moomooEngine";
import { RollingNumber } from "@/components/shared/RollingNumber";

interface DuPontRow {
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

interface EfficiencyRow {
  fiscalYear?: number | null;
  periodEnd?: string | null;
  cashConversionRatio?: number | null;
  fcfMarginPercent?: number | null;
  sustainableGrowthRatePercent?: number | null;
  retentionRatioPercent?: number | null;
  debtToAssetsPercent?: number | null;
  netDebt?: number | null;
}

interface BandMetric {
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

interface F10Payload {
  symbol: string;
  exchange: string;
  generatedAt?: string;
  sectorKind?: string;
  yearsObserved?: number;
  economicMoat?: string | null;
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

function ValuationBandTrack({ label, band }: { label: string; band: BandMetric }) {
  const pct = Math.max(0, Math.min(100, band.percentileRank ?? 50));
  const zoneColor =
    band.zone === "Deep Value" || band.zone === "Below Median" || pct <= 25
      ? "#00A870"
      : band.zone === "Elevated" || band.zone === "Above Median" || pct >= 75
        ? "#E02D48"
        : "#FF771C";
  return (
    <div className="rounded-xl border border-border/60 bg-background/80 p-3.5">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-xs font-bold">{label}</span>
        <span className="text-xs font-semibold tabular-nums" style={{ color: zoneColor }}>
          {band.current != null ? `${band.current.toFixed(2)}×` : "—"}
          {band.zone ? ` · ${band.zone}` : ""}
        </span>
      </div>
      <div className="relative mt-3 h-2.5 w-full rounded-full bg-gradient-to-r from-bull/40 via-[#FF771C]/35 to-bear/45">
        <div
          className="absolute top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-background shadow"
          style={{ left: `${pct}%`, backgroundColor: zoneColor }}
          title={`Percentile ${pct.toFixed(0)}%`}
        />
      </div>
      <div className="mt-2 flex justify-between text-[0.625rem] text-muted-foreground tabular-nums">
        <span>Min {fmt(band.min, "×")}</span>
        <span>Median {fmt(band.median, "×")}</span>
        <span>Max {fmt(band.max, "×")}</span>
      </div>
      {band.percentileRank != null && (
        <p className="mt-1 text-[0.625rem] text-muted-foreground tabular-nums">
          {band.percentileRank.toFixed(0)}th percentile · {band.observations ?? 0} obs
        </p>
      )}
    </div>
  );
}

export function MoomooF10Desk({
  symbol,
  exchange = "NSE",
}: {
  symbol: string;
  exchange?: string;
}) {
  const query = useQuery({
    queryKey: ["continua", "moomoo-f10", exchange, symbol],
    queryFn: () => fetchF10Analytics<F10Payload>(symbol, exchange),
    staleTime: 120_000,
    retry: 1,
  });

  if (query.isLoading) {
    return (
      <div className="flex items-center gap-2 py-8 text-xs text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin text-[#FF771C]" />
        Loading Moomoo F10 DuPont decomposition, valuation bands &amp; moat diagnostics…
      </div>
    );
  }

  if (query.isError || !query.data) {
    return (
      <p className="py-4 text-xs text-muted-foreground">
        F10 deep fundamentals are not available yet for {symbol}. Ensure annual financial statements are recorded.
      </p>
    );
  }

  const data = query.data;
  const dupontRows = [...(data.dupont ?? [])].reverse();
  const latestDupont = dupontRows[0] ?? null;
  const latestEff = (data.efficiency ?? []).at(-1) ?? null;
  const bands = Object.entries(data.valuationBands ?? {}).filter(
    (entry): entry is [string, BandMetric] =>
      entry[1] != null && (entry[1].current != null || entry[1].median != null),
  );

  return (
    <div className="space-y-6">
      {/* Moat & Operational Efficiency Summary */}
      <section className="space-y-4 rounded-2xl border border-border/70 bg-card/40 p-4 sm:p-5" aria-label="F10 Operational Efficiency and Moat">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-[0.625rem] font-semibold uppercase tracking-[0.14em] text-[#FF771C]">
              Moomoo F10 Institutional Fundamentals
            </p>
            <h3 className="flex items-center gap-2 text-base font-bold tracking-tight">
              <Building2 className="h-4 w-4 text-[#FF771C]" />
              Quality, Efficiency &amp; Economic Moat · {symbol}
            </h3>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#FF771C]/40 bg-[#FF771C]/10 px-3 py-1 text-xs font-bold text-[#FF771C] tabular-nums">
            <ShieldCheck className="h-3.5 w-3.5" />
            Moat: {data.economicMoat ?? "Pending ≥3y ROE"} ·{" "}
            <RollingNumber value={data.yearsObserved ?? dupontRows.length} />y
          </span>
        </div>

        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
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
            <div key={label} className="rounded-xl border border-border/60 bg-background/80 p-3">
              <p className="text-[0.625rem] text-muted-foreground">{label}</p>
              <p className="mt-0.5 text-sm font-bold tabular-nums">{val}</p>
            </div>
          ))}
        </div>

        {data.basis && <p className="text-[0.625rem] text-muted-foreground">{data.basis}</p>}
      </section>

      {/* Historical Valuation Bands */}
      {bands.length > 0 && (
        <section className="space-y-3 rounded-2xl border border-border/70 bg-card/40 p-4 sm:p-5" aria-label="Historical Valuation Bands">
          <h3 className="flex items-center gap-2 text-sm font-bold">
            <Gauge className="h-4 w-4 text-[#FF771C]" />
            Historical Valuation Band Percentiles (5Y)
          </h3>
          <div className="grid gap-3 sm:grid-cols-3">
            {bands.map(([key, band]) => (
              <ValuationBandTrack key={key} label={key.toUpperCase()} band={band} />
            ))}
          </div>
        </section>
      )}

      {/* DuPont 3-Factor & 5-Factor ROE Table */}
      {dupontRows.length > 0 && (
        <section className="space-y-3 rounded-2xl border border-border/70 bg-card/40 p-4 sm:p-5" aria-label="DuPont ROE Decomposition">
          <div>
            <h3 className="text-sm font-bold">DuPont ROE Decomposition (3-Factor &amp; 5-Factor)</h3>
            <p className="text-xs text-muted-foreground">
              ROE = Net Profit Margin × Asset Turnover × Equity Multiplier
            </p>
          </div>
          <div
            tabIndex={0}
            role="region"
            aria-label="DuPont ROE Decomposition table"
            className="overflow-x-auto rounded-xl border border-border/60 bg-background/80"
          >
            <table className="w-full text-xs tabular-nums" style={{ minWidth: "560px" }}>
              <thead className="bg-muted/40 text-[0.625rem] uppercase text-muted-foreground">
                <tr>
                  <th className="px-3 py-2.5 text-left">Fiscal Year</th>
                  <th className="px-3 py-2.5 text-right">ROE</th>
                  <th className="px-3 py-2.5 text-right">Net Margin</th>
                  <th className="px-3 py-2.5 text-right">Asset Turnover</th>
                  <th className="px-3 py-2.5 text-right">Equity Multiplier</th>
                  <th className="px-3 py-2.5 text-right">Tax Burden</th>
                  <th className="px-3 py-2.5 text-right">Interest Burden</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/50">
                {dupontRows.map((r, i) => (
                  <tr key={r.fiscalYear ?? i}>
                    <th className="px-3 py-2 text-left font-semibold">FY{r.fiscalYear ?? "—"}</th>
                    <td className="px-3 py-2 text-right font-bold text-[#FF771C]">{fmt(r.roePercent, "%")}</td>
                    <td className="px-3 py-2 text-right">{fmt(r.netMarginPercent, "%")}</td>
                    <td className="px-3 py-2 text-right">{fmt(r.assetTurnover, "×")}</td>
                    <td className="px-3 py-2 text-right">{fmt(r.equityMultiplier, "×")}</td>
                    <td className="px-3 py-2 text-right">{fmt(r.taxBurden, "×")}</td>
                    <td className="px-3 py-2 text-right">{fmt(r.interestBurden, "×")}</td>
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
