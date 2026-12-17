import type { LocationSource } from '../../lib/tv/ar-strategy';

/** One small pill per trade: which technique found its location. Colours follow the chart (gamma lines are purple). */
const TAGS: Record<LocationSource, { text: string; name: string; color: string }> = {
  fib: { text: 'Fib', name: 'Fib zone', color: '#ffb74d' },
  gamma: { text: 'Gamma', name: 'Gamma level', color: '#b388ff' },
  session: { text: 'Prev day', name: 'Previous-session level', color: '#7ea4ff' },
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

/** How many of these trades each technique found, as a row of pills (only the techniques that found any). */
export function sourceCounts(trades: { source?: LocationSource }[]): Partial<Record<LocationSource, number>> {
  const counts: Partial<Record<LocationSource, number>> = {};
  for (const t of trades) if (t.source) counts[t.source] = (counts[t.source] ?? 0) + 1;
  return counts;
}

export function LocationCounts({ counts }: { counts: Partial<Record<LocationSource, number>> }) {
  const present = (['fib', 'gamma', 'session'] as const).filter((k) => counts[k]);
  if (!present.length) return null;
  return (
    <div className="mt-0.5 flex flex-wrap gap-1">
      {present.map((k) => (
        <LocationTag key={k} source={k} count={counts[k]} />
      ))}
    </div>
  );
}
