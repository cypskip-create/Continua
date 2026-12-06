/// <reference types="node" />
import test from "node:test";
import assert from "node:assert/strict";
import { computeHoldingsPriceReplay, selectPortfolioSeries } from "../src/lib/holdingsPriceReplay.ts";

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

test("illiquid holding with no historical closes falls back to live previousClose instead of wiping out liquid holdings history", () => {
  const holdings = [
    { symbol: "SCOM", shares: 100, avg_cost: 30 },
    { symbol: "ILLIQ", shares: 10, avg_cost: 50 },
  ];
  const closes = {
    SCOM: [
      { date: "2026-11-20", close: 32 },
      { date: "2026-11-25", close: 34 },
      { date: "2026-12-04", close: 35 },
    ],
    ILLIQ: [],
  };
  const live = {
    SCOM: { price: 34.8, previousClose: 35.2 },
    ILLIQ: { price: 52, previousClose: 51 },
  };
  const pts = computeHoldingsPriceReplay(holdings, closes, { from: "2026-11-06", to: "2026-12-06" }, live);
  assert.equal(pts.length, 4);
  assert.equal(pts[0].value, 100 * 32 + 10 * 51);
  assert.equal(pts[pts.length - 1].value, 4000);
});

test("selectPortfolioSeries prefers continuous holdings replay when recorded snapshots are stale, sparse, or flat", () => {
  const staleFlatSnapshots = [
    { date: "2026-11-29", timestamp: Date.parse("2026-11-29T00:00:00Z"), value: 295617.07, cost: 268332.4 },
    { date: "2026-12-01", timestamp: Date.parse("2026-12-01T00:00:00Z"), value: 295617.07, cost: 268332.4 },
  ];
  const replay = [
    { date: "2026-11-10", timestamp: Date.parse("2026-11-10T00:00:00Z"), value: 278000, cost: 268332.4 },
    { date: "2026-11-18", timestamp: Date.parse("2026-11-18T00:00:00Z"), value: 285500, cost: 268332.4 },
    { date: "2026-11-26", timestamp: Date.parse("2026-11-26T00:00:00Z"), value: 291200, cost: 268332.4 },
    { date: "2026-12-04", timestamp: Date.parse("2026-12-04T00:00:00Z"), value: 296557.43, cost: 268332.4 },
    { date: "2026-12-06", timestamp: Date.parse("2026-12-06T00:00:00Z"), value: 295617.07, cost: 268332.4 },
  ];
  const picked = selectPortfolioSeries({
    recordedPoints: staleFlatSnapshots,
    holdingsReplayPoints: replay,
    range: { from: "2026-11-07", to: "2026-12-06" },
    timeframe: "1M",
  });
  assert.equal(picked.basis, "holdings_replay");
  assert.equal(picked.points.length, 5);
  assert.equal(picked.points[picked.points.length - 1].date, "2026-12-06");
});

test("selectPortfolioSeries uses recorded snapshots when fresh and well-covered across the window", () => {
  const freshRecorded = [
    { date: "2026-11-10", timestamp: Date.parse("2026-11-10T00:00:00Z"), value: 280000, cost: 268000 },
    { date: "2026-11-15", timestamp: Date.parse("2026-11-15T00:00:00Z"), value: 284000, cost: 268000 },
    { date: "2026-11-20", timestamp: Date.parse("2026-11-20T00:00:00Z"), value: 288000, cost: 268000 },
    { date: "2026-11-25", timestamp: Date.parse("2026-11-25T00:00:00Z"), value: 291000, cost: 268000 },
    { date: "2026-12-01", timestamp: Date.parse("2026-12-01T00:00:00Z"), value: 294000, cost: 268000 },
    { date: "2026-12-05", timestamp: Date.parse("2026-12-05T00:00:00Z"), value: 295617.07, cost: 268000 },
  ];
  const replay = freshRecorded.map((p) => ({ ...p, value: p.value + 50 }));
  const picked = selectPortfolioSeries({
    recordedPoints: freshRecorded,
    holdingsReplayPoints: replay,
    range: { from: "2026-11-07", to: "2026-12-06" },
    timeframe: "1M",
  });
  assert.equal(picked.basis, "recorded");
  assert.equal(picked.points.length, 6);
});
