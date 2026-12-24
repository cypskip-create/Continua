import { useId } from 'react';
import type { CommunityReaction } from './CommunityReactionButton';

// One cached, transparent, original 3D atlas for core reactions, plus crisp
// flat-vector SVG badges for the expanded Moomoo-style investor reactions.
const order = [
  'rocket', 'agree', 'question', 'warning', 'thank_you', 'sad',
  'angry', 'bullish', 'bearish', 'fire', 'love', 'thumbs_up',
  'thumbs_down', 'strong_hold', 'insightful', 'watch', 'laugh', 'celebrate',
  'trophy', 'heartbreak', 'shocked', 'thinking', 'cant_look', 'hopeful', 'mind_blown', 'cool',
];
const aliases: Record<string, string> = {
  support: 'strong_hold',
  disagree: 'thumbs_down',
  cautious: 'warning',
  diamond_hands: 'strong_hold',
  shark: 'watch',
};
const xs = [0, 254, 477, 700, 925, 1150, 1374];
const ys = [0, 278, 492, 715, 932, 1145];

function CustomFinanceReactionSvg({ id, size }: { id: string; size: number }) {
  switch (id) {
    case 'buy_dip':
      return (
        <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden="true" focusable="false" data-reaction-art={id}>
          <rect x="2" y="2" width="28" height="28" rx="9" fill="#16A34A" fillOpacity="0.16" stroke="#16A34A" strokeWidth="1.6" />
          <path d="M7 11L13 19L17 15L24 22" stroke="#16A34A" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M19 22H24V17" stroke="#16A34A" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="13" cy="19" r="2.2" fill="#16A34A" />
        </svg>
      );
    case 'breakout':
      return (
        <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden="true" focusable="false" data-reaction-art={id}>
          <rect x="2" y="2" width="28" height="28" rx="9" fill="#00C875" fillOpacity="0.16" stroke="#00C875" strokeWidth="1.6" />
          <line x1="7" y1="16" x2="25" y2="16" stroke="#8B949E" strokeWidth="1.4" strokeDasharray="2.5 2.5" />
          <path d="M7 22L13 19L17 20L24 9" stroke="#00C875" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M19 9H24V14" stroke="#00C875" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case 'dividend':
      return (
        <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden="true" focusable="false" data-reaction-art={id}>
          <rect x="2" y="2" width="28" height="28" rx="9" fill="#D97706" fillOpacity="0.16" stroke="#D97706" strokeWidth="1.6" />
          <ellipse cx="16" cy="12" rx="7" ry="3.2" fill="#F59E0B" fillOpacity="0.25" stroke="#D97706" strokeWidth="1.8" />
          <path d="M9 12V16.5C9 18.2 12.1 19.6 16 19.6C19.9 19.6 23 18.2 23 16.5V12" stroke="#D97706" strokeWidth="1.8" />
          <path d="M9 16.5V21C9 22.7 12.1 24.1 16 24.1C19.9 24.1 23 22.7 23 21V16.5" stroke="#D97706" strokeWidth="1.8" />
        </svg>
      );
    case 'earnings':
      return (
        <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden="true" focusable="false" data-reaction-art={id}>
          <rect x="2" y="2" width="28" height="28" rx="9" fill="#7C3AED" fillOpacity="0.16" stroke="#8B5CF6" strokeWidth="1.6" />
          <rect x="8.5" y="17" width="3.5" height="7" rx="1" fill="#A490F4" />
          <rect x="14.25" y="13" width="3.5" height="11" rx="1" fill="#8B5CF6" />
          <rect x="20" y="9" width="3.5" height="15" rx="1" fill="#7C3AED" />
        </svg>
      );
    case 'price_target':
      return (
        <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden="true" focusable="false" data-reaction-art={id}>
          <rect x="2" y="2" width="28" height="28" rx="9" fill="#2563EB" fillOpacity="0.16" stroke="#3B82F6" strokeWidth="1.6" />
          <circle cx="16" cy="16" r="8" stroke="#3B82F6" strokeWidth="1.8" />
          <circle cx="16" cy="16" r="4.2" stroke="#3B82F6" strokeWidth="1.8" />
          <circle cx="16" cy="16" r="1.6" fill="#3B82F6" />
        </svg>
      );
    case 'cash_flow':
      return (
        <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden="true" focusable="false" data-reaction-art={id}>
          <rect x="2" y="2" width="28" height="28" rx="9" fill="#059669" fillOpacity="0.16" stroke="#10B981" strokeWidth="1.6" />
          <rect x="7" y="10.5" width="18" height="11" rx="2.5" stroke="#10B981" strokeWidth="1.8" />
          <circle cx="16" cy="16" r="2.6" stroke="#10B981" strokeWidth="1.8" />
          <circle cx="10.5" cy="16" r="1" fill="#10B981" />
          <circle cx="21.5" cy="16" r="1" fill="#10B981" />
        </svg>
      );
    case 'clap':
      return (
        <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden="true" focusable="false" data-reaction-art={id}>
          <rect x="2" y="2" width="28" height="28" rx="9" fill="#EAB308" fillOpacity="0.16" stroke="#EAB308" strokeWidth="1.6" />
          <path d="M11 21L16.5 11.5C17.2 10.3 18.8 10.5 19.2 11.8L20.5 16L22.8 14.5C23.8 13.9 25 14.8 24.6 16L22.2 22.2C21.5 23.9 19.8 25 17.9 25H14C11.8 25 10.1 22.8 11 21Z" stroke="#CA8A04" strokeWidth="1.8" strokeLinejoin="round" />
          <path d="M12 8.5L13 11M16.5 7V9.5M8.5 12L10.8 13" stroke="#EAB308" strokeWidth="1.7" strokeLinecap="round" />
        </svg>
      );
    case 'eyes':
      return (
        <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden="true" focusable="false" data-reaction-art={id}>
          <rect x="2" y="2" width="28" height="28" rx="9" fill="#6366F1" fillOpacity="0.16" stroke="#818CF8" strokeWidth="1.6" />
          <ellipse cx="12" cy="16" rx="3.4" ry="4.8" fill="#FFFFFF" stroke="#4F46E5" strokeWidth="1.5" />
          <ellipse cx="20" cy="16" rx="3.4" ry="4.8" fill="#FFFFFF" stroke="#4F46E5" strokeWidth="1.5" />
          <circle cx="13.2" cy="16.4" r="1.7" fill="#1E1B4B" />
          <circle cx="21.2" cy="16.4" r="1.7" fill="#1E1B4B" />
        </svg>
      );
    default:
      return null;
  }
}

const CUSTOM_REACTIONS = new Set([
  'buy_dip',
  'breakout',
  'dividend',
  'earnings',
  'price_target',
  'cash_flow',
  'clap',
  'eyes',
]);

export function ReactionIcon({ id, size = 24 }: { id: CommunityReaction; size?: number }) {
  const clipId = useId();
  if (CUSTOM_REACTIONS.has(id)) {
    return <CustomFinanceReactionSvg id={id} size={size} />;
  }
  const i = Math.max(0, order.indexOf(aliases[id] ?? id));
  const col = i % 6;
  const row = Math.floor(i / 6);
  const x = xs[col];
  const y = ys[row];
  const width = xs[col + 1] - x;
  const height = ys[row + 1] - y;
  return (
    <svg
      width={size}
      height={size}
      viewBox={`${x} ${y} ${width} ${height}`}
      preserveAspectRatio="xMidYMid meet"
      overflow="hidden"
      aria-hidden="true"
      focusable="false"
      data-reaction-art={id}
    >
      <defs>
        <clipPath id={clipId}>
          <rect x={x} y={y} width={width} height={height} />
        </clipPath>
      </defs>
      <image href="/reactions/continua-3d-atlas.png" width="1374" height="1145" clipPath={`url(#${clipId})`} />
    </svg>
  );
}
