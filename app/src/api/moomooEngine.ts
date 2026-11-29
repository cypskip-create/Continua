/** Typed client helpers for Moomoo-inspired Continua Engine endpoints. */
import { continuaFetch } from "./client";

export type MoomooIndicatorType =
  | "SMA" | "EMA" | "WMA" | "DEMA" | "TEMA" | "HMA" | "VWMA" | "BBI"
  | "BOLL" | "BBIBOLL" | "BBW" | "KC" | "DC" | "ENE" | "SAR" | "IC" | "ALLIGAT"
  | "VWAP" | "TWAP" | "NINE" | "GMMA" | "LSMA" | "TSF" | "CDP" | "MIKE"
  | "RSI" | "MACD" | "KDJ" | "SLOWKD" | "STOCHRSI" | "SRSI" | "CRSI" | "RMI" | "CCI" | "WMSR" | "DMI"
  | "DMA" | "CR" | "ADTM" | "DPO" | "ARBR" | "DDI" | "PRICEOSC" | "MI" | "SRMI"
  | "FISHER" | "ER" | "EFI" | "EWO" | "OSC" | "RCI" | "SMIE" | "SQUEEZE" | "RVGI"
  | "ROC" | "MTM" | "TRIX" | "BIAS" | "AROON" | "PSY" | "BOP" | "CMO" | "CHOP" | "TSI" | "AO"
  | "ATR" | "OBV" | "MFI" | "VR" | "RVOL" | "EMV" | "WVAD" | "VOSC" | "VMACD" | "VROC" | "VRSI" | "VSTD" | "VOLAT";

export const MOOMOO_INDICATOR_CATALOG: Record<"Trend & Overlays" | "Momentum & Oscillators" | "Volume & Volatility", MoomooIndicatorType[]> = {
  "Trend & Overlays": [
    "SMA", "EMA", "WMA", "DEMA", "TEMA", "HMA", "VWMA", "BBI",
    "BOLL", "BBIBOLL", "BBW", "KC", "DC", "ENE", "SAR", "IC", "ALLIGAT",
    "VWAP", "TWAP", "NINE", "GMMA", "LSMA", "TSF", "CDP", "MIKE",
  ],
  "Momentum & Oscillators": [
    "RSI", "MACD", "KDJ", "SLOWKD", "STOCHRSI", "SRSI", "CRSI", "RMI", "CCI", "WMSR", "DMI",
    "DMA", "CR", "ADTM", "DPO", "ARBR", "DDI", "PRICEOSC", "MI", "SRMI",
    "FISHER", "ER", "EFI", "EWO", "OSC", "RCI", "SMIE", "SQUEEZE", "RVGI",
    "ROC", "MTM", "TRIX", "BIAS", "AROON", "PSY", "BOP", "CMO", "CHOP", "TSI", "AO",
  ],
  "Volume & Volatility": [
    "ATR", "OBV", "MFI", "VR", "RVOL", "EMV", "WVAD", "VOSC", "VMACD", "VROC", "VRSI", "VSTD", "VOLAT",
  ],
};

export interface QuantSignalItem {
  id: string;
  label: string;
  bias: "bullish" | "bearish" | "neutral";
  description: string;
}

export interface QuantSignalsResponse {
  symbol: string;
  exchange: string;
  timestamp: string | null;
  activeSignals: QuantSignalItem[];
  signals: Record<string, boolean>;
  bullishCount: number;
  bearishCount: number;
}

export interface TechnicalSummaryResponse {
  symbol: string;
  exchange: string;
  timestamp: string | null;
  close: number;
  rating: "Strong Buy" | "Buy" | "Neutral" | "Sell" | "Strong Sell";
  score: number;
  counts: { buy: number; sell: number; neutral: number };
  movingAverages: { buy: number; sell: number; neutral: number; score: number; rating: string; items: Array<{ name: string; value: number; action: string }> };
  oscillators: { buy: number; sell: number; neutral: number; score: number; rating: string; items: Array<{ name: string; value: number; action: string }> };
  signals: QuantSignalsResponse;
  patterns: { patterns: Array<Record<string, unknown>>; candlestickPatterns: Array<Record<string, unknown>>; chartPatterns: Array<Record<string, unknown>> };
}

