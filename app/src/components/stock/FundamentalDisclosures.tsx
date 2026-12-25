import { RollingNumber } from "@/components/shared/RollingNumber";
import { useState } from "react";
import { Link } from "react-router-dom";
import { useOwnership } from "@/hooks/useOwnership";
import type { FinancialHistoryEntry } from "@/api/types";
import { financialNumber, finiteFinancial, financialPeriod } from "@/lib/financialPresentation";
import { FundamentalDetail, FundamentalHeading } from "./FundamentalDetail";
import { DisclosureDonut } from "./FundamentalResearch";
import { financialTab } from "./FinancialStatementExplorer";

import { useStockDirectory } from "@/hooks/useStockDirectory";
import { useLiveQuotes } from "@/hooks/useLiveQuotes";

export function ShareholderDisclosures({symbol,currency,sector}: {symbol:string;currency:string;sector?:string}) {
  const [detail,setDetail]=useState<"Shareholders"|"Institutions"|null>(null);
  const {records,isLoading,error,isPublisherObservation}=useOwnership(symbol);
  const {symbols,metadata}=useStockDirectory();
  const normalizedSector=(sector||metadata[symbol]?.sector||"").trim().toLowerCase();
  const peerSymbols=symbols
    .filter(s=>s!==symbol && normalizedSector && (metadata[s]?.sector||"").trim().toLowerCase()===normalizedSector)
    .slice(0,6);
  const {quotes:peerQuotes}=useLiveQuotes(peerSymbols,"NSE");
  // Do not mix different snapshot dates or count a holder twice.
  const latestDate=records.map(r=>r.asOf).filter(Boolean).sort().at(-1);
  const snapshot=latestDate?records.filter(r=>r.asOf===latestDate):records.filter(r=>!r.asOf);
  const unique=Array.from(new Map(snapshot.map(r=>[r.holderName,r])).values()).sort((a,b)=>Number(b.percentHeld)-Number(a.percentHeld));
  const disclosed=unique.filter(r=>finiteFinancial(r.percentHeld)!=null&&Number(r.percentHeld)>=0);
  const total=disclosed.reduce((s,r)=>s+Number(r.percentHeld),0);
  const institutions=unique.filter(r=>r.holderType==="institution"),pct=institutions.reduce((s,r)=>s+Number(r.percentHeld||0),0);
  const shares=institutions.reduce((s,r)=>s+Number(r.sharesHeld||0),0),hasShares=institutions.length>0&&institutions.every(r=>finiteFinancial(r.sharesHeld)!=null);
  const rows=disclosed.slice(0,5).map(r=>({name:r.holderName,value:Number(r.percentHeld)}));
  if(total<=100&&disclosed.length)rows.push({name:"Other / not itemised",value:Math.max(0,100-rows.reduce((s,r)=>s+r.value,0))});
  return <>
    {isPublisherObservation&&<p className="py-2 text-xs text-muted-foreground">Engine-mapped publisher ownership observations. Disclosure dates and institution classifications are not supplied; they are not inferred from names.</p>}
    <section className="py-3.5 space-y-2"><FundamentalHeading title="Shareholders" onOpen={()=>setDetail("Shareholders")}/><p className="text-xs text-muted-foreground">As of {latestDate?.slice(0,10)??"date not supplied"}</p>{isLoading&&!unique.length?<p className="text-sm text-muted-foreground">Loading disclosures…</p>:error?<p role="alert" className="text-sm text-bear">Shareholder disclosures could not load.</p>:rows.length&&total<=100?<DisclosureDonut rows={rows} label="Shareholder ownership breakdown"/>:<p className="py-6 text-center text-sm text-muted-foreground">{total>100?"Reported percentages exceed 100%; the chart is withheld pending review.":"No verified shareholder disclosures are on file yet."}</p>}</section>
    <section className="border-t border-border/70 py-3.5 space-y-2"><FundamentalHeading title="Institutions" onOpen={()=>setDetail("Institutions")}/><dl className="grid grid-cols-3 gap-2 text-sm tabular-nums"><div><dt className="text-xs text-muted-foreground">% disclosed</dt><dd className="text-lg font-bold mt-0.5"><RollingNumber value={institutions.length?`${pct.toFixed(2)}%`:"—"} /></dd></div><div><dt className="text-xs text-muted-foreground">Shares held</dt><dd className="text-lg font-bold mt-0.5"><RollingNumber value={hasShares?financialNumber(shares):"—"} /></dd></div><div><dt className="text-xs text-muted-foreground">Institutions</dt><dd className="text-lg font-bold mt-0.5">{institutions.length||"—"}</dd></div></dl><p className="text-xs text-muted-foreground">Counts cover disclosed holders on the latest snapshot only. Institutional history and transaction flows are not supplied.</p></section>
    {peerSymbols.length>0&&(
      <section className="border-t border-border/70 py-4 space-y-2.5">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-semibold">Related NSE Sector Peers</h3>
          <Link to={`/compare?symbols=${encodeURIComponent([symbol,...peerSymbols.slice(0,2)].join(","))}`} className="text-xs font-semibold text-primary">
            Compare ›
          </Link>
        </div>
        <div className="grid grid-cols-2 gap-2">
          {peerSymbols.map(peer=>{
            const q=peerQuotes[peer];
            const up=(q?.changePercent??0)>=0;
            return (
              <Link
                key={peer}
                to={`/stock/${encodeURIComponent(peer)}`}
                className="flex items-center justify-between rounded-xl border border-border/60 bg-card px-3 py-2.5 hover:border-border transition-colors"
              >
                <div className="min-w-0 pr-2">
                  <p className="text-xs font-bold text-foreground">{peer}</p>
                  <p className="text-[0.65rem] text-muted-foreground truncate">{metadata[peer]?.name??peer}</p>
                </div>
                <div className="text-right tabular-nums shrink-0">
                  <p className="text-xs font-semibold">{q?.lastPrice!=null?q.lastPrice.toFixed(2):"—"}</p>
                  <p className={`text-[0.65rem] font-semibold ${q?.changePercent==null?"text-muted-foreground":up?"text-bull":"text-bear"}`}>
                    {q?.changePercent!=null?`${up?"+":""}${q.changePercent.toFixed(2)}%`:"—"}
                  </p>
                </div>
              </Link>
            );
          })}
        </div>
      </section>
    )}
    <FundamentalDetail title={detail??"Shareholders"} symbol={symbol} currency={currency} open={detail!=null} onOpenChange={open=>{if(!open)setDetail(null);}}><p className="text-xs text-muted-foreground py-2">Latest snapshot: {latestDate?.slice(0,10)??"not supplied"}</p><div className="overflow-x-auto" tabIndex={0} aria-label="Shareholder disclosure table"><table className="w-full text-sm"><thead><tr className="text-xs text-muted-foreground"><th className="min-w-[180px] text-left p-2">Holder</th><th className="p-2">Type</th><th className="p-2 text-right">Owned</th><th className="min-w-[100px] p-2 text-right">Shares</th></tr></thead><tbody>{(detail==="Institutions"?institutions:unique).map(r=><tr key={r.holderName} className="border-t border-border"><th className="p-2 text-left font-normal">{r.holderName}</th><td className="p-2 capitalize">{r.holderType}</td><td className="p-2 text-right tabular-nums"><RollingNumber value={financialNumber(r.percentHeld)} />%</td><td className="p-2 text-right tabular-nums"><RollingNumber value={financialNumber(r.sharesHeld)} /></td></tr>)}</tbody></table></div>{!unique.length&&<p className="text-sm py-3">No verified holder details are available.</p>}<p className="text-xs text-muted-foreground py-3">Source: ownership disclosures. Older snapshots are excluded rather than added to current ownership.</p></FundamentalDetail>
  </>;
}
export function OperationalEfficiency({symbol,currency,employees,history}: {symbol:string;currency:string;employees?:string;history:FinancialHistoryEntry[]}) {
  const [open,setOpen]=useState(false),[metric,setMetric]=useState("Revenue / employee");
  const count=employees&&/^\s*[\d,]+\s*$/.test(employees)?Number(employees.replaceAll(",","")):null;
  const latest=[...history].filter(r=>!r.fiscalQuarter).sort((a,b)=>b.fiscalYear-a.fiscalYear)[0];
  const values={"Revenue / employee":latest?.revenue,"Operating profit / employee":latest?.operatingIncome};
  const selected=finiteFinancial(values[metric]);
  const value=count!=null&&count>0&&selected!=null?selected/count:null;
  return <section className="border-t border-border py-3 space-y-2"><FundamentalHeading title="Operational efficiency" onOpen={()=>setOpen(true)}/><div role="tablist" aria-label="Efficiency metric" className="flex gap-1 overflow-x-auto">{Object.keys(values).map(m=><button role="tab" key={m} aria-selected={metric===m} className={financialTab(metric===m)} onClick={()=>setMetric(m)}>{m}</button>)}</div><p className="text-xl font-semibold"><RollingNumber value={financialNumber(value,currency)} /></p><p className="text-xs text-muted-foreground"><RollingNumber value={count?`${financialNumber(count)} employees in the current profile. `:"No dated headcount disclosure on file. "} />Current-profile illustration, not a historical productivity trend.</p><FundamentalDetail title="Operational efficiency" symbol={symbol} currency={currency} open={open} onOpenChange={setOpen}><p className="py-3 text-sm text-muted-foreground">A historical comparison needs employee counts dated to each fiscal period. Today's headcount is not applied to past years.</p><div className="overflow-x-auto"><table className="w-full whitespace-nowrap text-sm"><thead><tr><th className="text-left p-2">Period</th><th className="text-right p-2">Profile headcount</th><th className="text-right p-2">Revenue / employee</th><th className="text-right p-2">Operating profit / employee</th></tr></thead><tbody><tr className="border-t border-border"><td className="p-2">{latest?financialPeriod(latest):"—"}</td><td className="text-right p-2"><RollingNumber value={financialNumber(count)} /></td>{Object.values(values).map((v,i)=><td className="text-right p-2" key={i}><RollingNumber value={count&&finiteFinancial(v)!=null?financialNumber(Number(v)/count):"—"} /></td>)}</tr></tbody></table></div><p className="text-xs text-muted-foreground py-2">{currency} · Mixed-date illustration; not verified same-period employee efficiency. Headcount YoY and history are unavailable.</p><Link to={`/compare?symbols=${encodeURIComponent(symbol)}`} className="block text-primary text-sm font-semibold py-3">Compare company metrics →</Link></FundamentalDetail></section>;
}
export function SegmentDisclosure({symbol,currency}: {symbol:string;currency:string}) {
  const [kind,setKind]=useState("Business"),[open,setOpen]=useState(false);
  return <section className="border-t border-border py-3 space-y-2"><FundamentalHeading title="Revenue breakdown" onOpen={()=>setOpen(true)}/><div className="flex gap-1" role="tablist" aria-label="Revenue breakdown category">{["Business","Market"].map(k=><button key={k} role="tab" aria-selected={kind===k} className={financialTab(kind===k)} onClick={()=>setKind(k)}>{k}</button>)}</div><p className="text-sm text-muted-foreground">No verified {kind==="Business"?"business-segment":"geographic"} revenue figures are on file. Operating locations are not revenue weights.</p><FundamentalDetail title="Revenue breakdown" symbol={symbol} currency={currency} open={open} onOpenChange={setOpen}><p className="py-3 text-sm text-muted-foreground">A segment donut and revenue/share table need a company-published breakdown for a specific fiscal period. Neither is supplied by the current feed.</p></FundamentalDetail></section>;
}
