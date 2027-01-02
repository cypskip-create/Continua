import {describe,it,expect} from 'vitest';
import {annualRatioAt,prepareAnnualPeriods,sweepValuationRatiosOnly,sweepValuationSeries} from '../src/services/technical/valuationHistory.js';
describe('dated annual valuations',()=>{
 const periods=[{fiscalYear:2017,periodEnd:'2017-12-31',reportedAt:'2018-03-07',eps:6.43},{fiscalYear:2026,periodEnd:'2026-12-31',reportedAt:'2027-03-15',eps:5.76}];
 it('explains KCB historical and current prices without using a future filing',()=>{
  expect(annualRatioAt(periods,49.69,'2026-09-12','pe').ratio).toBeCloseTo(7.73,2);
  expect(annualRatioAt(periods,89.75,'2026-10-09','pe').ratio).toBeCloseTo(13.96,2);
  expect(annualRatioAt(periods,89.75,'2026-10-09','pe').fiscalYear).toBe(2017);
 });
 it('never backfills disclosures, missing denominators or nonpositive EPS',()=>{
  expect(annualRatioAt(periods,50,'2017-12-31','pe').ratio).toBeNull();
  expect(annualRatioAt(periods,50,'2026-10-09','pb').ratio).toBeNull();
  expect(annualRatioAt([{...periods[0]!,eps:-2}],50,'2026-10-09','pe').ratio).toBeNull();
 });
 it('matches pre-indexed O(C+P) sweep bit-for-bit against per-date annualRatioAt',()=>{
  const entries=[
   {date:'2017-12-31',time:Date.parse('2017-12-31'),close:50},
   {date:'2026-09-12',time:Date.parse('2026-09-12'),close:49.69},
   {date:'2026-10-09',time:Date.parse('2026-10-09'),close:89.75},
   {date:'2027-03-15',time:Date.parse('2027-03-15'),close:92.16},
  ];
  const prepared=prepareAnnualPeriods(periods);
  const series=sweepValuationSeries(prepared,entries,'pe');
  entries.forEach((e,i)=>{
   const ref=annualRatioAt(periods,e.close,e.date,'pe');
   expect(series[i].ratio).toBe(ref.ratio);
   expect(series[i].fiscalYear).toBe(ref.fiscalYear);
   expect(series[i].denominator).toBe(ref.denominator);
  });
  const compact=sweepValuationRatiosOnly(prepared,entries,['pe','pb']);
  expect(compact.pe.length).toBe(3);
  expect(compact.pb.length).toBe(0);
  expect(compact.pe[2]).toBeCloseTo(92.16/5.76,8);
 });
});

