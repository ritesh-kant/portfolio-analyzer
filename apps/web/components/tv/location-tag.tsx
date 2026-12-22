import type { LocationSource } from '../../lib/tv/ar-strategy';

/** One small pill per trade: which technique found its location. Colours follow the chart (gamma lines are purple). */
const TAGS: Record<LocationSource, { text: string; name: string; color: string }> = {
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
};

export function LocationTag({ source, location, count }: { source?: LocationSource; location?: string; count?: number }) {
  if (!source) return null;
  const tag = TAGS[source];
  return (
    <span
      title={`${tag.name}${location ? `: ${location}` : ''}`}
      className="inline-block whitespace-nowrap rounded-full border px-1.5 text-[10px] leading-4 align-middle"
      style={{ color: tag.color, borderColor: `${tag.color}55`, backgroundColor: `${tag.color}1a` }}
    >
      {tag.text}{count != null ? ` ${count}` : ''}
    </span>
  );
}

/**
 * A second pill for a trade taken against the 4h trend ("Against the 4h trend" in the variant settings): an arrow
 * against the trend's direction, so the list shows at a glance which trades faded the trend. Nothing for the rest.
 */
export function CounterTag({ against }: { against?: string }) {
  if (!against) return null;
  const color = '#ff9800';
  return (
    <span
      title={`Against the 4h trend: ${against}`}
      className="ml-1 inline-block whitespace-nowrap rounded-full border px-1.5 text-[10px] leading-4 align-middle"
      style={{ color, borderColor: `${color}55`, backgroundColor: `${color}1a` }}
    >
      ⇄ Counter
    </span>
  );
}

/**
 * A pill for the value-migration bias (`valueBias`): "with value" or "against value", from the day's read. Nothing when
 * the setting is off or value was sideways.
 */
export function ValueBiasTag({ bias }: { bias?: 'with' | 'against' }) {
  if (!bias) return null;
  const color = bias === 'with' ? '#66bb6a' : '#ef5350';
  return (
    <span
      title={bias === 'with' ? 'With the value-migration read of the day' : 'Against the value-migration read of the day'}
      className="ml-1 inline-block whitespace-nowrap rounded-full border px-1.5 text-[10px] leading-4 align-middle"
      style={{ color, borderColor: `${color}55`, backgroundColor: `${color}1a` }}
    >
      {bias === 'with' ? '↗ With value' : '↘ Against value'}
    </span>
  );
}

const MTF_TAG = {
  with: { text: '↗ With timeframes', color: '#66bb6a', title: 'The lower (5m–30m) and higher (1h–week) timeframes both pointed this way at entry' },
  against: { text: '↘ Against timeframes', color: '#ef5350', title: 'The lower (5m–30m) and higher (1h–week) timeframes both pointed the other way at entry' },
  mixed: { text: '↔ Timeframes disagree', color: '#f0b429', title: 'The lower (5m–30m) and higher (1h–week) timeframes pointed different ways at entry' },
} as const;

/** A pill for the multi-timeframe bias (`mtfBias`). Nothing when the setting is off or a group had no read. */
export function MtfBiasTag({ bias }: { bias?: keyof typeof MTF_TAG }) {
  if (!bias) return null;
  const { text, color, title } = MTF_TAG[bias];
  return (
    <span
      title={title}
      className="ml-1 inline-block whitespace-nowrap rounded-full border px-1.5 text-[10px] leading-4 align-middle"
      style={{ color, borderColor: `${color}55`, backgroundColor: `${color}1a` }}
    >
      {text}
    </span>
  );
}

const OVERLAPS = {
  overlap: { text: 'Overlap', color: '#f0b429', title: 'Another of these trades was open at the same time' },
  duplicate: { text: 'Duplicate', color: '#f0b429', title: 'The same trade (same side, same candle) was also found by another location: it is counted once for each' },
  dropped: { text: 'Dropped', color: '#9598a1', title: 'Confirmed setups not taken because another location\u2019s trade was already open, or was the very same trade. Click Overlapped in the table below to list them.' },
} as const;

/** A pill for trades that overlap (amber) or setups dropped for overlapping (grey), with a count in the summary, none in the list. */
export function OverlapTag({ kind, count, title }: { kind: keyof typeof OVERLAPS; count?: number; title?: string }) {
  const tag = OVERLAPS[kind];
  return (
    <span
      title={title ?? tag.title}
      className="inline-block whitespace-nowrap rounded-full border px-1.5 text-[10px] leading-4 align-middle"
      style={{ color: tag.color, borderColor: `${tag.color}55`, backgroundColor: `${tag.color}1a` }}
    >
      {count != null ? `${count} ` : ''}{count != null ? tag.text.toLowerCase() : tag.text}
    </span>
  );
}

/** How many of these trades each technique found, as a row of pills (only the techniques that found any). */
export function sourceCounts(trades: { source?: LocationSource }[]): Partial<Record<LocationSource, number>> {
  const counts: Partial<Record<LocationSource, number>> = {};
  for (const t of trades) if (t.source) counts[t.source] = (counts[t.source] ?? 0) + 1;
  return counts;
}

export function LocationCounts({ counts }: { counts: Partial<Record<LocationSource, number>> }) {
  const present = (['fib', 'gamma', 'session', 'ib', 'value', 'stack', 'weekly', 'eqh', 'composite'] as const).filter((k) => counts[k]);
  if (!present.length) return null;
  return (
    <div className="mt-0.5 flex flex-wrap gap-1">
      {present.map((k) => (
        <LocationTag key={k} source={k} count={counts[k]} />
      ))}
    </div>
  );
}