export interface MyLangFormulaResponse {
  symbol: string;
  exchange: string;
  timestamps: string[];
  outputs: Array<{ name: string; values: Array<number | null>; latest: number | null; styles: string[] }>;
  engine: string;
}

export interface ChipDistributionResponse {
  symbol: string;
  exchange: string;
  available: boolean;
  currentPrice?: number;
  profitRatio: number | null;
  averageCost: number | null;
  peakCost?: number;
  band70?: { low: number; high: number; concentrationPercent: number | null };
  band90?: { low: number; high: number; concentrationPercent: number | null };
  buckets: Array<{ priceLow: number; priceHigh: number; priceMid: number; sharePercent: number; inProfit: boolean }>;
  basis?: string;
}

export interface CapitalFlowResponse {
  symbol: string;
  exchange: string;
  available: boolean;
  cmf20?: number | null;
  relativeVolume?: number | null;
  summary?: Record<string, { sessions: number; inflow: number; outflow: number; netFlow: number; inflowPercent: number | null }>;
  daily: Array<{ timestamp: string; close: number; volume: number; inflow: number; outflow: number; netFlow: number; clv: number; adLine: number }>;
  basis?: string;
}

export interface ScreenerPreset {
  id: string;
  name: string;
  description: string;
  filters: Record<string, string | number>;
}

export function fetchMoomooIndicator<T = unknown>(
  symbol: string,
  type: MoomooIndicatorType,
  params: { exchange?: string; period?: number; fast?: number; slow?: number; signal?: number; width?: number; from?: string; to?: string } = {},
) {
  return continuaFetch<T>(`/indicators/${encodeURIComponent(symbol.toUpperCase())}`, {
    params: { type, ...params },
  });
}

export function fetchQuantSignals(symbol: string, exchange = "NSE") {
  return continuaFetch<QuantSignalsResponse>(`/indicators/${encodeURIComponent(symbol.toUpperCase())}/signals`, { params: { exchange } });
}

export function fetchChartPatterns(symbol: string, exchange = "NSE") {
  return continuaFetch<{ symbol: string; exchange: string; patterns: Array<Record<string, unknown>>; candlestickPatterns: Array<Record<string, unknown>>; chartPatterns: Array<Record<string, unknown>> }>(
    `/indicators/${encodeURIComponent(symbol.toUpperCase())}/patterns`,
    { params: { exchange } },
  );
}

export function fetchTechnicalSummary(symbol: string, exchange = "NSE") {
  return continuaFetch<TechnicalSummaryResponse>(`/indicators/${encodeURIComponent(symbol.toUpperCase())}/summary`, { params: { exchange } });
}

export function evaluateMyLangFormula(symbol: string, formula: string, params: Record<string, number> = {}, exchange = "NSE") {
  return continuaFetch<MyLangFormulaResponse>(`/indicators/${encodeURIComponent(symbol.toUpperCase())}/formula`, {
    method: "POST",
    body: { exchange, formula, params },
  });
}

export function fetchChipDistribution(symbol: string, exchange = "NSE") {
  return continuaFetch<ChipDistributionResponse>(`/volume-profile/${encodeURIComponent(symbol.toUpperCase())}/chips`, { params: { exchange } });
}

export function fetchCapitalFlow(symbol: string, exchange = "NSE") {
  return continuaFetch<CapitalFlowResponse>(`/volume-profile/${encodeURIComponent(symbol.toUpperCase())}/capital-flow`, { params: { exchange } });
}

export function fetchF10Analytics<T = Record<string, unknown>>(symbol: string, exchange = "NSE") {
  return continuaFetch<T>(`/engine/f10/${encodeURIComponent(symbol.toUpperCase())}`, { params: { exchange } });
}

export function fetchScreenerPresets() {
  return continuaFetch<ScreenerPreset[]>("/screener/presets");
}
