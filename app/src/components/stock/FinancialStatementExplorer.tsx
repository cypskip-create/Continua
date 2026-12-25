import { RollingNumber } from "@/components/shared/RollingNumber";
import { FUNDAMENTAL_BAR_SIZE } from '@/lib/financialPresentation';
import { useState } from "react";
import { Bar, CartesianGrid, ComposedChart, Line, XAxis, YAxis } from 'recharts';
import { InlineChartContainer as ResponsiveContainer } from '@/components/charts/InlineChart';
import type { FinancialHistoryEntry, FiscalPeriodType } from "@/api/types";
import { useStockFinancials } from "@/hooks/useStockFinancials";
import { finiteFinancial, financialNumber, financialPercent, financialPeriod, growthPercent, metricNumber, metricPoints, statementMetrics, type FinancialMetric } from "@/lib/financialPresentation";
import { FundamentalDetail, FundamentalHeading } from "./FundamentalDetail";
import { PremiumDetail } from "@/components/engine/PremiumDetail";
import { ResearchTable } from "./ForecastWorkbenches";
import { fx } from "@/lib/chartPalette";

export const financialTab = (active:boolean) => `shrink-0 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold border transition-colors ${active ? "border-primary/45 bg-primary/14 text-primary" : "border-border/60 bg-card text-muted-foreground hover:text-foreground"}`;
export function FinancialTrend({history,metric,title,balance=false}: {history:FinancialHistoryEntry[];metric:FinancialMetric;title:string;balance?:boolean}) {
  const [learn,setLearn]=useState(false);
  const points=metricPoints(history,metric).slice(-10);
  const any=points.some(p=>p.value!=null);
  return <>
    {any ? <><div className="h-48 w-full min-w-0" role="img" aria-label={`${metric.label} history`}><ResponsiveContainer width="100%" height="100%" showReadout={false}><ComposedChart data={points} margin={{top:12,right:8,left:0,bottom:0}}>
      <XAxis dataKey="period" tick={{fontSize:"0.625rem"}} axisLine={false} tickLine={false} minTickGap={8}/>
      <YAxis yAxisId="value" hide domain={[(min:number)=>Math.min(0,min),"auto"]}/><YAxis yAxisId="growth" hide orientation="right" domain={["auto","auto"]}/>
      <Bar barSize={FUNDAMENTAL_BAR_SIZE} radius={[3, 3, 0, 0]} yAxisId="value" dataKey="value" name={metric.label} fill="hsl(var(--primary))" isAnimationActive={false}/>
      {balance&&<Bar barSize={FUNDAMENTAL_BAR_SIZE} radius={[3, 3, 0, 0]} yAxisId="value" dataKey="liabilities" name="Liabilities" fill="#22c3d6" isAnimationActive={false}/>}
      <Line yAxisId="growth" dataKey={balance?"ratio":"yoy"} name={balance?"Liabilities / assets":"YoY"} stroke={fx.comboLine} strokeWidth={2} dot={{r:3, fill:fx.comboLine, strokeWidth:0}} connectNulls={false} isAnimationActive={false}/>
    </ComposedChart></ResponsiveContainer></div>
    <div className="overflow-x-auto"><table className="financial-values w-full table-fixed text-center text-xs tabular-nums"><caption className="sr-only">{title} chart values</caption><thead><tr>{points.map(p=><th className="font-normal py-1 text-muted-foreground" key={p.period}>{p.period}</th>)}</tr></thead><tbody><tr>{points.map(p=><td className="text-primary font-medium py-1" key={p.period}><RollingNumber value={metricNumber(p.value,metric)} /></td>)}</tr>{balance&&<tr>{points.map(p=><td className="text-[#22c3d6] font-medium py-1" key={p.period}><RollingNumber value={metricNumber(p.liabilities,metric)} /></td>)}</tr>}<tr>{points.map(p=><td className={`py-1 font-medium ${balance?"text-[#f59e0b]":(p.yoy??0)>=0?"text-bull":"text-bear"}`} key={p.period}><RollingNumber value={balance?(p.ratio==null?"—":`${p.ratio.toFixed(2)}%`):financialPercent(p.yoy)} /></td>)}</tr></tbody></table></div>
    <p className="text-center text-xs text-muted-foreground py-1"><span className="text-primary">●</span> {metric.label} {balance&&<><span className="text-[#22c3d6]">●</span> Liabilities </>}· <span className="text-[#f59e0b]">●</span> {balance?"Liabilities / assets":"YoY"}</p></>:
      <p className="py-4 text-center text-xs text-muted-foreground">No reported {metric.label.toLowerCase()} history is on file yet.</p>}
    {metric.description&&<div className="border-t border-border/60 pt-2.5"><button type="button" className="flex w-full items-center justify-between rounded-lg bg-card border border-border/50 px-3 py-2 text-xs font-medium text-foreground hover:border-border" aria-expanded={learn} onClick={()=>setLearn(!learn)}><span>Learn more about {metric.label}</span><span className="text-primary font-semibold">{learn?"Hide −":"View ›"}</span></button>{learn&&<div className="space-y-3 mt-2.5"><p className="text-sm text-muted-foreground">{metric.description}</p><div className="overflow-x-auto"><table className="w-full text-xs"><thead><tr><th>Period / currency</th>{metric.inputs?.map(field=><th className="p-2" key={field}>{field.replace(/([A-Z])/g,' $1')}</th>)}<th>{metric.label}</th><th>Source availability</th></tr></thead><tbody>{history.map(row=><tr key={financialPeriod(row)} className="border-t"><th className="p-2 text-left">{financialPeriod(row)} · {row.currency??'Unknown currency'}</th>{metric.inputs?.map(field=><td className="p-2 text-right" key={field}><RollingNumber value={row[field]==null?`Missing ${field}`:financialNumber(row[field])} /></td>)}<td className="p-2 text-right"><RollingNumber value={metricNumber(metric.get(row),metric)} /></td><td className="p-2">{row.reportedAt?.slice(0,10)??'Publication date unknown'}{row.sourceUrls?.filter(url=>url.startsWith('https://')).map((url,i)=><a className="block text-primary" key={url} href={url} target="_blank" rel="noreferrer">Source <RollingNumber value={i+1} /></a>)}</td></tr>)}</tbody></table></div><p className="text-xs text-muted-foreground">Ratios use the displayed same-period inputs. Missing inputs and nonpositive denominators withhold ratios. ROE uses closing equity, not average equity. Compare matching fiscal periods, currencies and sectors; no peer average is invented when comparable inputs are unavailable.</p></div>}</div>}
  </>;
}
export function StatementTable({history,metrics,yoy}: {history:FinancialHistoryEntry[];metrics:FinancialMetric[];yoy:boolean}) {
  const rows=[...history].sort((a,b)=>b.fiscalYear-a.fiscalYear||(b.fiscalQuarter??0)-(a.fiscalQuarter??0));
  return <div className="overflow-x-auto" tabIndex={0} aria-label="Scrollable financial statement"><table className="financial-statement text-sm w-full"><thead><tr><th className="sticky left-0 z-10 bg-background min-w-[160px] text-left p-2">Metric</th>{rows.map(row=><th key={financialPeriod(row)} className="min-w-[125px] p-2 text-right whitespace-nowrap">{financialPeriod(row)}</th>)}</tr></thead><tbody>{metrics.map(metric=><tr key={metric.label} className="border-t border-border"><th className="sticky left-0 z-10 bg-background p-2 text-left font-medium">{metric.label}</th>{rows.map(row=>{const prev=history.find(p=>p.fiscalYear===row.fiscalYear-1&&(p.fiscalQuarter??null)===(row.fiscalQuarter??null));const growth=growthPercent(metric.get(row),prev?metric.get(prev):null);return <td key={financialPeriod(row)} className="p-2 text-right whitespace-nowrap tabular-nums"><RollingNumber value={metricNumber(metric.get(row),metric)} />{yoy&&<span className={`block text-xs ${growth==null?"text-muted-foreground":growth>=0?"text-bull":"text-bear"}`}><RollingNumber value={financialPercent(growth)} /></span>}</td>;})}</tr>)}</tbody></table>{!rows.length&&<p className="py-3 text-sm text-muted-foreground">No statements for this period type. Try Annual; quarterly data is never interpolated.</p>}</div>;
}
export function FinancialStatementExplorer({title,history,currency,periodType,symbol,onPeriodTypeChange}: {title:string;history:FinancialHistoryEntry[];currency:string;periodType:FiscalPeriodType;symbol:string;onPeriodTypeChange?:(next:FiscalPeriodType)=>void}) {
  const [selected,setSelected]=useState(0), [open,setOpen]=useState(false);
  const metrics=statementMetrics[title], metric=metrics[selected]??metrics[0];
  const isIndicatorsGrid = title === "Financial indicators";
  return <section className="border-t border-border/70 py-3.5 space-y-2.5">
    <FundamentalHeading title={title} onOpen={()=>setOpen(true)}/>
    {isIndicatorsGrid ? (
      <div className="grid grid-cols-3 gap-1.5" role="tablist" aria-label={`${title} metric`}>
        {metrics.map((m,i)=>(
          <button
            key={m.label}
            type="button"
            role="tab"
            aria-selected={selected===i}
            onClick={()=>setSelected(i)}
            className={`truncate rounded-lg border px-2 py-2 text-center text-[0.72rem] font-semibold transition-colors ${
              selected===i
                ? "border-primary bg-primary/14 text-primary"
                : "border-border/60 bg-card text-muted-foreground hover:text-foreground"
            }`}
          >
            {m.label}
          </button>
        ))}
      </div>
    ) : (
      <div className="flex gap-1.5 overflow-x-auto scrollbar-hide" role="tablist" aria-label={`${title} metric`}>
        {metrics.map((m,i)=><button key={m.label} type="button" role="tab" aria-selected={selected===i} onClick={()=>setSelected(i)} className={financialTab(selected===i)}>{m.label}</button>)}
      </div>
    )}
    <div className="flex items-center justify-between text-xs text-muted-foreground">
      {onPeriodTypeChange ? (
        <select
          aria-label={`${title} period`}
          value={periodType}
          onChange={(e) => onPeriodTypeChange(e.target.value as FiscalPeriodType)}
          className="rounded-md border border-border/60 bg-card px-2 py-1 text-xs font-medium text-foreground"
        >
          <option value="annual">Annual</option>
          <option value="quarterly">Quarterly</option>
        </select>
      ) : (
        <span>{periodType==="annual"?"Annual":"Quarterly"}</span>
      )}
      <span>{currency}</span>
    </div>
    <FinancialTrend history={history} metric={metric} title={title} balance={title==="Balance sheet"&&selected===0}/>
    <FundamentalDetail title="Financial detail" symbol={symbol} currency={currency} open={open} onOpenChange={setOpen}>{open&&<FinancialDetailBody symbol={symbol} currency={currency} initial={title} initialMetric={selected} initialPeriod={periodType}/>}</FundamentalDetail>
  </section>;
}
function FinancialDetailBody({symbol,currency,initial,initialMetric,initialPeriod}: {symbol:string;currency:string;initial:string;initialMetric:number;initialPeriod:FiscalPeriodType}) {
  const [section,setSection]=useState(initial), [selected,setSelected]=useState(initialMetric), [period,setPeriod]=useState(initialPeriod), [yoy,setYoy]=useState(true);
  const {history,isLoading,historyError,refetchHistory,usingPublisherObservations}=useStockFinancials(symbol,{periodType:period,limit:20,publisherObservations:true});
  const metrics=statementMetrics[section],metric=metrics[selected]??metrics[0];
  return <>
    <div className="flex gap-1 overflow-x-auto border-b border-border py-2" role="tablist" aria-label="Financial detail section">{Object.keys(statementMetrics).map(title=><button key={title} role="tab" aria-selected={section===title} className={financialTab(section===title)} onClick={()=>{setSection(title);setSelected(0);}}>{title}</button>)}</div>
    <div className="flex items-center justify-between py-2 text-sm"><label>Period <select aria-label="Statement period" value={period} onChange={e=>setPeriod(e.target.value as FiscalPeriodType)} className="border border-border rounded-md p-1 bg-background"><option value="annual">Annual</option><option value="quarterly">Quarterly</option></select></label><span className="text-muted-foreground">{currency}</span></div>
    <div className="flex gap-1 overflow-x-auto py-1" role="tablist" aria-label="Statement chart metric">{metrics.map((m,i)=><button key={m.label} role="tab" aria-selected={selected===i} className={financialTab(selected===i)} onClick={()=>setSelected(i)}>{m.label}</button>)}</div>
    {historyError&&<div role="status" className="text-sm text-muted-foreground py-2">{history.length ? "Showing saved statements. The latest refresh is temporarily unavailable." : "Statement history is temporarily unavailable."} <button className="text-primary underline" onClick={()=>void refetchHistory()}>Retry statements</button></div>}
    {isLoading&&!history.length?<p className="text-sm py-3">Loading statements…</p>:<FinancialTrend history={history} metric={metric} title={section}/>}
    <label className="flex items-center gap-2 py-2 text-sm"><input type="checkbox" checked={yoy} onChange={e=>setYoy(e.target.checked)}/>Show YoY changes</label>
    <StatementTable history={history} metrics={metrics} yoy={yoy}/>
    <div className="border-t border-border/70 pt-4 pb-2 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h4 className="text-sm font-semibold">Deep Financial Quality &amp; DuPont Lab</h4>
          <p className="text-xs text-muted-foreground">DuPont 3-factor ROE decomposition, margin waterfall &amp; cash conversion audit.</p>
        </div>
        <PremiumDetail title="Deep Financial Quality & DuPont Lab" symbol={symbol} currency={currency}>
          <DeepFinancialQualityLab history={history} currency={currency} />
        </PremiumDetail>
      </div>
    </div>
    <p className="text-xs text-muted-foreground py-2">{usingPublisherObservations?'Includes Engine-mapped publisher observations alongside available filings.':'Source: company filings.'} YoY compares the same fiscal quarter or annual period one year earlier. Missing values are not zero. Ratio returns use period income and closing balances.</p>
    {history.some(r=>r.reportedAt)&&<p className="text-xs text-muted-foreground">Latest filing: {[...history].filter(r=>r.reportedAt).sort((a,b)=>String(b.reportedAt).localeCompare(String(a.reportedAt)))[0]?.reportedAt?.slice(0,10)}</p>}
  </>;
}

