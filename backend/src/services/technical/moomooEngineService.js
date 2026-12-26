/** Clean-room Moomoo Engine bridge invoking the bounded Python financial-engine worker. */
import { pythonCalculation } from "../research/pythonCalculations.js";
import { ApiError } from "../../api/middleware/errorHandler.js";

export const MOOMOO_EXTRA_INDICATORS = new Set([
    "WMA", "DEMA", "TEMA", "HMA", "VWMA", "BBI",
    "BOLL", "BBIBOLL", "BBW", "KC", "DC", "ENE", "SAR", "SUPERTREND", "IC", "ALLIGAT",
    "VWAP", "TWAP", "NINE", "GMMA", "LSMA", "TSF", "CDP", "MIKE",
    "KDJ", "SLOWKD", "STOCHRSI", "SRSI", "CRSI", "RMI", "CCI", "WMSR", "DMI",
    "DMA", "CR", "ADTM", "DPO", "ARBR", "DDI", "PRICEOSC", "MI", "SRMI",
    "FISHER", "ER", "EFI", "EWO", "OSC", "RCI", "SMIE", "SQUEEZE", "RVGI",
    "ROC", "MTM", "TRIX", "BIAS", "AROON", "PSY", "BOP", "CMO", "CHOP", "TSI", "AO",
    "ATR", "OBV", "MFI", "VR", "RVOL", "EMV", "WVAD", "VOSC", "VMACD", "VROC", "VRSI", "VSTD", "VOLAT",
]);

function lastValid(values) {
    if (Array.isArray(values)) {
        for (let i = values.length - 1; i >= 0; i--) {
            if (values[i] != null) return values[i];
        }
        return null;
    }
    if (values && typeof values === "object") {
        const latest = {};
        for (const [k, arr] of Object.entries(values)) {
            latest[k] = lastValid(arr);
        }
        return latest;
    }
    return null;
}

export const moomooEngineService = {
    async computeIndicator(candles, type, params = {}) {
        const values = await pythonCalculation("moomoo_indicator", [candles, type, params]);
        return { values, latest: lastValid(values) };
    },
    async evaluateFormula(candles, formula, params = {}) {
        try {
            return await pythonCalculation("mylang_formula", [candles, formula, params]);
        } catch (err) {
            const detail = typeof err?.workerDetail === "string" ? err.workerDetail : "";
            if (err instanceof ApiError && err.statusCode === 503 && /ValueError|SyntaxError/i.test(detail)) {
                const clean = detail.replace(/^(ValueError|SyntaxError):\s*/i, "").trim();
                throw new ApiError(400, clean ? `Formula error: ${clean}` : "Invalid or unsupported MyLang formula syntax. Check variable names (C, O, H, L, V, VOLUME), operators (:=, :, ==, AND, OR), and function arguments.");
            }
            throw err;
        }
    },
    async detectSignals(candles) {
        return pythonCalculation("quant_signals", [candles]);
    },
    async detectPatterns(candles, lookback = 60) {
        return pythonCalculation("chart_patterns", [candles, lookback]);
    },
    async technicalSummary(candles) {
        return pythonCalculation("technical_summary", [candles]);
    },
    async chipDistribution(candles, options = {}) {
        const args = options && Object.keys(options).length > 0 ? [candles, options] : [candles];
        return pythonCalculation("chip_distribution", args);
    },
    async capitalFlow(candles, options = {}) {
        const args = options && Object.keys(options).length > 0 ? [candles, options] : [candles];
        return pythonCalculation("capital_flow", args);
    },
    async f10MoatHealth(periods, sectorKind = "general") {
        return pythonCalculation("moat_health", [periods, sectorKind]);
    },
    async f10Bundle(periods, prices = [], sectorKind = "general") {
        return pythonCalculation("f10_bundle", [periods, prices, sectorKind]);
    },
    async valuationBands(points) {
        return pythonCalculation("valuation_bands", [points]);
    },
    async scanMarketSignals(universeCandles) {
        return pythonCalculation("market_signal_scanner", [universeCandles]);
    },
    async runVisualStrategy(candles, config) {
        return pythonCalculation("visual_strategy", [candles, config]);
    },
};
