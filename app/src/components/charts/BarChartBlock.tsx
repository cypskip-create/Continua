import { RollingNumber } from "@/components/shared/RollingNumber";
import { FUNDAMENTAL_BAR_SIZE } from "@/lib/financialPresentation";
import { useMemo, useState } from "react";
import {
  ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Cell,
} from "recharts";
import { axisStyle } from "@/lib/chartPalette";
import {
  ChartPeriod, lastAnnual, lastQuarterly, ANNUAL_PERIODS, QUARTERLY_PERIODS,
} from "@/lib/chartPeriods";

export interface BarSeries {
  key: string;
  label: string;
  color: string;
}

interface Props {
  /** Section eyebrow shown above the chart. */
  title: string;
  /** Annual rows (full history — trimmed internally to ANNUAL_PERIODS). */
  annual: any[];
  /** Shows the Annual / Quarterly toggle when opted in. */
  allowQuarterly?: boolean;
  /** Real quarterly rows (from a quarterly-period financials fetch). */
  quarterly?: any[];
  xKey: string;
  series: BarSeries[];
  /** Y axis tick formatter. */
  yFmt?: (v: number) => string;
  /** Readout value formatter. */
  valueFmt?: (v: any, s: BarSeries) => string;
  /** Per-row colour override (e.g. forecast bars, beat/miss bars). */
  colorFor?: (row: any, s: BarSeries) => string;
  height?: number;
  /** Extra control rendered to the right of the title (metric toggles etc). */
  right?: React.ReactNode;
  note?: string;
  stackId?: string;
  /** Override how many annual rows to show. */
  annualCount?: number;
}

/**
 * Uniform flat bar chart used across Fundamentals & Past Performance.
 * Readout sits cleanly ABOVE the plot (matching InlineChartContainer) and
 * every bar uses solid uniform fill with zero dimmed/glowing contrast.
 */
export function BarChartBlock({
  title, annual, allowQuarterly, quarterly, xKey, series,
  yFmt, valueFmt, colorFor, height = 260, right, note, stackId, annualCount,
}: Props) {
  const [period, setPeriod] = useState<ChartPeriod>("annual");
  const [active, setActive] = useState<number | null>(null);

  const hasQuarterly = !!quarterly && quarterly.length > 0;
  const showingEmptyQuarterly = period === "quarterly" && !hasQuarterly;

  const data = useMemo(() => {
    if (period === "quarterly") {
      return hasQuarterly ? lastQuarterly(quarterly!, QUARTERLY_PERIODS) : [];
    }
    return lastAnnual(annual, annualCount ?? ANNUAL_PERIODS);
  }, [period, annual, quarterly, hasQuarterly, annualCount]);

  const idx = active !== null && active < data.length ? active : data.length - 1;
  const row = data[idx];

  const fmt = (v: any, s: BarSeries) =>
    valueFmt ? valueFmt(v, s) : v === null || v === undefined ? "—" : String(v);

  return (
    <div>
      <div className="flex items-center justify-between gap-2 mb-2">
        <p className="text-[0.625rem] font-semibold uppercase tracking-[0.12em] text-muted-foreground">{title}</p>
        <div className="flex items-center gap-1.5">
          {right}
          {allowQuarterly && (
            <div role="tablist" aria-label="Reporting period" className="flex gap-1">
              {(["annual", "quarterly"] as const).map(value => (
                <button
                  key={value}
                  role="tab"
                  aria-selected={period === value}
                  onClick={() => { setPeriod(value); setActive(null); }}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-full ${period === value ? "contrast-active" : "text-muted-foreground"}`}
                >
                  {value === "annual" ? "Annual" : "Quarterly"}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Top value readout — positioned ABOVE the chart to match all other charts */}
      {row && !showingEmptyQuarterly && (
        <div
          className="min-h-8 flex flex-wrap items-center justify-end gap-x-3 gap-y-1 text-xs tabular-nums pb-1.5"
          aria-label="Chart values"
        >
          <span className="text-muted-foreground font-medium">{String(row[xKey])}</span>
          {series.map(s => (
            <span key={s.key} style={{ color: colorFor ? colorFor(row, s) : s.color }}>
              {s.label}: <strong><RollingNumber value={fmt(row[s.key], s)} /></strong>
            </span>
          ))}
        </div>
      )}

      <div className="border-t border-border/60 pt-3" style={{ height }}>
        {showingEmptyQuarterly ? (
          <div className="h-full flex items-center justify-center">
            <p className="text-[0.6875rem] text-muted-foreground text-center px-6">
              No quarterly figures on file for this stock yet — try Annual.
            </p>
          </div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={data}
              margin={{ top: 10, right: 6, bottom: 0, left: -14 }}
              barCategoryGap="24%"
              barGap={4}
              onClick={(s: any) => {
                if (s && typeof s.activeTooltipIndex === "number") setActive(s.activeTooltipIndex);
              }}
            >
              <XAxis dataKey={xKey} {...axisStyle} interval={0} />
              <YAxis {...axisStyle} tickFormatter={yFmt as any} width={44} />
              {series.map(s => (
                <Bar
                  key={s.key}
                  dataKey={s.key}
                  name={s.label}
                  fill={s.color}
                  radius={[4, 4, 0, 0]}
                  barSize={FUNDAMENTAL_BAR_SIZE}
                  stackId={stackId}
                  isAnimationActive={false}
                  onClick={(_row: any, index: number) => setActive(index)}
                >
                  {data.map((r, i) => (
                    <Cell
                      key={i}
                      fill={colorFor ? colorFor(r, s) : s.color}
                      fillOpacity={1}
                    />
                  ))}
                </Bar>
              ))}
            </BarChart>
          </ResponsiveContainer>
        )}
      </div>

      {/* Colour key */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-2">
        {series.map(s => (
          <span key={s.key} className="flex items-center gap-1.5 text-[0.625rem] text-muted-foreground">
            <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ background: s.color }} />
            {s.label}
          </span>
        ))}
      </div>

      {note && <p className="text-[0.625rem] text-muted-foreground mt-1.5">{note}</p>}
    </div>
  );
}