function DeepFinancialQualityLab({ history, currency }: { history: FinancialHistoryEntry[]; currency: string }) {
  const ordered = [...history].sort((a, b) => b.fiscalYear - a.fiscalYear || (b.fiscalQuarter ?? 0) - (a.fiscalQuarter ?? 0)).slice(0, 6);
  const latest = ordered[0];
  const rev = finiteFinancial(latest?.revenue);
  const gp = finiteFinancial(latest?.grossProfit);
  const op = finiteFinancial(latest?.operatingIncome);
  const ebitda = finiteFinancial(latest?.ebitda);
  const ni = finiteFinancial(latest?.netIncome);
  const waterfall = [
    ["Gross margin", rev && gp != null ? `${((gp / rev) * 100).toFixed(2)}%` : "—", gp != null ? financialNumber(gp, currency) : "—"],
    ["Operating margin", rev && op != null ? `${((op / rev) * 100).toFixed(2)}%` : "—", op != null ? financialNumber(op, currency) : "—"],
    ["EBITDA margin", rev && ebitda != null ? `${((ebitda / rev) * 100).toFixed(2)}%` : "—", ebitda != null ? financialNumber(ebitda, currency) : "—"],
    ["Net profit margin", rev && ni != null ? `${((ni / rev) * 100).toFixed(2)}%` : "—", ni != null ? financialNumber(ni, currency) : "—"],
  ];

  const dupontRows = ordered.map((r) => {
    const rRev = finiteFinancial(r.revenue);
    const rNi = finiteFinancial(r.netIncome);
    const rAssets = finiteFinancial(r.totalAssets);
    const rEq = finiteFinancial(r.totalEquity);
    const netMargin = rRev && rNi != null ? (rNi / rRev) * 100 : null;
    const turnover = rAssets && rRev != null ? rRev / rAssets : null;
    const leverage = rEq && rAssets != null ? rAssets / rEq : null;
    const roe = rEq && rNi != null ? (rNi / rEq) * 100 : null;
    return [
      financialPeriod(r),
      netMargin == null ? "—" : `${netMargin.toFixed(1)}%`,
      turnover == null ? "—" : `${turnover.toFixed(2)}×`,
      leverage == null ? "—" : `${leverage.toFixed(2)}×`,
      roe == null ? "—" : `${roe.toFixed(1)}%`,
    ];
  });

  const cashRows = ordered.map((r) => {
    const rRev = finiteFinancial(r.revenue);
    const rNi = finiteFinancial(r.netIncome);
    const rOcf = finiteFinancial(r.operatingCashFlow);
    const rFcf = finiteFinancial(r.freeCashFlow);
    const rCapex = finiteFinancial(r.capex);
    const rCash = finiteFinancial(r.cash);
    const rDebt = finiteFinancial(r.totalDebt);
    return [
      financialPeriod(r),
      rNi && rNi > 0 && rOcf != null ? `${(rOcf / rNi).toFixed(2)}×` : "—",
      rRev && rFcf != null ? `${((rFcf / rRev) * 100).toFixed(1)}%` : "—",
      rRev && rCapex != null ? `${((Math.abs(rCapex) / rRev) * 100).toFixed(1)}%` : "—",
      rDebt && rDebt > 0 && rCash != null ? `${((rCash / rDebt) * 100).toFixed(0)}%` : "—",
    ];
  });

  return (
    <div className="space-y-5 py-3">
      <section className="space-y-2">
        <h4 className="text-sm font-semibold">Profitability margin waterfall ({latest ? financialPeriod(latest) : "Latest"})</h4>
        <ResearchTable headers={["Margin stage", "% of revenue", "Reported amount"]} rows={waterfall} />
      </section>
      <section className="space-y-2">
        <h4 className="text-sm font-semibold">DuPont 3-factor ROE decomposition</h4>
        <p className="text-xs text-muted-foreground">ROE = Net Margin × Asset Turnover × Financial Leverage (Assets ÷ Equity).</p>
        <ResearchTable headers={["Period", "Net margin", "Asset turn.", "Leverage", "ROE"]} rows={dupontRows} />
      </section>
      <section className="space-y-2">
        <h4 className="text-sm font-semibold">Cash-flow quality &amp; capital intensity</h4>
        <ResearchTable headers={["Period", "OCF / NI", "FCF margin", "Capex / Rev", "Cash / Debt"]} rows={cashRows} />
      </section>
    </div>
  );
}
