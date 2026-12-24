import type { LocationSource } from '../../lib/tv/ar-strategy';

/** The pill of each location technique, on the website and in the phone app. Colours follow the chart (gamma lines are purple). */
export const LOCATION_TAGS: Record<LocationSource, { text: string; name: string; color: string }> = {
  fib: { text: 'Fib', name: 'Fib zone', color: '#ffb74d' },
  gamma: { text: 'Gamma', name: 'Gamma level', color: '#b388ff' },
  session: { text: 'Prev day', name: 'Previous-session level', color: '#7ea4ff' },
  ib: { text: 'IB', name: 'First-hour range (initial balance)', color: '#4db6ac' },
  value: { text: 'Value mig.', name: 'Value migration (edge of prior value)', color: '#f48fb1' },
  stack: { text: 'Stacked VA', name: 'Stacked value-area highs (multi-session ceiling)', color: '#ce93d8' },
  fvg: { text: 'FVG', name: 'Thin fair value gap (its low-volume node)', color: '#81c784' },
  weekly: { text: 'Weekly VA', name: 'Weekly value-area level (wVAH / wPOC / wVAL)', color: '#e0e0e0' },
  eqh: { text: 'Equal highs', name: 'Broken equal highs, retested from above', color: '#ffd54f' },
  composite: { text: '30d composite', name: '30-day composite value-area level (cVAH / cVAL)', color: '#90a4ae' },
  us: { text: 'US sessions', name: 'Asia, London, overnight or regular-session level', color: '#4dd0e1' },
  old: { text: 'Older high/low', name: 'Older high or low (weekly, daily, 4-hour)', color: '#bcaaa4' },
};
