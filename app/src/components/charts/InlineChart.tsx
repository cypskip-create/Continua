import { RollingNumber } from "@/components/shared/RollingNumber";
import { createContext, useContext, useEffect, useMemo, useState, type ComponentProps } from 'react';
import { ResponsiveContainer, Tooltip } from 'recharts';

type Readout = { label: string; values: { name: string; value: string; color?: string }[] };
const ReadoutContext = createContext<((value: Readout | null) => void) | null>(null);
const number = new Intl.NumberFormat('en-KE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * Formats chart readout numbers concisely: millions, billions, and trillions
 * use compact suffixes (e.g. 1.56T, 12.40B, 450.20M) instead of unwieldy
 * 13-digit expanded strings.
 */
export function chartValue(value: unknown): string {
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return '—';
    const abs = Math.abs(value);
    if (abs >= 1e12) return `${(value / 1e12).toFixed(2)}T`;
    if (abs >= 1e9) return `${(value / 1e9).toFixed(2)}B`;
    if (abs >= 1e6) return `${(value / 1e6).toFixed(2)}M`;
    if (abs >= 1e4) return `${(value / 1e3).toFixed(1)}K`;
    return number.format(value);
  }
  if (Array.isArray(value)) return value.map(chartValue).join(' – ');
  return value == null ? '—' : String(value);
}

/** Reserve space above the plot so inspecting data never obscures the curve.
 *  Pass `showReadout={false}` when values are already displayed directly below
 *  each bar so tapping does not show redundant top numbers. */
export function InlineChartContainer({
  children,
  width = '100%',
  height = '100%',
  showReadout = true,
  ...props
}: ComponentProps<typeof ResponsiveContainer> & { showReadout?: boolean }) {
  const [readout, setReadout] = useState<Readout | null>(null);
  return (
    <ReadoutContext.Provider value={showReadout ? setReadout : null}>
      <div style={{ width, height, minWidth: 0, display: 'flex', flexDirection: 'column', touchAction: 'none' }}>
        {showReadout && (
          <div className="min-h-8 shrink-0 flex flex-wrap justify-end items-center gap-x-3 gap-y-1 text-xs tabular-nums pb-1.5" aria-label="Chart values">
            {readout && (
              <>
                <span className="text-muted-foreground">{readout.label}</span>
                {readout.values.map((item, index) => (
                  <span key={index} style={{ color: item.color }}>
                    {item.name}: <strong><RollingNumber value={item.value} /></strong>
                  </span>
                ))}
              </>
            )}
          </div>
        )}
        <div style={{ flex: 1, minHeight: 0, minWidth: 0 }}>
          <ResponsiveContainer {...props} width="100%" height="100%">{children}</ResponsiveContainer>
        </div>
      </div>
    </ReadoutContext.Provider>
  );
}

function ReadoutContent({
  active,
  payload,
  label,
  formatter,
}: {
  active?: boolean;
  payload?: readonly { name?: unknown; value?: unknown; color?: string; dataKey?: unknown }[];
  label?: unknown;
  formatter?: ComponentProps<typeof Tooltip>['formatter'];
}) {
  const publish = useContext(ReadoutContext);
  const serialized = JSON.stringify(
    active && payload?.length
      ? {
          label: String(label ?? ''),
          values: payload
            .filter((item) => item.dataKey !== 'band')
            .map((item) => {
              const name = String(item.name ?? item.dataKey ?? '');
              let formatted: string;
              if (typeof formatter === 'function') {
                try {
                  const res = (formatter as (v: unknown, n: string) => unknown)(item.value, name);
                  formatted = Array.isArray(res) ? String(res[0]) : String(res);
                } catch {
                  formatted = chartValue(item.value);
                }
              } else {
                formatted = chartValue(item.value);
              }
              return { name, value: formatted, color: item.color };
            }),
        }
      : null,
  );
  const readout = useMemo(() => JSON.parse(serialized) as Readout | null, [serialized]);
  useEffect(() => { publish?.(readout); }, [publish, readout]);
  useEffect(() => () => publish?.(null), [publish]);
  return null;
}

export function InlineChartTooltip(props: ComponentProps<typeof Tooltip>) {
  return <Tooltip {...props} content={<ReadoutContent formatter={props.formatter} />} />;
}
