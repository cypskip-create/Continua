/// <reference types="node" />
import test from "node:test";
import assert from "node:assert/strict";
import { computeHoldingsPriceReplay } from "../src/lib/holdingsPriceReplay.ts";

test("holdings price replay computes immediate real portfolio series from historical NSE closes and live quotes", () => {
  const holdings = [
    { symbol: "SCOM", shares: 100, avg_cost: 15 },
    { symbol: "KCB", shares: 50, avg_cost: 30 },
  ];
  const closes = {
    SCOM: [
      { date: "2026-11-10", close: 15.5 },
      { date: "2026-11-12", close: 16.0 },
      { date: "2026-11-13", close: 16.5 },
    ],
    KCB: [
      { date: "2026-11-10", close: 31.0 },
      { date: "2026-11-12", close: 32.0 },
    ],
  };
  const live = {
    SCOM: { price: 17.0, previousClose: 16.5 },
    KCB: { price: 33.0, previousClose: 32.0 },
  };
  const pts = computeHoldingsPriceReplay(holdings, closes, { from: "2026-11-11", to: "2026-11-14" }, live);
  assert.deepEqual(
    pts.map((p) => ({ date: p.date, value: p.value, cost: p.cost })),
    [
      { date: "2026-11-12", value: 3200, cost: 3000 },
      { date: "2026-11-13", value: 3250, cost: 3000 },
      { date: "2026-11-14", value: 3350, cost: 3000 },
    ],
  );
});

test("1D window uses real previousClose to live price when fewer than 2 daily closes fall inside today", () => {
  const holdings = [{ symbol: "EQTY", shares: 200, avg_cost: 40 }];
  const live = { EQTY: { price: 45, previousClose: 44 } };
  const pts = computeHoldingsPriceReplay(holdings, {}, { from: "2026-11-14", to: "2026-11-14" }, live);
  assert.equal(pts.length, 2);
  assert.equal(pts[0].value, 8800);
  assert.equal(pts[1].value, 9000);
});
