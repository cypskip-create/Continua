import { AreaChart, Area, XAxis, YAxis, Tooltip, ResponsiveContainer, ReferenceDot } from 'recharts';

function computeYDomain(points) {
  const vals = (points ?? []).map((p) => Number(p?.value)).filter((v) => Number.isFinite(v));
  if (!vals.length) return ['auto', 'auto'];
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  const span = max - min;
  const pad = span > 0 ? span * 0.1 : Math.max(Math.abs(max) * 0.01, 1);
  return [Math.max(0, min - pad), max + pad];
}

function formatCompactAxis(value, tight) {
  return Intl.NumberFormat('en', {
    notation: 'compact',
    maximumFractionDigits: tight ? 1 : 0,
  }).format(value);
}

export default function HomeHistoryPlot({ points, gradient, color, inspected }) {
  const yDomain = computeYDomain(points);
  const tight = Array.isArray(yDomain) && typeof yDomain[0] === 'number' && typeof yDomain[1] === 'number'
    ? (yDomain[1] - yDomain[0]) / Math.max(Math.abs(yDomain[1]), 1) < 0.05
    : false;
  return (
    <ResponsiveContainer width="100%" height={180}>
      <AreaChart data={points} margin={{ top: 15, right: 0, bottom: 0, left: 0 }}>
        <defs>
          <linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity={0.24} />
            <stop offset="100%" stopColor={color} stopOpacity={0} />
          </linearGradient>
        </defs>
        <XAxis
          dataKey="timestamp"
          type="number"
          domain={['dataMin', 'dataMax']}
          scale="time"
          tickFormatter={(v) => new Date(v).toLocaleDateString('en-KE', { month: 'short', day: 'numeric', timeZone: 'Africa/Nairobi' })}
          tickLine={false}
          axisLine={false}
          minTickGap={40}
          tick={{ fontSize: 10, fill: 'hsl(var(--muted-foreground))' }}
        />
        <YAxis
          orientation="right"
          width={48}
          domain={yDomain}
          tickFormatter={(v) => formatCompactAxis(v, tight)}
          tickLine={false}
          axisLine={false}
          tick={{ fontSize: 10, fill: 'hsl(var(--muted-foreground))' }}
        />
        <Tooltip content={() => null} cursor={false} />
        <Area
          type="linear"
          dataKey="value"
          dot={points.length === 1 ? { r: 4, fill: color } : false}
          activeDot={false}
          stroke={color}
          strokeWidth={1.5}
          fill={`url(#${gradient})`}
          isAnimationActive={false}
        />
        {inspected && (
          <ReferenceDot
            x={inspected.timestamp}
            y={inspected.value}
            r={5}
            fill={color}
            stroke="hsl(var(--background))"
            strokeWidth={2}
            ifOverflow="visible"
            style={{ pointerEvents: 'none' }}
          />
        )}
      </AreaChart>
    </ResponsiveContainer>
  );
}
