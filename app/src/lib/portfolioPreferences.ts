import { useCallback, useEffect, useState } from "react";

export const PORTFOLIO_TIMEFRAMES = ["1D", "1W", "1M", "3M", "YTD", "1Y", "ALL"] as const;
export type PortfolioTimeframe = (typeof PORTFOLIO_TIMEFRAMES)[number];

export interface PortfolioPreferences {
  showBalance: boolean;
  timeframe: PortfolioTimeframe;
}

const STORAGE_KEY = "continua:portfolio-prefs:v1";
const SYNC_EVENT = "continua:portfolio-prefs-change";
const DEFAULTS: PortfolioPreferences = { showBalance: true, timeframe: "1M" };

let memoryPrefs: PortfolioPreferences = { ...DEFAULTS };

export function loadPortfolioPreferences(): PortfolioPreferences {
  try {
    const raw = typeof window !== "undefined" ? window.localStorage.getItem(STORAGE_KEY) : null;
    if (raw) {
      const parsed = JSON.parse(raw);
      memoryPrefs = {
        showBalance: typeof parsed?.showBalance === "boolean" ? parsed.showBalance : DEFAULTS.showBalance,
        timeframe: PORTFOLIO_TIMEFRAMES.includes(parsed?.timeframe) ? parsed.timeframe : DEFAULTS.timeframe,
      };
    }
  } catch {
    /* Fall back to in-memory preferences when storage is unavailable. */
  }
  return { ...memoryPrefs };
}

export function savePortfolioPreferences(patch: Partial<PortfolioPreferences>): PortfolioPreferences {
  const next: PortfolioPreferences = {
    ...loadPortfolioPreferences(),
    ...patch,
  };
  memoryPrefs = next;
  try {
    if (typeof window !== "undefined") {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      window.dispatchEvent(new CustomEvent(SYNC_EVENT, { detail: next }));
    }
  } catch {
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent(SYNC_EVENT, { detail: next }));
    }
  }
  return { ...next };
}

export function usePortfolioPreferences() {
  const [prefs, setPrefs] = useState<PortfolioPreferences>(() => loadPortfolioPreferences());

  useEffect(() => {
    const onSync = (event: Event) => {
      const detail = (event as CustomEvent<PortfolioPreferences>).detail;
      setPrefs(detail ? { ...detail } : loadPortfolioPreferences());
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === STORAGE_KEY) setPrefs(loadPortfolioPreferences());
    };
    window.addEventListener(SYNC_EVENT, onSync);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(SYNC_EVENT, onSync);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  const setShowBalance = useCallback((value: boolean | ((prev: boolean) => boolean)) => {
    const current = loadPortfolioPreferences().showBalance;
    const nextVal = typeof value === "function" ? value(current) : value;
    setPrefs(savePortfolioPreferences({ showBalance: nextVal }));
  }, []);

  const setTimeframe = useCallback((timeframe: PortfolioTimeframe) => {
    if (!PORTFOLIO_TIMEFRAMES.includes(timeframe)) return;
    setPrefs(savePortfolioPreferences({ timeframe }));
  }, []);

  return {
    showBalance: prefs.showBalance,
    timeframe: prefs.timeframe,
    setShowBalance,
    setTimeframe,
  };
}
