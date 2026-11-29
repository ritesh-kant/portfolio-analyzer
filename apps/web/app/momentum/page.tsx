'use client';

import Link from 'next/link';
import { ReviewFilters } from '../../components/momentum-review-controls';
import { ReviewExport } from '../../components/momentum-review-export';
import { useEffect, useMemo, useState } from 'react';

import { MomentumTradeChart } from '../../components/momentum-trade-chart';
import { ConfidenceMeter } from '../../components/signals/ConfidenceMeter';
import { calculateTradeConfidence, type ConfidenceBand } from '../../lib/momentum-confidence';
import { fetchMomentumTrades, type MomentumTrade } from '../../lib/momentum-api';
import { SideBadge } from '../../components/momentum-side-badge';
import { orderVerbs, sideOf } from '../../lib/momentum-side';

const IST = 'Asia/Kolkata';
const money = (value: number | null | undefined) =>
  value == null ? '—' : `₹${value.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const at = (value: string | null | undefined) =>
  value
    ? new Date(value).toLocaleTimeString('en-IN', {
        timeZone: IST,
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      })
    : '—';
const dateKey = (value: string) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: IST }).format(new Date(value));
const dateLabel = (value: string) =>
  new Date(`${value}T12:00:00+05:30`).toLocaleDateString('en-IN', {
    weekday: 'short',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: IST,
  });
const strategyLabel = (value: string | undefined) =>
  ({
    attention_1m: 'Attention control',
    attention_1m_resistance_state: 'Resistance-state',
    attention_1m_false_break_reclaim: 'False-break reclaim',
    attention_1m_merged: 'Merged arm',
    warrior_strict: 'Warrior strict',
    warrior_strict_short: 'Warrior strict · short',
  })[value ?? ''] ?? 'Earlier paper run';

function pnlClass(value: number | null | undefined) {
  return value == null ? 'text-ink/55' : value >= 0 ? 'text-emerald-700' : 'text-rose-600';
}

function confidenceClass(band: ConfidenceBand) {
  return {
    strong: 'bg-emerald-100 text-emerald-800',
    moderate: 'bg-amber-100 text-amber-800',
    developing: 'bg-rose-100 text-rose-800',
    unavailable: 'bg-slate-100 text-slate-700',
  }[band];
}

function TradeRow({
  trade,
  active,
  onClick,
}: {
  trade: MomentumTrade;
  active: boolean;
  onClick: () => void;
}) {
  const net = trade.net_inr;
  return (
    <button
      onClick={onClick}
      aria-pressed={active}
      className={`w-full border-b border-black/5 px-3 py-3 text-left transition last:border-0 hover:bg-accent/5 ${active ? 'bg-accent/10' : ''}`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="shrink-0 font-display font-semibold">{trade.symbol}</span>
            <SideBadge trade={trade} />
            <span className="rounded-full bg-black/5 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-ink/60">
              {trade.setup.replaceAll('_', ' ')}
            </span>
            {trade.news_context && trade.news_context.length > 0 && (
              <span
                title={`${trade.news_context.length} news item(s) near entry`}
                className="shrink-0 rounded-full bg-sky-100 px-1.5 py-0.5 text-[10px] font-bold text-sky-700"
              >
                📰 {trade.news_context.length}
              </span>
            )}
          </div>
          <p className="mt-1 text-xs text-ink/55">
            {strategyLabel(trade.strategy)} · {orderVerbs(trade).open} {money(trade.entry_price)} at{' '}
            {at(trade.entry_time)}
            {trade.exit_price != null
              ? ` → ${orderVerbs(trade).close} ${money(trade.exit_price)} at ${at(trade.exit_time)}`
              : ' · Open'}
          </p>
        </div>
        <div className={`shrink-0 text-right text-sm font-bold ${pnlClass(net)}`}>
          {net == null ? 'Open' : `${net >= 0 ? '+' : ''}${money(net)}`}
          <p className="mt-1 whitespace-nowrap text-[11px] font-medium text-ink/45">
            {trade.exit_reason?.replaceAll('_', ' ') ?? 'in progress'}
          </p>
        </div>
      </div>
    </button>
  );
}

function TradeConfidenceCard({ trade }: { trade: MomentumTrade }) {
  const confidence = calculateTradeConfidence(trade);
  const label = {
    strong: 'Strong entry evidence',
    moderate: 'Moderate entry evidence',
    developing: 'Developing entry evidence',
    unavailable: 'Evidence unavailable',
  }[confidence.band];

  return (
    <section className="rounded-xl border border-black/10 bg-panel p-4 shadow-card">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="font-display text-lg">Entry confidence</h3>
          <p className="text-xs text-ink/60">
            A display-only score of recorded technical and execution evidence at entry. It is not a
            profit prediction.
          </p>
        </div>
        <span
          className={`rounded-full px-2.5 py-1 text-xs font-bold ${confidenceClass(confidence.band)}`}
        >
          {label}
        </span>
      </div>

      {confidence.score === null ? (
        <p className="mt-4 rounded-lg bg-black/[0.03] p-3 text-sm text-ink/65">
          No score can be calculated because this historical trade has no recorded scoring evidence.
        </p>
      ) : (
        <div className="mt-4 max-w-md">
          <ConfidenceMeter confidence={confidence.score} />
        </div>
      )}

      <p className="mt-3 text-xs text-ink/60">
        Evidence coverage: <strong className="text-ink">{confidence.evidenceCoverage}%</strong>.
        Missing historical fields are labeled below and do not receive invented values.
      </p>

      <ul className="mt-4 divide-y divide-black/5 rounded-lg border border-black/5">
        {confidence.factors.map((item) => (
          <li
            key={item.id}
            className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 px-3 py-2.5 text-sm"
          >
            <div className="min-w-0 flex-1">
              <p className="font-medium">{item.label}</p>
              <p className="text-xs text-ink/60">{item.detail}</p>
            </div>
            <span
              className={`shrink-0 text-xs font-bold ${
                item.status === 'earned'
                  ? 'text-emerald-700'
                  : item.status === 'not_met'
                    ? 'text-rose-600'
                    : 'text-ink/45'
              }`}
            >
              {item.status === 'not_recorded' ? 'Not recorded' : `${item.earned}/${item.maximum}`}
            </span>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-xs text-ink/45">Rubric: {confidence.rubricVersion}</p>
    </section>
  );
}

function EntryReason({ trade }: { trade: MomentumTrade }) {
  // A short passed the mirror image of every check below: EMA 9 under EMA 20,
  // a red candle closing near its low, a break DOWN through the trigger.
  const short = sideOf(trade) === 'short';
  const attention = trade.setup === 'attention_1m_confirmation';
  const reclaim = trade.setup === 'attention_false_break_reclaim';
  const volumeRatio = trade.setup_meta?.volume_ratio;
  const promotion = trade.entry_evidence?.promotion;
  const trend = trade.entry_evidence?.trend;
  const confirmation = trade.entry_evidence?.confirmation;
  const trendRule = short
    ? 'EMA 9 below EMA 20 and the completed 5m close below VWAP'
    : 'EMA 9 above EMA 20 and the completed 5m close above VWAP';
  const trendDetail = trend
    ? `5m candle at ${at(trend.bar_start)}: EMA 9 ${money(trend.ema9)}, EMA 20 ${money(trend.ema20)}, close ${money(trend.close)}, VWAP ${money(trend.vwap)}. Required: ${trendRule}.`
    : `This strategy requires ${trendRule}. The measured indicator snapshot was not stored for this trade.`;
  // close_position is always measured up from the candle's low. A long needs it
  // high; a short needs it low (a close near the low).
  const confirmationDetail = confirmation
    ? short
      ? `1m candle at ${at(confirmation.bar_start)}: open ${money(confirmation.open)}, close ${money(confirmation.close)}; close ${(confirmation.close_position * 100).toFixed(1)}% up from the low (maximum ${((1 - confirmation.minimum_close_position) * 100).toFixed(0)}%); volume ${confirmation.volume_ratio.toFixed(2)}× (minimum ${confirmation.minimum_volume_ratio}×).`
      : `1m candle at ${at(confirmation.bar_start)}: open ${money(confirmation.open)}, close ${money(confirmation.close)}; close position ${(confirmation.close_position * 100).toFixed(1)}% (minimum ${(confirmation.minimum_close_position * 100).toFixed(0)}%); volume ${confirmation.volume_ratio.toFixed(2)}× (minimum ${confirmation.minimum_volume_ratio}×).`
    : `This strategy requires a ${short ? 'red candle closing in its lower 40%' : 'green candle closing in its upper 40%'} with at least 2.5× recent 1m volume. ${typeof volumeRatio === 'number' ? `Stored volume ratio: ${volumeRatio.toFixed(2)}×.` : 'Volume ratio unavailable.'} The full confirmation snapshot was not stored.`;
  const triggerLabel = short ? 'Breakdown trigger' : 'Breakout trigger';
  const gates = reclaim
    ? [
        {
          label: 'Failed first breakout',
          detail: `The original attention entry exited through its broken level ${money(typeof trade.setup_meta?.reclaim_level === 'number' ? trade.setup_meta.reclaim_level : (trade.level ?? trade.trigger_px))}. This arm permits only one retry.`,
        },
        {
          label: 'Trend still intact',
          detail: trendDetail,
        },
        {
          label: '1-minute reclaim',
          detail: confirmationDetail,
        },
        {
          label: short ? 'New sell-stop' : 'New buy-stop',
          detail: `A later quote traded through the reclaim candle ${short ? 'low' : 'high'} at ${money(trade.trigger_px ?? trade.entry_price)}; the stop was rebuilt from the reclaim structure.`,
        },
      ]
    : attention
      ? [
          {
            label: 'Attention watchlist',
            detail: promotion?.observed_at
              ? `Promoted at ${at(promotion.observed_at)}: day change ${promotion.day_chg_pct.toFixed(2)}% (${short ? `at least −${promotion.minimum_day_chg_pct}%` : `minimum ${promotion.minimum_day_chg_pct}%`}) and RVOL ${promotion.rvol.toFixed(2)}× (minimum ${promotion.minimum_rvol}×). Reason: ${promotion.reason.replaceAll('_', ' ')}.`
              : `Promotion-time evidence was not stored in this trade. Signal-time day change ${trade.day_chg_pct?.toFixed(2) ?? '—'}% and RVOL ${trade.rvol?.toFixed(2) ?? '—'}× cannot verify the earlier promotion.`,
          },
          {
            label: '5-minute trend context',
            detail: trendDetail,
          },
          {
            label: '1-minute confirmation',
            detail: confirmationDetail,
          },
          {
            label: triggerLabel,
            detail: `Recorded trigger ${money(trade.trigger_px ?? trade.entry_price)}; paper ${short ? 'short sale' : 'fill'} ${money(trade.entry_price)} at ${at(trade.entry_time)}.${trade.level != null ? ` ${short ? 'Broken support level' : 'Defended breakout level'}: ${money(trade.level)}.` : ''}`,
          },
        ]
      : [
          {
            label: 'Named setup',
            detail: `${trade.setup.replaceAll('_', ' ')} fired on the completed strategy timeframe.`,
          },
          {
            label: 'Recorded mover context',
            detail: `Day change was ${trade.day_chg_pct?.toFixed(2) ?? '—'}% and RVOL was ${trade.rvol?.toFixed(2) ?? '—'}× at signal time.`,
          },
          {
            label: triggerLabel,
            detail: `The recorded trigger was ${money(trade.trigger_px ?? trade.entry_price)} and the paper ${short ? 'short sale' : 'fill'} was ${money(trade.entry_price)}.`,
          },
        ];
  const strictPatterns = trade.pattern_matches
    ?.map((match) => `${match.name.replaceAll('_', ' ')} · ${match.timeframe}`)
    .join(', ');
  return (
    <section className="rounded-xl border border-accent/15 bg-accent/[0.045] p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h3 className="font-display text-lg">
            {short ? 'Why the scanner sold short' : 'Why the scanner entered'}
          </h3>
          <p className="text-xs text-ink/60">
            Recorded measurements and strategy requirements. Missing historical evidence is
            identified explicitly.
          </p>
        </div>
        <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-700">
          {promotion?.observed_at && trend && confirmation
            ? 'Decision evidence recorded'
            : 'Partial historical evidence'}
        </span>
      </div>
      <ol className="mt-3 space-y-2">
        {gates.map((gate, index) => (
          <li key={gate.label} className="flex gap-2 text-sm">
            <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-accent text-xs font-bold text-white">
              {index + 1}
            </span>
            <span>
              <strong>{gate.label}:</strong> <span className="text-ink/70">{gate.detail}</span>
            </span>
          </li>
        ))}
      </ol>
      <div className="mt-3 border-t border-accent/15 pt-3 text-sm">
        <strong>Risk plan:</strong> {short ? 'short sale' : 'entry'} {money(trade.entry_price)},
        invalidation stop {money(trade.stop)}
        {short ? ' (above — a buy-stop to cover)' : ''},{' '}
        {trade.target ? `target ${money(trade.target)}${short ? ' (below)' : ''}, ` : ''}
        {trade.qty} shares{short ? ' sold short' : ''}.{' '}
        {strictPatterns
          ? `Recorded formations: ${strictPatterns}. Formation alone does not confirm a trade.`
          : trade.candle_tags?.length
            ? `Legacy candle context: ${trade.candle_tags.join(', ')}.`
            : ''}
      </div>
      {(trade.pattern_matches ?? []).map((match) => (
        <details
          key={`${match.name}-${match.timeframe}-${match.start}`}
          className="mt-3 border-t border-accent/15 pt-2 text-sm"
        >
          <summary className="cursor-pointer font-medium">
            {match.name.replaceAll('_', ' ')} · {match.timeframe} · {at(match.start)}–
            {at(match.end)}
          </summary>
          <p className="my-2 text-ink/70">
            {match.direction ?? 'Direction not stored'} · {match.kind ?? 'Historical formation'}.{' '}
            Preceding trend: {match.prior_trend ?? 'not stored'}.
            {match.formed_at ? ` Fully formed at ${at(match.formed_at)}.` : ''}
            {match.rules_version
              ? ` Rules: ${match.rules_version}.`
              : ' Legacy detector; rule version not stored.'}
          </p>
          {match.evidence?.candles && (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs tabular-nums">
                <thead>
                  <tr>
                    {['Candle start', 'Open', 'High', 'Low', 'Close', 'Volume'].map((label) => (
                      <th key={label} className="p-1">
                        {label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {match.evidence.candles.map((bar) => (
                    <tr key={bar.time}>
                      <td className="p-1">{at(bar.time)}</td>
                      {[bar.open, bar.high, bar.low, bar.close].map((value, i) => (
                        <td key={i} className="p-1">
                          {money(value)}
                        </td>
                      ))}
                      <td className="p-1">{bar.volume.toLocaleString('en-IN')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {match.evidence?.trend_closes && (
            <p className="mt-2 text-xs text-ink/60">
              Pre-pattern closes: {match.evidence.trend_closes.map(money).join(' → ')}
            </p>
          )}
        </details>
      ))}
    </section>
  );
}

const newsAt = (value: string) =>
  new Date(value).toLocaleString('en-IN', {
    timeZone: IST,
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });

/**
 * Headlines mentioning the symbol in the 24h before entry — descriptive
 * context only, gathered independently of and never used by the strategy's
 * entry/exit logic. Absent on trades opened before this was wired up.
 */
function NewsContext({ trade }: { trade: MomentumTrade }) {
  if (!trade.news_context || trade.news_context.length === 0) return null;
  return (
    <section className="rounded-xl border border-black/10 bg-panel p-4 shadow-card">
      <h3 className="font-display text-lg">News around entry</h3>
      <p className="text-xs text-ink/55">
        NSE filings by {trade.symbol} in the 24h before entry — for context only, not a signal
        input.
      </p>
      <ul className="mt-3 space-y-2">
        {trade.news_context.map((item, i) => (
          <li
            key={`${item.published_at}-${i}`}
            className="rounded-lg bg-black/[0.03] p-2.5 text-sm"
          >
            {item.url ? (
              <a
                href={item.url}
                target="_blank"
                rel="noreferrer"
                className="font-medium text-accent hover:underline"
              >
                {item.headline}
              </a>
            ) : (
              <p className="font-medium">{item.headline}</p>
            )}
            {item.text && <p className="mt-1 text-xs text-ink/75">{item.text}</p>}
            <p className="mt-0.5 text-xs text-ink/55">
              {newsAt(item.published_at)} · {item.publisher ?? item.source}
              {item.tier ? ` · ${item.tier}` : ''}
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}

function TradeDetail({ trade, onBack }: { trade: MomentumTrade; onBack: () => void }) {
  return (
    <section
      className="space-y-4 review-detail"
      id="momentum-detail"
      tabIndex={-1}
      aria-label={`${trade.symbol} trade review`}
    >
      <ReviewExport />
      {/* Back button — only visible on mobile (hidden on lg where the list is always shown) */}
      <button
        type="button"
        onClick={onBack}
        className="flex items-center gap-1.5 text-sm font-medium text-accent lg:hidden"
        aria-label="Back to trade list"
      >
        <svg
          xmlns="http://www.w3.org/2000/svg"
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <polyline points="15 18 9 12 15 6" />
        </svg>
        All trades
      </button>

      {/* Header card */}
      <div className="rounded-xl border border-black/10 bg-panel p-4 shadow-card">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="flex flex-wrap items-center gap-2 font-display text-2xl">
              {trade.symbol} <SideBadge trade={trade} />
              <span className="text-base font-medium text-ink/55">
                · {trade.setup.replaceAll('_', ' ')}
              </span>
            </h2>
            <p className="mt-1 text-sm text-ink/60">
              {strategyLabel(trade.strategy)} · {sideOf(trade) === 'short' ? 'Short sale' : 'Entry'}{' '}
              {money(trade.entry_price)} at {at(trade.entry_time)} · Stop {money(trade.stop)}
              {trade.target ? ` · Target ${money(trade.target)}` : ''}
            </p>
          </div>
          <p className={`shrink-0 font-display text-xl ${pnlClass(trade.net_inr)}`}>
            {trade.net_inr == null
              ? 'Open'
              : `${trade.net_inr >= 0 ? '+' : ''}${money(trade.net_inr)}`}
          </p>
        </div>
        <div className="mt-3 flex flex-wrap gap-2 text-xs">
          <span className="rounded-full bg-accent/10 px-2.5 py-1 text-accent">
            Day change {trade.day_chg_pct?.toFixed(2) ?? '—'}%
          </span>
          <span className="rounded-full bg-black/5 px-2.5 py-1">
            RVOL {trade.rvol?.toFixed(2) ?? '—'}×
          </span>
          <span className="rounded-full bg-black/5 px-2.5 py-1">
            Catalyst {trade.catalyst == null ? 'unknown' : trade.catalyst ? 'yes' : 'no'}
          </span>
          <span className="rounded-full bg-black/5 px-2.5 py-1">
            News{' '}
            {trade.news_context && trade.news_context.length > 0
              ? trade.news_context.length
              : 'none'}
          </span>
          {trade.candle_tags?.map((tag) => (
            <span key={tag} className="rounded-full bg-black/5 px-2.5 py-1 text-ink/65">
              legacy: {tag}
            </span>
          ))}
          {trade.pattern_matches?.map((match) => (
            <span
              key={`${match.name}-${match.start}`}
              className="rounded-full bg-amber-100 px-2.5 py-1 text-amber-800"
            >
              {match.name.replaceAll('_', ' ')} · {match.timeframe}
            </span>
          ))}
        </div>
      </div>

      {/* Charts */}
      <div className="space-y-3">
        <div>
          <h3 className="font-display text-lg">{trade.symbol} · 1-minute execution chart</h3>
          <p className="text-xs text-ink/55">
            Precise candles and fills at the execution timeframe.
          </p>
        </div>
        <MomentumTradeChart trade={trade} interval="1m" />
        <div>
          <h3 className="font-display text-lg">{trade.symbol} · 5-minute decision chart</h3>
          <p className="text-xs text-ink/55">
            The scanner&apos;s EMA, VWAP, and MACD decision timeframe.
          </p>
        </div>
        <MomentumTradeChart trade={trade} interval="5m" />
      </div>

      <details className="review-disclosure">
        <summary>Entry evidence and confidence</summary>
        <TradeConfidenceCard trade={trade} />
        <EntryReason trade={trade} />
      </details>
      <details className="review-disclosure">
        <summary>Company news near entry</summary>
        <NewsContext trade={trade} />
      </details>

      {/* Metrics row */}
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="metric-chip">
          <p className="text-xs text-ink/55">
            {sideOf(trade) === 'short' ? 'Cover (buy back)' : 'Exit'}
          </p>
          <p className="mt-1 font-semibold">
            {trade.exit_price == null
              ? 'Still open'
              : `${money(trade.exit_price)} · ${trade.exit_reason?.replaceAll('_', ' ')}`}
          </p>
        </div>
        <div className="metric-chip">
          <p className="text-xs text-ink/55">Position</p>
          <p className="mt-1 font-semibold">
            {trade.qty} shares{sideOf(trade) === 'short' ? ' short' : ''} ·{' '}
            {money(trade.notional_inr)}
          </p>
        </div>
        <div className="metric-chip">
          <p className="text-xs text-ink/55">Costs</p>
          <p className="mt-1 font-semibold">{money(trade.costs_inr)}</p>
        </div>
      </div>

      <p className="review-keyboard-help text-xs leading-relaxed text-ink/55">
        Focus either chart, then use <kbd className="rounded bg-black/5 px-1">+</kbd> /{' '}
        <kbd className="rounded bg-black/5 px-1">−</kbd> to zoom,{' '}
        <kbd className="rounded bg-black/5 px-1">0</kbd> to reset, and{' '}
        <kbd className="rounded bg-black/5 px-1">←</kbd> /{' '}
        <kbd className="rounded bg-black/5 px-1">→</kbd> to pan.
      </p>
    </section>
  );
}

export default function MomentumPage() {
  const [trades, setTrades] = useState<MomentumTrade[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [openDates, setOpenDates] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // On mobile, track whether the user is viewing the list or the detail panel
  const [mobileView, setMobileView] = useState<'list' | 'detail'>('list');
  const [query, setQuery] = useState('');
  const [sessionDate, setSessionDate] = useState('');

  useEffect(() => {
    fetchMomentumTrades()
      .then(({ trades: next }) => {
        setTrades(next);
        setSelected(next[0]?._id ?? null);
        setOpenDates(next[0] ? new Set([dateKey(next[0].entry_time)]) : new Set());
      })
      .catch((err: unknown) =>
        setError(err instanceof Error ? err.message : 'Could not load momentum trades'),
      )
      .finally(() => setLoading(false));
  }, []);

  const groups = useMemo(() => {
    const next = new Map<string, MomentumTrade[]>();
    for (const trade of trades) {
      const key = dateKey(trade.entry_time);
      next.set(key, [...(next.get(key) ?? []), trade]);
    }
    return [...next.entries()].sort(([a], [b]) => b.localeCompare(a));
  }, [trades]);

  const filteredGroups = groups
    .map(
      ([date, items]) =>
        [
          date,
          items.filter((t) => t.symbol.toLowerCase().includes(query.trim().toLowerCase())),
        ] as const,
    )
    .filter(([date, items]) => items.length && (!sessionDate || sessionDate === date));
  const trade = trades.find((item) => item._id === selected) ?? null;

  const totalGross = trades.reduce((sum, item) => sum + (item.gross_inr ?? 0), 0);
  const totalNet = trades.reduce((sum, item) => sum + (item.net_inr ?? 0), 0);

  const dayTotals = useMemo(
    () =>
      groups.map(([date, items]) => ({
        date,
        count: items.length,
        gross: items.reduce((sum, item) => sum + (item.gross_inr ?? 0), 0),
        net: items.reduce((sum, item) => sum + (item.net_inr ?? 0), 0),
      })),
    [groups],
  );

  function handleSelectTrade(id: string) {
    setSelected(id);
    setMobileView('detail');
    requestAnimationFrame(() => document.getElementById('momentum-detail')?.focus());
  }

  return (
    <div className="space-y-5 momentum-review">
      {/* Page header */}
      <section className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-accent">
            Paper-trade review
          </p>
          <h1 className="font-display text-3xl tracking-tight">Momentum trades</h1>
          <p className="mt-1 text-sm text-ink/65">
            Select any trade to review the exact one-minute candles, overlays, and execution points.
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <Link
              href="/momentum/analytics"
              className="inline-block rounded-full border border-black/10 px-3 py-1.5 text-xs font-semibold hover:bg-black/5"
            >
              Analytics dashboard →
            </Link>
            <Link
              href="/momentum/watchlist"
              className="inline-block rounded-full border border-black/10 px-3 py-1.5 text-xs font-semibold hover:bg-black/5"
            >
              Watchlist →
            </Link>
            <Link
              href="/ar-auto"
              className="inline-block rounded-full border border-black/10 px-3 py-1.5 text-xs font-semibold hover:bg-black/5"
            >
              AR auto trades →
            </Link>
            <Link
              href="/momentum/us"
              className="inline-block rounded-full border border-black/10 px-3 py-1.5 text-xs font-semibold hover:bg-black/5"
            >
              US momentum →
            </Link>
          </div>
        </div>
        <div className="flex gap-3">
          <div className="metric-chip text-right">
            <p className="text-xs text-ink/55">All trades · Gross P&amp;L</p>
            <p className={`font-display text-xl ${pnlClass(totalGross)}`}>
              {totalGross >= 0 ? '+' : ''}
              {money(totalGross)}
            </p>
          </div>
          <div className="metric-chip text-right">
            <p className="text-xs text-ink/55">All trades · Net P&amp;L</p>
            <p className={`font-display text-xl ${pnlClass(totalNet)}`}>
              {totalNet >= 0 ? '+' : ''}
              {money(totalNet)}
            </p>
          </div>
        </div>
      </section>

      {/* Day-wise P&L, all arms combined */}
      {!loading && !error && dayTotals.length > 0 && (
        <details className="review-history overflow-hidden rounded-xl border border-black/10 bg-panel shadow-card">
          <summary>Daily P&amp;L breakdown · {dayTotals.length} sessions</summary>
          <div className="border-b border-black/10 px-4 py-3">
            <h2 className="font-display text-lg">Day-wise P&amp;L</h2>
            <p className="text-xs text-ink/55">
              Gross and net across every paper trade, all arms combined.
            </p>
          </div>
          <div className="max-h-80 overflow-y-auto overflow-x-auto">
            <table className="w-full text-left text-sm tabular-nums">
              <thead className="sticky top-0 z-10 bg-panel">
                <tr className="text-xs font-bold uppercase tracking-wide text-ink/50">
                  <th className="px-4 py-2">Date</th>
                  <th className="px-4 py-2">Trades</th>
                  <th className="px-4 py-2">Gross</th>
                  <th className="px-4 py-2">Net</th>
                </tr>
              </thead>
              <tbody>
                {dayTotals.map(({ date, count, gross, net }) => (
                  <tr key={date} className="border-t border-black/5">
                    <td className="px-4 py-2 font-medium">{dateLabel(date)}</td>
                    <td className="px-4 py-2 text-ink/60">{count}</td>
                    <td className={`px-4 py-2 font-semibold ${pnlClass(gross)}`}>
                      {gross >= 0 ? '+' : ''}
                      {money(gross)}
                    </td>
                    <td className={`px-4 py-2 font-semibold ${pnlClass(net)}`}>
                      {net >= 0 ? '+' : ''}
                      {money(net)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
      <ReviewFilters
        query={query}
        onQuery={setQuery}
        date={sessionDate}
        dates={groups.map(([date]) => ({ value: date, label: dateLabel(date) }))}
        onDate={(value) => {
          setSessionDate(value);
          if (value) setOpenDates((current) => new Set([...current, value]));
        }}
      />
      <p role="status" className="text-sm text-ink/70">
        {filteredGroups.reduce((sum, [, items]) => sum + items.length, 0)} matching trades · choose
        a trade to review its charts.
      </p>

      {/* States */}
      {loading && (
        <div className="metric-chip py-12 text-center text-sm text-ink/55">
          Loading momentum trade history…
        </div>
      )}
      {error && <div className="metric-chip border-rose-200 py-6 text-rose-700">{error}</div>}
      {!loading && !error && trades.length === 0 && (
        <div className="metric-chip py-12 text-center text-sm text-ink/55">
          No momentum paper trades have been recorded yet.
        </div>
      )}

      {/* Main content: list + detail */}
      {!loading && !error && trades.length > 0 && (
        <div className="grid gap-5 lg:grid-cols-[320px_minmax(0,1fr)]">
          {/* Trade list sidebar
              - Mobile: full width, hidden when a trade is selected (mobileView === 'detail')
              - lg+: always visible as a fixed-width sidebar */}
          <aside
            aria-label="Trade list"
            className={`review-list overflow-hidden rounded-xl border border-black/10 bg-panel shadow-card ${mobileView === 'detail' ? 'hidden lg:block' : 'block'}`}
          >
            {filteredGroups.map(([date, items]) => {
              const isOpen = !!query || !!sessionDate || openDates.has(date);
              return (
                <section key={date} className="border-b border-black/5 last:border-0">
                  <button
                    type="button"
                    onClick={() =>
                      setOpenDates((current) => {
                        const next = new Set(current);
                        if (next.has(date)) next.delete(date);
                        else next.add(date);
                        return next;
                      })
                    }
                    className="flex w-full items-center justify-between bg-black/[0.025] px-3 py-2 text-left text-xs font-bold text-ink/60 hover:bg-black/[0.05]"
                    aria-expanded={isOpen}
                  >
                    <span>
                      {dateLabel(date)}{' '}
                      <span className="ml-1 font-medium">
                        ({items.length} trade{items.length === 1 ? '' : 's'})
                      </span>
                    </span>
                    <span className="text-base leading-none" aria-hidden="true">
                      {isOpen ? '−' : '+'}
                    </span>
                  </button>
                  {isOpen &&
                    items.map((item) => (
                      <TradeRow
                        key={item._id}
                        trade={item}
                        active={item._id === selected}
                        onClick={() => handleSelectTrade(item._id)}
                      />
                    ))}
                </section>
              );
            })}
          </aside>

          {/* Trade detail panel
              - Mobile: full width, hidden when on list view
              - lg+: always visible next to the sidebar */}
          <div className={mobileView === 'list' ? 'hidden lg:block' : 'block'}>
            {trade && <TradeDetail trade={trade} onBack={() => setMobileView('list')} />}
          </div>
        </div>
      )}
    </div>
  );
}
