import { FUNDAMENTAL_BAR_SIZE } from '@/lib/financialPresentation';
import { AreaChart, Area, BarChart, Bar, XAxis, YAxis, Legend } from 'recharts';
import { InlineChartContainer as ResponsiveContainer, InlineChartTooltip as Tooltip } from '@/components/charts/InlineChart';
import { ReportSection, SubWidget } from "./ReportSection";
import { CriteriaChecklist } from "./CriteriaChecklist";
import { KeyInfoUpdates } from "./KeyInfoUpdates";
import { useStockFinancials } from "@/hooks/useStockFinancials";
import { useResearch } from "@/hooks/useResearch";
import { fx } from "@/lib/chartPalette";

interface Props { symbol: string; currency: string }

function fmtB(v: number | undefined | null) {
  if (v == null || !Number.isFinite(v)) return "—";
  return `${(v / 1e9).toFixed(2)}B`;
}

function finiteVal(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

export function FinancialHealthSection({ symbol, currency }: Props) {
  const { latest, history, isLoading } = useStockFinancials(symbol, { publisherObservations: true });
  const { research, publisherRatios } = useResearch(symbol);
  const ratios = latest?.basis
    ? publisherRatios && { ...publisherRatios, debtToEquity: publisherRatios.debtToEquity == null ? null : publisherRatios.debtToEquity * 100 }
    : research?.ratios;

  // Use the most recent period that actually carries balance-sheet values so a
  // newer income-only observation never blanks out reported balance-sheet lines.
  const resolvedHistory = (history ?? []).map((r) => {
    const assets = finiteVal(r.totalAssets);
    const liab = finiteVal(r.totalLiabilities);
    const eq = finiteVal(r.totalEquity) ?? (assets != null && liab != null ? assets - liab : null);
    return { ...r, totalEquity: eq };
  });
  const balanceLatest =
    [...resolvedHistory].reverse().find(
      (r) =>
        finiteVal(r.totalAssets) != null ||
        finiteVal(r.totalLiabilities) != null ||
        finiteVal(r.totalEquity) != null ||
        finiteVal(r.totalDebt) != null ||
        finiteVal(r.cash) != null ||
        finiteVal(r.currentAssets) != null ||
        finiteVal(r.currentLiabilities) != null,
    ) ?? latest;

  const currentAssets = finiteVal(balanceLatest?.currentAssets);
  const currentLiabilities = finiteVal(balanceLatest?.currentLiabilities);
  const totalAssets = finiteVal(balanceLatest?.totalAssets);
  const totalLiabilities = finiteVal(balanceLatest?.totalLiabilities);
  const totalEquity = finiteVal(balanceLatest?.totalEquity) ?? (totalAssets != null && totalLiabilities != null ? totalAssets - totalLiabilities : null);
  const totalDebt = finiteVal(balanceLatest?.totalDebt);
  const cash = finiteVal(balanceLatest?.cash);
  const debtToEquityPct =
    ratios?.debtToEquity != null
      ? ratios.debtToEquity
      : totalDebt != null && totalEquity != null && totalEquity > 0
        ? (totalDebt / totalEquity) * 100
        : null;

  const longTermAssets = totalAssets != null && currentAssets != null ? totalAssets - currentAssets : null;
  const longTermLiabilities = totalLiabilities != null && currentLiabilities != null ? totalLiabilities - currentLiabilities : null;

  const hasClassifiedPosition =
    (currentAssets != null && currentAssets !== 0) ||
    (currentLiabilities != null && currentLiabilities !== 0) ||
    (longTermAssets != null && longTermAssets !== 0) ||
    (longTermLiabilities != null && longTermLiabilities !== 0);

  const hasUnclassifiedPosition =
    !hasClassifiedPosition &&
    (totalAssets != null || totalLiabilities != null || totalEquity != null);

  const positionData = hasClassifiedPosition
    ? [
        { name: "Short Term", Assets: (currentAssets ?? 0) / 1e9, Liabilities: (currentLiabilities ?? 0) / 1e9 },
        { name: "Long Term", Assets: (longTermAssets ?? 0) / 1e9, Liabilities: (longTermLiabilities ?? 0) / 1e9 },
      ]
    : hasUnclassifiedPosition
      ? [
          {
            name: `FY${balanceLatest?.fiscalYear ?? ""}`,
            Assets: totalAssets != null ? +(totalAssets / 1e9).toFixed(2) : 0,
            Liabilities: totalLiabilities != null ? +(totalLiabilities / 1e9).toFixed(2) : 0,
            Equity: totalEquity != null ? +(totalEquity / 1e9).toFixed(2) : 0,
          },
        ]
      : [];

  const historySeries = (resolvedHistory.length > 0 ? resolvedHistory : balanceLatest ? [balanceLatest] : [])
    .filter(
      (row) =>
        finiteVal(row.totalEquity) != null ||
        finiteVal(row.totalDebt) != null ||
        finiteVal(row.cash) != null,
    )
    .slice(-10)
    .map((row) => ({
      period: `FY${row.fiscalYear}`,
      Debt: finiteVal(row.totalDebt) != null ? +(row.totalDebt! / 1e9).toFixed(2) : null,
      Equity: finiteVal(row.totalEquity) != null ? +(row.totalEquity! / 1e9).toFixed(2) : null,
      Cash: finiteVal(row.cash) != null ? +(row.cash! / 1e9).toFixed(2) : null,
    }));
  const hasEquitySeries = historySeries.some((r) => r.Equity != null);
  const hasDebtSeries = historySeries.some((r) => r.Debt != null);
  const hasCashSeries = historySeries.some((r) => r.Cash != null);

  const checks = [
    { label: "Short-term assets exceed short-term liabilities", status: currentAssets != null && currentLiabilities != null ? (currentAssets > currentLiabilities ? "pass" as const : "fail" as const) : "unknown" as const },
    { label: "Long-term assets exceed long-term liabilities", status: longTermAssets != null && longTermLiabilities != null ? (longTermAssets > longTermLiabilities ? "pass" as const : "fail" as const) : "unknown" as const },
    { label: "Debt is well covered by operating cash flow", status: totalDebt != null && finiteVal(balanceLatest?.operatingCashFlow) != null ? (totalDebt === 0 || balanceLatest!.operatingCashFlow! / totalDebt > 0.2 ? "pass" as const : "fail" as const) : "unknown" as const },
    { label: "Interest well covered by earnings", status: ratios?.interestCoverage != null ? (ratios.interestCoverage > 3 ? "pass" as const : "fail" as const) : "unknown" as const },
    { label: "Debt to equity is manageable", status: debtToEquityPct != null ? (debtToEquityPct < 100 ? "pass" as const : "fail" as const) : "unknown" as const },
    { label: "Has more cash than debt", status: cash != null && totalDebt != null ? (cash >= totalDebt ? "pass" as const : "fail" as const) : "unknown" as const },
  ];
  const passed = checks.filter((c) => c.status === "pass").length;

  return (
    <ReportSection number={4} title="Balance Sheet Health">
      <CriteriaChecklist
        checks={checks}
        narrative={
          !balanceLatest
            ? `No balance sheet on file for ${symbol} yet.`
            : `${symbol} has total shareholder equity of ${currency}${fmtB(totalEquity)} and total debt of ${currency}${fmtB(totalDebt)}, giving a debt-to-equity ratio of ${debtToEquityPct != null ? `${debtToEquityPct.toFixed(0)}%` : "—"}. ${passed}/${checks.length} checks pass.`
        }
      />

      <KeyInfoUpdates
        rows={[
          { label: "Debt to equity ratio", value: debtToEquityPct != null ? `${debtToEquityPct.toFixed(0)}%` : "—", highlight: true },
          { label: "Debt", value: balanceLatest ? `${currency}${fmtB(totalDebt)}` : "—", highlight: true },
          { label: "Interest coverage ratio", value: ratios?.interestCoverage != null ? `${ratios.interestCoverage.toFixed(2)}x` : "—" },
          { label: "Cash", value: balanceLatest ? `${currency}${fmtB(cash)}` : "—" },
          { label: "Equity", value: balanceLatest ? `${currency}${fmtB(totalEquity)}` : "—" },
          { label: "Total liabilities", value: balanceLatest ? `${currency}${fmtB(totalLiabilities)}` : "—" },
          { label: "Total assets", value: balanceLatest ? `${currency}${fmtB(totalAssets)}` : "—" },
        ]}
        updates={[]}
        updatesTitle="Recent financial health updates"
      />

      <SubWidget
        number="4.1"
        title="Financial Position Analysis"
        description={
          hasUnclassifiedPosition
            ? `Total assets, liabilities, and equity (FY${balanceLatest?.fiscalYear ?? ""}).`
            : `Short-term vs long-term assets and liabilities (FY${balanceLatest?.fiscalYear ?? ""}).`
        }
      >
        {positionData.length > 0 ? (
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={positionData}>
                <XAxis dataKey="name" tick={{ fontSize: "0.625rem" }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: "0.625rem" }} axisLine={false} tickLine={false} width={36} tickFormatter={(v) => `${v}B`} />
                <Tooltip formatter={(v: number) => [`${currency}${Number(v).toFixed(2)}B`, ""]} contentStyle={{ background: "hsl(var(--popover))", border: "1px solid hsl(var(--border))", borderRadius: 8, fontSize: "0.6875rem", color: "hsl(var(--popover-foreground))" }} labelStyle={{ color: "hsl(var(--popover-foreground))" }} itemStyle={{ color: "hsl(var(--popover-foreground))" }} />
                <Legend wrapperStyle={{ fontSize: "0.625rem" }} />
                <Bar barSize={FUNDAMENTAL_BAR_SIZE} dataKey="Assets" fill={fx.revenue} radius={[4, 4, 0, 0]} isAnimationActive={false} />
                <Bar barSize={FUNDAMENTAL_BAR_SIZE} dataKey="Liabilities" fill={fx.earnings} radius={[4, 4, 0, 0]} isAnimationActive={false} />
                {hasUnclassifiedPosition && (
                  <Bar barSize={FUNDAMENTAL_BAR_SIZE} dataKey="Equity" fill={fx.assets} radius={[4, 4, 0, 0]} isAnimationActive={false} />
                )}
              </BarChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <p className="py-6 text-xs text-muted-foreground">
            {isLoading ? "Loading balance sheet position…" : `No balance sheet breakdown available for ${symbol} yet.`}
          </p>
        )}
      </SubWidget>

      <SubWidget
        number="4.2"
        title="Debt to Equity History and Analysis"
        description={
          historySeries.length > 1
            ? `Balance sheet history across ${historySeries.length} fiscal years.`
            : "Balance sheet snapshot."
        }
      >
        {historySeries.length > 0 ? (
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={historySeries}>
                <XAxis dataKey="period" tick={{ fontSize: "0.625rem" }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: "0.625rem" }} axisLine={false} tickLine={false} width={36} tickFormatter={(v) => `${v}B`} />
                <Tooltip formatter={(v: number) => [v == null ? "—" : `${currency}${Number(v).toFixed(2)}B`, ""]} contentStyle={{ background: "hsl(var(--popover))", border: "1px solid hsl(var(--border))", borderRadius: 8, fontSize: "0.6875rem", color: "hsl(var(--popover-foreground))" }} labelStyle={{ color: "hsl(var(--popover-foreground))" }} itemStyle={{ color: "hsl(var(--popover-foreground))" }} />
                <Legend wrapperStyle={{ fontSize: "0.625rem" }} />
                {hasEquitySeries && <Area type="monotone" dataKey="Equity" stroke={fx.revenue} strokeWidth={2} fill="transparent" dot={{ r: 3, fill: fx.revenue, strokeWidth: 0 }} connectNulls isAnimationActive={false} />}
                {hasDebtSeries && <Area type="monotone" dataKey="Debt" stroke={fx.negative} strokeWidth={2} fill="transparent" dot={{ r: 3, fill: fx.negative, strokeWidth: 0 }} connectNulls isAnimationActive={false} />}
                {hasCashSeries && <Area type="monotone" dataKey="Cash" stroke={fx.positive} strokeWidth={2} fill="transparent" dot={{ r: 3, fill: fx.positive, strokeWidth: 0 }} connectNulls isAnimationActive={false} />}
              </AreaChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <p className="py-6 text-xs text-muted-foreground">
            {isLoading ? "Loading balance sheet history…" : `No balance sheet history available for ${symbol} yet.`}
          </p>
        )}
      </SubWidget>
    </ReportSection>
  );
}
