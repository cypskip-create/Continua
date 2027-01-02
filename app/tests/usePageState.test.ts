import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');

test('usePageState memoizes its setter and bails out on identical values to prevent render loops', () => {
  const hook = read('../src/hooks/usePageState.ts');
  assert.ok(hook.includes('useCallback'), 'usePageState must memoize its updater with useCallback');
  assert.ok(hook.includes('Object.is('), 'usePageState must bail out with Object.is when the next value is unchanged');
  const track = read('../src/pages/TrackInvestments.tsx');
  assert.ok(track.includes('validInitialUrlTab'), 'TrackInvestments must initialize activeTab from URL query param');
});

test('RollingDigit runs on pure GPU-composited CSS without importing framer-motion', () => {
  const digit = read('../src/components/shared/RollingDigit.tsx');
  assert.ok(!digit.includes('framer-motion'), 'RollingDigit must not pull framer-motion into core routes');
  assert.ok(digit.includes('translate3d('), 'RollingDigit should animate via compositor-only translate3d');
});
