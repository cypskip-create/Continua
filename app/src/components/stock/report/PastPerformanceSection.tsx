import { FUNDAMENTAL_BAR_SIZE } from '@/lib/financialPresentation';
import { useMemo } from "react";
import { Sankey, ResponsiveContainer, Layer, Rectangle, XAxis, YAxis, Tooltip, BarChart, Bar, Legend, Cell } from "recharts";
import { ReportSection, SubWidget } from "./ReportSection";
import { CriteriaChecklist } from "./CriteriaChecklist";
import { KeyInfoUpdates } from "./KeyInfoUpdates";
import { SemiGauge } from "./SemiGauge";
import { BarChartBlock } from "@/components/charts/BarChartBlock";
import { useStockFinancials } from "@/hooks/useStockFinancials";
import { useResearch } from "@/hooks/useResearch";
import { useMarketBenchmark } from "@/hooks/useMarketBenchmark";
import { fx, tooltipStyle } from "@/lib/chartPalette";

interface Props { symbol: string; currency: string }

function pctChange(latest: number, prior: number): number | null {
  if (typeof latest!=='number'||typeof prior!=='number'||!Number.isFinite(latest)||!Number.isFinite(prior)||prior === 0) return null;
  return ((latest - prior) / Math.abs(prior)) * 100;
}

// Pure — module-scope so it isn't a fresh function identity on every
// render (which would otherwise make the useMemo calls below re-run every
// time regardless of their dependency array).
function toRow(r: { fiscalYear: number; fiscalQuarter?: number | null; revenue: number; netIncome: number }) {
  return {
    year: r.fiscalQuarter ? `Q${r.fiscalQuarter} '${String(r.fiscalYear).slice(2)}` : String(r.fiscalYear),
    Revenue: r.revenue==null?null:+(r.revenue / 1e9).toFixed(2),
    Earnings: r.netIncome==null?null:+(r.netIncome / 1e9).toFixed(2),
  };
}

