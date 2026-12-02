import { safePage } from "./errorReports.js";

export type WebVitalName = "LCP" | "INP" | "CLS" | "FCP" | "TTFB";
export type WebVitalRating = "good" | "needs-improvement" | "poor";

export interface WebVitalEvent {
  metric: WebVitalName;
  value: number;
  rating: WebVitalRating;
  route: string;
  revision: string;
  browser: "chromium" | "firefox" | "safari" | "other";
  device: "mobile" | "desktop" | "other";
  connection: "slow-2g" | "2g" | "3g" | "4g" | "unknown";
  timestamp: string;
}

const THRESHOLDS: Record<WebVitalName, [number, number]> = {
  LCP: [2500, 4000],
  INP: [200, 500],
  CLS: [0.1, 0.25],
  FCP: [1800, 3000],
  TTFB: [800, 1800],
};

export function rateWebVital(metric: WebVitalName, value: number): WebVitalRating {
  const [good, poor] = THRESHOLDS[metric];
  if (value <= good) return "good";
  if (value <= poor) return "needs-improvement";
  return "poor";
}

function detectBrowser(ua: string): WebVitalEvent["browser"] {
  if (/Firefox/.test(ua)) return "firefox";
  if (/Chrome|Chromium|Edg/.test(ua)) return "chromium";
  if (/Safari/.test(ua)) return "safari";
  return "other";
}

function detectDevice(ua: string): WebVitalEvent["device"] {
  if (/Mobile|Android|iPhone|iPad/.test(ua)) return "mobile";
  return "desktop";
}

function detectConnection(): WebVitalEvent["connection"] {
  const nav = navigator as Navigator & { connection?: { effectiveType?: string } };
  const effective = nav.connection?.effectiveType;
  if (effective === "slow-2g" || effective === "2g" || effective === "3g" || effective === "4g") {
    return effective;
  }
  return "unknown";
}

/**
 * Privacy-safe, zero-dependency Real User Monitoring (RUM) for Core Web Vitals.
 * Collects LCP, INP, CLS, FCP, and TTFB via native PerformanceObserver and reports
 * enumerated, PII-free summaries on page hide when telemetry is enabled.
 */
export function installWebVitals({
  enabled = false,
  revision = "unknown",
  send,
}: {
  enabled?: boolean;
  revision?: string;
  send?: (event: WebVitalEvent) => void;
} = {}): () => void {
  if (
    !enabled ||
    typeof window === "undefined" ||
    typeof PerformanceObserver === "undefined" ||
    navigator.doNotTrack === "1"
  ) {
    return () => {};
  }

  const ua = navigator.userAgent;
  const browser = detectBrowser(ua);
  const device = detectDevice(ua);
  const safeRevision = /^[a-f0-9]{40}$/i.test(revision) ? revision : "unknown";
  const sent = new Set<WebVitalName>();
  const observers: PerformanceObserver[] = [];

  let latestLcp: number | null = null;
  let maxInp = 0;
  let clsValue = 0;
  let fcpValue: number | null = null;

  const dispatch = (metric: WebVitalName, rawValue: number) => {
    if (sent.has(metric) || !Number.isFinite(rawValue) || rawValue < 0) return;
    sent.add(metric);
    const value = metric === "CLS" ? Math.round(rawValue * 1000) / 1000 : Math.round(rawValue);
    const event: WebVitalEvent = {
      metric,
      value,
      rating: rateWebVital(metric, value),
      route: safePage(window.location.pathname),
      revision: safeRevision,
      browser,
      device,
      connection: detectConnection(),
      timestamp: new Date().toISOString(),
    };
    if (send) {
      try {
        send(event);
      } catch {
        // Telemetry must never interrupt user experience.
      }
      return;
    }
    try {
      void fetch("/api/telemetry/vitals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "omit",
        redirect: "error",
        keepalive: true,
        body: JSON.stringify(event),
      })
        .then((res) => res.body?.cancel())
        .catch(() => {});
    } catch {
      // Telemetry must never interrupt user experience.
    }
  };

  // TTFB from Navigation Timing Level 2
  try {
    const navEntries = performance.getEntriesByType("navigation") as PerformanceNavigationTiming[];
    if (navEntries[0] && navEntries[0].responseStart > 0) {
      dispatch("TTFB", navEntries[0].responseStart);
    }
  } catch {
    // Unsupported browser API
  }

  const observe = (
    type: string,
    onEntry: (entry: PerformanceEntry) => void,
    extraOptions?: Record<string, unknown>,
  ) => {
    try {
      const po = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) onEntry(entry);
      });
      po.observe({ type, buffered: true, ...extraOptions } as PerformanceObserverInit);
      observers.push(po);
    } catch {
      // Metric type not supported in this browser
    }
  };

  observe("largest-contentful-paint", (entry) => {
    latestLcp = entry.startTime;
  });

  observe("paint", (entry) => {
    if (entry.name === "first-contentful-paint" && fcpValue === null) {
      fcpValue = entry.startTime;
      dispatch("FCP", fcpValue);
    }
  });

  observe("layout-shift", (entry) => {
    const ls = entry as PerformanceEntry & { value?: number; hadRecentInput?: boolean };
    if (!ls.hadRecentInput && typeof ls.value === "number") {
      clsValue += ls.value;
    }
  });

  observe(
    "event",
    (entry) => {
      const ev = entry as PerformanceEntry & { duration?: number; interactionId?: number };
      if (ev.interactionId && typeof ev.duration === "number" && ev.duration > maxInp) {
        maxInp = ev.duration;
      }
    },
    { durationThreshold: 40 },
  );

  const flush = () => {
    if (latestLcp !== null) dispatch("LCP", latestLcp);
    if (maxInp > 0) dispatch("INP", maxInp);
    dispatch("CLS", clsValue);
    if (fcpValue !== null) dispatch("FCP", fcpValue);
  };

  const onVisibilityChange = () => {
    if (document.visibilityState === "hidden") flush();
  };

  document.addEventListener("visibilitychange", onVisibilityChange, { passive: true });
  window.addEventListener("pagehide", flush, { passive: true });

  return () => {
    document.removeEventListener("visibilitychange", onVisibilityChange);
    window.removeEventListener("pagehide", flush);
    for (const po of observers) {
      try {
        po.disconnect();
      } catch {
        // Ignore cleanup errors
      }
    }
  };
}
