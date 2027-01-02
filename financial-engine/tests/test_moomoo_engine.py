import pathlib
import sys
import unittest
from datetime import datetime, timedelta, timezone

ROOT = pathlib.Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from continua_engine import (
    moomoo_indicators as mi,
    mylang,
    signals_patterns as sp,
    chip_capital_flow as ccf,
    f10_analytics as f10,
    execution,
    market_intelligence,
)
import worker


def _sample_candles(n=90, start_price=20.0):
    base = datetime(2025, 1, 2, tzinfo=timezone.utc)
    candles = []
    price = start_price
    for i in range(n):
        # Smooth upward trend with oscillating pullback so crosses, patterns & bands trigger
        wave = 1.2 if (i % 14) < 8 else -0.85
        op = round(price, 2)
        cl = round(max(1.0, price + wave * 0.25), 2)
        hi = round(max(op, cl) + 0.45, 2)
        lo = round(max(0.5, min(op, cl) - 0.35), 2)
        vol = 100_000 + (i % 7) * 25_000
        candles.append({
            "timestamp": (base + timedelta(days=i)).isoformat().replace("+00:00", "Z"),
            "open": op,
            "high": hi,
            "low": lo,
            "close": cl,
            "volume": vol,
        })
        price = cl
    return candles


class MoomooEngineTests(unittest.TestCase):
    def test_all_supported_moomoo_indicators_compute(self):
        candles = _sample_candles(90)
        for ind in mi.SUPPORTED_INDICATORS:
            res = mi.compute_indicator(candles, ind)
            if isinstance(res, list):
                self.assertEqual(len(res), len(candles), ind)
            elif isinstance(res, dict):
                self.assertTrue(len(res) > 0, ind)
                for series in res.values():
                    self.assertEqual(len(series), len(candles), f"{ind}")
            else:
                self.fail(f"Unexpected result type for {ind}")

    def test_mylang_formula_engine_matches_builtin_and_blocks_unsafe(self):
        candles = _sample_candles(40)
        script = """
        // Moomoo PSY & BOLL-style script
        M5 := MA(CLOSE, 5);
        M10 : MA(CLOSE, 10), COLORRED, LINETHICK2;
        SPREAD : M5 - M10, COLORSTICK;
        PSY : COUNT(CLOSE > REF(CLOSE, 1), 12) / 12 * 100;
        """
        res = mylang.evaluate_mylang(candles, script)
        self.assertEqual(len(res["outputs"]), 3)
        self.assertEqual([o["name"] for o in res["outputs"]], ["M10", "SPREAD", "PSY"])
        self.assertIsNotNone(res["outputs"][0]["latest"])
        self.assertAlmostEqual(res["outputs"][0]["latest"], mi.compute_indicator(candles, "SMA", {"period": 10})[-1], places=3)
        # Reject unknown/unsafe identifiers
        with self.assertRaises(ValueError):
            mylang.evaluate_mylang(candles, "__import__('os')")

    def test_quant_signals_patterns_and_technical_summary(self):
        candles = _sample_candles(80)
        sig = sp.detect_quant_signals(candles)
        self.assertEqual(len(sig["signals"]), 26)
        self.assertIsInstance(sig["activeSignals"], list)
        pat = sp.detect_chart_patterns(candles)
        self.assertIn("candlestickPatterns", pat)
        self.assertIn("chartPatterns", pat)
        summary = sp.technical_summary(candles)
        self.assertIn(summary["rating"], ("Strong Buy", "Buy", "Neutral", "Sell", "Strong Sell"))
        self.assertGreater(summary["counts"]["buy"] + summary["counts"]["sell"] + summary["counts"]["neutral"], 5)

    def test_chip_distribution_and_capital_flow(self):
        candles = _sample_candles(60)
        chips = ccf.chip_distribution(candles, buckets=30)
        self.assertTrue(chips["available"])
        self.assertGreaterEqual(chips["profitRatio"], 0.0)
        self.assertLessEqual(chips["profitRatio"], 100.0)
        self.assertEqual(len(chips["buckets"]), 30)
        flow = ccf.capital_flow_analysis(candles)
        self.assertTrue(flow["available"])
        self.assertIn("d20", flow["summary"])
        self.assertIsNotNone(flow["cmf20"])
        # Zero-volume candles return explicit unavailable rather than NaN
        no_vol = [{**c, "volume": 0} for c in candles]
        self.assertFalse(ccf.chip_distribution(no_vol)["available"])
        self.assertFalse(ccf.capital_flow_analysis(no_vol)["available"])

    def test_f10_dupont_efficiency_bands_and_moat(self):
        periods = [
            {"fiscalYear": 2022, "periodEnd": "2022-12-31", "currency": "KES", "revenue": 1000, "operatingIncome": 300, "profitBeforeTax": 280, "netIncome": 200, "totalAssets": 2000, "totalEquity": 800, "operatingCashFlow": 240, "capex": 40, "totalDebt": 300, "cash": 200, "dividendsPaid": 80},
            {"fiscalYear": 2023, "periodEnd": "2023-12-31", "currency": "KES", "revenue": 1150, "operatingIncome": 360, "profitBeforeTax": 340, "netIncome": 240, "totalAssets": 2200, "totalEquity": 920, "operatingCashFlow": 280, "capex": 50, "totalDebt": 280, "cash": 250, "dividendsPaid": 90},
            {"fiscalYear": 2024, "periodEnd": "2024-12-31", "currency": "KES", "revenue": 1300, "operatingIncome": 420, "profitBeforeTax": 400, "netIncome": 290, "totalAssets": 2400, "totalEquity": 1050, "operatingCashFlow": 330, "capex": 60, "totalDebt": 250, "cash": 320, "dividendsPaid": 110},
        ]
        summary = f10.moat_and_health_summary(periods)
        self.assertEqual(summary["economicMoat"], "Wide")
        self.assertEqual(summary["financialHealth"], "Strong")
        self.assertEqual(summary["capitalAllocation"], "Exemplary")
        self.assertIn(summary["uncertainty"], ("Low", "Medium"))
        self.assertTrue(len(summary["bullsSay"]) >= 2)
        self.assertIsInstance(summary["bearsSay"], list)
        self.assertEqual(len(summary["dupont"]), 3)
        self.assertAlmostEqual(summary["dupont"][-1]["roePercent"], 290 / 1050 * 100, places=2)
        bands = f10.valuation_bands([{"ratio": v} for v in [6.5, 7.2, 8.0, 9.5, 11.0, 12.5, 7.8]])
        self.assertIsNotNone(bands)
        self.assertEqual(bands["observations"], 7)
        self.assertIn("percentileRank", bands)

    def test_backtest_moomoo_strategies_and_overview_metrics(self):
        candles = _sample_candles(120)
        for strat in ("sma_cross", "ema_cross", "rsi_reversion", "macd_cross", "boll_breakout", "kdj_cross", "sar_reversal", "multi_signal"):
            res = execution.backtest(candles, {
                "symbol": "SCOM", "exchange": "NSE", "strategy": strat,
                "from": candles[0]["timestamp"], "to": candles[-1]["timestamp"],
            }, [])
            self.assertIsNotNone(res, strat)
            self.assertIn("sharpeRatio", res["metrics"])
            self.assertIn("profitFactor", res["metrics"])
            self.assertIn("equityCurve", res)

    def test_ai_market_monitor_breadth_and_anomalies(self):
        rows = [
            {"symbol": "SCOM", "sector": "Telecom", "changePercent": 7.5, "marketCap": 700_000, "lastPrice": 20.0, "previousClose": 18.6, "open": 19.3, "high": 20.5, "low": 19.0, "volume": 5_000_000, "avgVolume20d": 1_500_000, "week52High": 20.0, "week52Low": 12.0},
            {"symbol": "KCB", "sector": "Banking", "changePercent": -4.5, "marketCap": 120_000, "lastPrice": 35.0, "previousClose": 36.65, "open": 36.0, "high": 36.2, "low": 34.5, "volume": 800_000, "avgVolume20d": 700_000},
            {"symbol": "EQTY", "sector": "Banking", "changePercent": 1.2, "marketCap": 160_000, "lastPrice": 44.0, "previousClose": 43.48},
        ]
        res = market_intelligence.analyse_market(rows)
        self.assertEqual(res["breadth"]["advanceDeclineDiff"], 1)
        self.assertGreaterEqual(len(res["anomalies"]), 2)
        codes = {s["code"] for a in res["anomalies"] if a["symbol"] == "SCOM" for s in a["signals"]}
        self.assertIn("LIMIT_OR_SURGE", codes)
        self.assertIn("VOLUME_SURGE", codes)
        self.assertIn("HIGH_52W", codes)

    def test_worker_dispatch_all_new_operations(self):
        candles = _sample_candles(45)
        self.assertEqual(len(worker.execute("moomoo_indicator", [candles, "BOLL", {"period": 20}])["upper"]), 45)
        self.assertEqual(len(worker.execute("moomoo_indicator", [candles, "SUPERTREND", {"period": 10, "mult": 3.0}])["supertrend"]), 45)
        self.assertEqual(worker.execute("mylang_formula", [candles, "X:MA(C,5);"])["outputs"][0]["name"], "X")
        self.assertEqual(len(worker.execute("quant_signals", [candles])["signals"]), 26)
        self.assertIn("rating", worker.execute("technical_summary", [candles]))

    def test_mylang_extended_builtins_and_equality(self):
        candles = _sample_candles(60)
        res = mylang.evaluate_mylang(candles, "R:RSI(C,14);BU:BOLL_UP(20,2);V:MA(VOLUME,5);COND:C>=MA(C,5) And R==R;B:BARSLAST(COND);EX:EXIST(COND,5);")
        names = [o["name"] for o in res["outputs"]]
        self.assertEqual(names, ["R", "BU", "V", "COND", "B", "EX"])
        self.assertIsNotNone(res["outputs"][0]["latest"])
        self.assertIsNotNone(res["outputs"][1]["latest"])

    def test_cyq_support_resistance_and_order_tiers(self):
        candles = _sample_candles(80)
        chips = ccf.chip_distribution(candles, {"buckets": 30, "decayRate": 0.04})
        self.assertTrue(chips["available"])
        self.assertEqual(len(chips["buckets"]), 30)
        self.assertIn("supportPrice", chips)
        self.assertIn("resistancePrice", chips)
        flow = ccf.capital_flow_analysis(candles)
        self.assertEqual(len(flow["orderTiers"]), 4)
        self.assertIn("cumulativeNetFlow", flow["daily"][-1])

    def test_f10_bundle_respects_financial_sector_for_banks(self):
        bank_periods = [
            {"fiscalYear": 2022, "periodEnd": "2022-12-31", "currency": "KES", "revenue": 1000, "operatingIncome": 400, "profitBeforeTax": 380, "netIncome": 280, "totalAssets": 10000, "totalEquity": 1400, "operatingCashFlow": 300, "capex": 20, "totalDebt": 8500, "cash": 1200, "dividendsPaid": 90},
            {"fiscalYear": 2023, "periodEnd": "2023-12-31", "currency": "KES", "revenue": 1150, "operatingIncome": 460, "profitBeforeTax": 440, "netIncome": 320, "totalAssets": 11000, "totalEquity": 1600, "operatingCashFlow": 350, "capex": 25, "totalDebt": 9200, "cash": 1350, "dividendsPaid": 110},
            {"fiscalYear": 2024, "periodEnd": "2024-12-31", "currency": "KES", "revenue": 1300, "operatingIncome": 520, "profitBeforeTax": 500, "netIncome": 370, "totalAssets": 12000, "totalEquity": 1850, "operatingCashFlow": 410, "capex": 30, "totalDebt": 9900, "cash": 1500, "dividendsPaid": 130},
        ]
        bundle = worker.execute("f10_bundle", [bank_periods, [{"ratio": 5.5}, {"ratio": 6.2}, {"ratio": 5.8}], "Banking"])
        self.assertEqual(bundle["moatHealth"]["sectorKind"], "financial")
        self.assertEqual(bundle["moatHealth"]["financialHealth"], "Strong")
        self.assertFalse(any("Elevated leverage" in b for b in bundle["moatHealth"]["bearsSay"]))
        multi = worker.execute("f10_bundle", [bank_periods, {"pe": [5.5, 6.2, 5.8], "pb": [0.9, 1.1, 1.0], "ps": [2.0, 2.4, 2.2]}, "Banking"])
        self.assertEqual(multi["valuationBands"], bundle["valuationBands"])
        self.assertEqual(multi["valuationBandsByRatio"]["pe"], bundle["valuationBands"])
        self.assertEqual(multi["valuationBandsByRatio"]["pb"]["current"], 1.0)
        self.assertEqual(multi["valuationBandsByRatio"]["ps"]["observations"], 3)

    def test_market_signal_scanner_and_visual_strategy_builder(self):
        c1 = _sample_candles(90)
        c2 = _sample_candles(90)
        scan = worker.execute("market_signal_scanner", [[{"symbol": "SCOM", "name": "Safaricom", "candles": c1}, {"symbol": "EQTY", "name": "Equity Group", "candles": c2}]])
        self.assertEqual(scan["scanned"], 2)
        self.assertEqual(len(scan["all"]), 2)
        strat = worker.execute("visual_strategy", [c1, {
            "name": "RSI + SMA Trend",
            "entryLogic": "ALL",
            "exitLogic": "ANY",
            "entryConditions": [
                {"left": {"field": "PRICE"}, "op": ">", "right": {"field": "SMA", "period": 10}},
                {"left": {"field": "RSI", "period": 14}, "op": "<", "right": {"value": 75}},
            ],
            "exitConditions": [
                {"left": {"field": "PRICE"}, "op": "<", "right": {"field": "SMA", "period": 10}},
            ],
            "stopLossPercent": 8,
            "takeProfitPercent": 15,
            "initialCapital": 100000,
        }])
        self.assertEqual(strat["barsEvaluated"], 90)
        self.assertIn("sharpeRatio", strat)
        self.assertIn("equityCurve", strat)
        self.assertGreater(len(strat["equityCurve"]), 10)


if __name__ == "__main__":
    unittest.main()
