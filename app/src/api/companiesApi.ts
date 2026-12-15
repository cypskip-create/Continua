import { continuaFetch } from "./client";
import type {
  CompanyProfile,
  CorporateAction,
  FinancialHistoryEntry,
  OwnershipRecord,
  Quote,
  ResearchBundle,
  StockEarningsEvent,
} from "./types";
import type { MarketStatistics } from "@/hooks/useMarketStatistics";
import type { ValuationResult } from "./valuationApi";
import type { PriceObservation } from "@/lib/priceHistory";

export interface StockSnapshot {
  symbol: string;
  exchange: string;
  asOf: string;
  quote: Quote | null;
  profile: CompanyProfile | null;
  history: PriceObservation[];
  statistics: MarketStatistics | null;
  research: ResearchBundle | null;
  financials: {
    annual: FinancialHistoryEntry[];
    quarterly: FinancialHistoryEntry[];
  };
  dividends: CorporateAction[];
  corporateActions: CorporateAction[];
  earnings: StockEarningsEvent[];
  ownership: OwnershipRecord[];
  valuation: ValuationResult | null;
}

export const companiesApi = {
  getProfile(symbol: string, exchange = "NSE") {
    return continuaFetch<CompanyProfile>(`/companies/${encodeURIComponent(symbol)}`, { params: { exchange } });
  },
  getSnapshot(symbol: string, exchange = "NSE", signal?: AbortSignal) {
    return continuaFetch<StockSnapshot>(`/companies/${encodeURIComponent(symbol)}/snapshot`, {
      signal,
      params: { exchange },
    });
  },
};