export function PastPerformanceSection({ symbol, currency }: Props) {
  const { latest, history, isLoading } = useStockFinancials(symbol,{publisherObservations:true});
  // Real quarterly periods for the Revenue/Earnings chart's Annual/Quarterly
  // toggle — annual trims to the last 3 years, quarterly to the last 5
  // quarters (BarChartBlock's own defaults), never a synthetic split.
  const { history: quarterlyHistory } = useStockFinancials(symbol, { periodType: "quarterly", limit: 5 });
  const { research,publisherRatios } = useResearch(symbol);
  const { averages: benchmark } = useMarketBenchmark();
  const rawRatios = latest?.basis ? (publisherRatios ?? research?.ratios) : research?.ratios;
  const latestEquity =
    typeof latest?.totalEquity === "number" && Number.isFinite(latest.totalEquity)
      ? latest.totalEquity
      : typeof latest?.totalAssets === "number" &&
          Number.isFinite(latest.totalAssets) &&
          typeof latest?.totalLiabilities === "number" &&
          Number.isFinite(latest.totalLiabilities)
        ? latest.totalAssets - latest.totalLiabilities
        : null;
  const derivedRoe =
    typeof latest?.netIncome === "number" &&
    Number.isFinite(latest.netIncome) &&
    latestEquity != null &&
    latestEquity > 0
      ? latest.netIncome / latestEquity
      : null;
  const derivedRoa =
    typeof latest?.netIncome === "number" &&
    Number.isFinite(latest.netIncome) &&
    typeof latest?.totalAssets === "number" &&
    Number.isFinite(latest.totalAssets) &&
    latest.totalAssets > 0
      ? latest.netIncome / latest.totalAssets
      : null;
  const derivedNetMargin =
    typeof latest?.netIncome === "number" &&
    Number.isFinite(latest.netIncome) &&
    typeof latest?.revenue === "number" &&
    Number.isFinite(latest.revenue) &&
    latest.revenue > 0
      ? latest.netIncome / latest.revenue
      : null;
  const roeDecimal = rawRatios?.roe != null && Number.isFinite(rawRatios.roe) ? rawRatios.roe : derivedRoe;
  const roaDecimal = rawRatios?.roa != null && Number.isFinite(rawRatios.roa) ? rawRatios.roa : derivedRoa;
  const netMarginDecimal = rawRatios?.netMargin != null && Number.isFinite(rawRatios.netMargin) ? rawRatios.netMargin : derivedNetMargin;
  const roePct = roeDecimal != null ? roeDecimal * 100 : null;
  const roaPct = roaDecimal != null ? roaDecimal * 100 : null;
  const benchmarkRoePct = benchmark.roe != null && Number.isFinite(benchmark.roe) ? benchmark.roe * 100 : null;
  const capitalEmployed =
    latest &&
    typeof latest.totalAssets === "number" &&
    Number.isFinite(latest.totalAssets) &&
    typeof latest.currentLiabilities === "number" &&
    Number.isFinite(latest.currentLiabilities)
      ? latest.totalAssets - latest.currentLiabilities
      : null;
  const rocePct =
    latest &&
    typeof latest.operatingIncome === "number" &&
    Number.isFinite(latest.operatingIncome) &&
    capitalEmployed != null &&
    capitalEmployed > 0
      ? (latest.operatingIncome / capitalEmployed) * 100
      : null;

  const areaData = useMemo(() => [...history].sort((a, b) => a.fiscalYear - b.fiscalYear).map(toRow), [history]);
  const quarterlyAreaData = useMemo(
    () => [...quarterlyHistory].sort((a, b) => a.fiscalYear - b.fiscalYear || (a.fiscalQuarter ?? 0) - (b.fiscalQuarter ?? 0)).map(toRow),
    [quarterlyHistory],
  );

  const [mostRecent] = [...history].sort((a, b) => b.fiscalYear - a.fiscalYear);
  const prior = mostRecent ? history.find(period => period.fiscalYear === mostRecent.fiscalYear - 1) : undefined;
  const earningsGrowth1y = mostRecent && prior ? pctChange(mostRecent.netIncome, prior.netIncome) : null;
  const revenueGrowth1y = mostRecent && prior ? pctChange(mostRecent.revenue, prior.revenue) : null;

  const hasBreakdown=latest&&latest.revenue>0&&latest.grossProfit>0&&[latest.revenue,latest.costOfRevenue,latest.grossProfit,latest.netIncome].every(n=>typeof n==='number'&&Number.isFinite(n)&&n>=0)&&latest.grossProfit>=latest.netIncome&&Math.abs(latest.revenue-latest.costOfRevenue-latest.grossProfit)<=Math.max(1,latest.revenue*.0001);
  const sankeyData = hasBreakdown ? {
    nodes: [{ name: "Revenue" }, { name: "Cost of Sales" }, { name: "Gross Profit" }, { name: "Earnings" }, { name: "Expenses" }],
    links: [
      { source: 0, target: 1, value: latest.costOfRevenue },
      { source: 0, target: 2, value: latest.grossProfit },
      { source: 2, target: 3, value: latest.netIncome },
      { source: 2, target: 4, value: latest.grossProfit - latest.netIncome },
    ],
  } : null;

  const checks = [
    { label: "Earnings grew over the last year", status: earningsGrowth1y == null ? "unknown" as const : earningsGrowth1y > 0 ? "pass" as const : "fail" as const },
    { label: "Revenue grew over the last year", status: revenueGrowth1y==null?"unknown" as const:revenueGrowth1y>0?"pass" as const:"fail" as const },
    { label: "ROE above NSE sample", status: roePct != null && benchmarkRoePct != null ? (roePct > benchmarkRoePct ? "pass" as const : "fail" as const) : "unknown" as const },
    { label: "Positive net margin", status: netMarginDecimal != null ? (netMarginDecimal > 0 ? "pass" as const : "fail" as const) : "unknown" as const },
  ];

  return (
    <ReportSection number={3} title="Past Performance">
      <CriteriaChecklist
        checks={checks}
        narrative={isLoading ? "Loading…" : `${symbol}'s earnings ${earningsGrowth1y != null ? `changed ${earningsGrowth1y >= 0 ? "+" : ""}${earningsGrowth1y.toFixed(2)}% over the last year` : "history is updating"}.`}
      />

      <KeyInfoUpdates
        rows={[
          { label: "Return on equity", value: roePct != null ? `${roePct.toFixed(2)}%` : "—", highlight: true },
          { label: "1-year earnings growth", value: earningsGrowth1y != null ? `${earningsGrowth1y >= 0 ? "+" : ""}${earningsGrowth1y.toFixed(2)}%` : "—", highlight: true },
          { label: "Net margin", value: netMarginDecimal != null ? `${(netMarginDecimal * 100).toFixed(2)}%` : "—" },
          { label: "Last reported period", value: mostRecent ? `FY${mostRecent.fiscalYear}` : "—" },
        ]}
        updates={[]}
        updatesTitle="Recent past performance updates"
      />

      <SubWidget number="3.1" title="Revenue & Expenses Breakdown" description={`How ${symbol} makes and spends money (${mostRecent ? `FY${mostRecent.fiscalYear}` : "latest period"}).`}>
        {sankeyData&&<div className="h-72">
          <ResponsiveContainer width="100%" height="100%">
            <Sankey data={sankeyData} nodeWidth={10} nodePadding={20} link={{ stroke: "hsl(var(--muted-foreground))", strokeOpacity: 0.25 }}
              node={(props: any) => (
                <Layer><Rectangle {...props} fill="hsl(217 91% 60%)" /><text x={props.x + props.width + 6} y={props.y + props.height / 2} fontSize={10} fill="hsl(var(--foreground))" dominantBaseline="middle">{props.payload.name}</text></Layer>
              )}
            />
          </ResponsiveContainer>
        </div>}
        {!sankeyData && <p className="text-xs text-muted-foreground mt-1">Revenue and cost breakdown is not available for this reporting format.</p>}
      </SubWidget>

      <SubWidget number="3.2" title="Earnings and Revenue History" description="Real revenue and earnings from Continua's financial statements — annual (last 3 years) or quarterly (last 5 quarters).">
        <BarChartBlock
          title=""
          annual={areaData}
          allowQuarterly
          quarterly={quarterlyAreaData}
          xKey="year"
          series={[{ key: "Revenue", label: "Revenue", color: fx.revenue }, { key: "Earnings", label: "Earnings", color: fx.earnings }]}
          yFmt={(v) => `${v}B`}
          valueFmt={(v) => v==null?'—':`${currency} ${v}B`}
          note={areaData.length === 0 ? "No history on file yet." : undefined}
        />
      </SubWidget>

      <SubWidget number="3.3" title="Free Cash Flow vs Earnings Analysis" description="Real current-period figures — Continua doesn't have a multi-year cash-flow time series yet, so this is one period's bridge, not a bridge with D&A/stock-comp add-backs Continua doesn't ingest.">
        <div className="h-64">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={!latest ? [] : [
              { name: "Earnings", v: latest.netIncome / 1e9 },
              { name: "Operating CF", v: latest.operatingCashFlow / 1e9 },
              { name: "Capex", v: -(latest.capex ?? 0) / 1e9 },
              { name: "Free Cash Flow", v: (latest.freeCashFlow ?? 0) / 1e9 },
            ]}>
              <XAxis dataKey="name" tick={{ fontSize: "0.5625rem" }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fontSize: "0.625rem" }} axisLine={false} tickLine={false} width={32} />
              <Tooltip formatter={(v: number) => [`${currency}${v.toFixed(2)}B`, ""]} contentStyle={tooltipStyle} />
              <Bar barSize={FUNDAMENTAL_BAR_SIZE} dataKey="v" radius={[4, 4, 0, 0]}>
                {["Earnings", "Operating CF", "Capex", "Free Cash Flow"].map((n, i) => (
                  <Cell key={n} fill={[fx.earnings, fx.revenue, fx.negative, "hsl(var(--primary))"][i]} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
        {!latest && <p className="text-xs text-muted-foreground mt-1">No cash flow statement on file yet — chart will populate once one is.</p>}
      </SubWidget>

      <SubWidget number="3.4" title="Past Earnings Growth Analysis" description="Company growth vs the NSE market-cap sample — Continua doesn't have a sector-average growth figure yet.">
        <div className="h-64">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={[
              { name: "1Y Earnings Growth", Company: earningsGrowth1y ?? 0, "NSE Top 15": 0 },
            ]}>
              <XAxis dataKey="name" tick={{ fontSize: "0.5625rem" }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fontSize: "0.625rem" }} axisLine={false} tickLine={false} width={32} unit="%" />
              <Tooltip formatter={(v: number) => [`${v.toFixed(2)}%`, ""]} contentStyle={tooltipStyle} />
              <Legend wrapperStyle={{ fontSize: "0.625rem" }} />
              <Bar barSize={FUNDAMENTAL_BAR_SIZE} dataKey="Company" fill={fx.revenue} radius={[4, 4, 0, 0]} />
              <Bar barSize={FUNDAMENTAL_BAR_SIZE} dataKey="NSE Top 15" fill="hsl(var(--muted-foreground) / 0.3)" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
        <p className="text-[0.625rem] text-muted-foreground mt-1">No real sector-average growth figure yet — the comparison bar shows 0 rather than a guess.</p>
      </SubWidget>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <SubWidget number="3.5" title="ROE">
          <SemiGauge label="ROE" value={roePct} industryValue={benchmarkRoePct} max={40} />
        </SubWidget>
        <SubWidget number="3.6" title="ROA">
          <SemiGauge label="ROA" value={roaPct} industryValue={null} max={20} />
        </SubWidget>
        <SubWidget number="3.7" title="ROCE">
          <SemiGauge label="ROCE" value={rocePct} industryValue={null} max={30} />
          {rocePct == null && (
            <p className="text-[0.625rem] text-muted-foreground text-center mt-1">
              Requires operating profit and capital employed in the latest filing.
            </p>
          )}
        </SubWidget>
      </div>
    </ReportSection>
  );
}
