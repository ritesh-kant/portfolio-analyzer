'use client';

import { useId, useState } from 'react';
import { CEILING, DEFAULT_LIMITS, LIMIT_KEYS, type LimitKey, type LiveLimits, hhmm, limitErrors, loosened, minuteOf, sameLimits, showLimit } from '../ar-trader/broker/limits';

const NAMES: Record<keyof LiveLimits, string> = {
  markets: 'Futures allowed',
  lots: 'Lots per trade',
  maxOpen: 'Open positions at once',
  maxTradesDay: 'Trades a day',
  maxRiskTrade: 'Risk per trade (₹)',
  maxLossDay: 'Daily loss limit (₹)',
  maxLossesRow: 'Losses in a row',
  maxSlipR: 'Entry slippage (% of risk)',
  staleQuote: 'Oldest price allowed (seconds)',
  lastEntry: 'No new trade from',
  hardFlat: 'Close everything at',
};
const HELP: Record<LimitKey, string> = {
  lots: 'Size of every real order.',
  maxOpen: 'Across all futures.',
  maxTradesDay: 'No new trade after this many.',
  maxRiskTrade: 'Loss at the stop, with charges. A riskier trade is skipped.',
  maxLossDay: 'After charges, open loss included. Closes everything and stops the day.',
  maxLossesRow: 'This many in a row stop the day.',
  maxSlipR: 'How much worse than the paper price an entry may be.',
  staleQuote: 'No entry on a price older than this.',
  lastEntry: 'India time. Open trades stay managed.',
  hardFlat: 'India time. Zerodha closes positions itself, for a fee, from about 15:25.',
};
const GROUPS: [string, LimitKey[]][] = [
  ['Size', ['lots', 'maxOpen', 'maxTradesDay']],
  ['Losses', ['maxRiskTrade', 'maxLossDay', 'maxLossesRow']],
  ['Entry price', ['maxSlipR', 'staleQuote']],
  ['Times', ['lastEntry', 'hardFlat']],
];
const isTime = (k: LimitKey) => k === 'lastEntry' || k === 'hardFlat';

type Draft = Record<LimitKey, string>;
const asText = (l: LiveLimits): Draft =>
  Object.fromEntries(LIMIT_KEYS.map((k) => [k, isTime(k) ? hhmm(l[k]) : String(k === 'maxSlipR' ? +(l[k] * 100).toFixed(4) : l[k])])) as Draft;
const asValue = (k: LimitKey, s: string): number =>
  isTime(k) ? minuteOf(s) : s.trim() === '' ? NaN : k === 'maxSlipR' ? +(Number(s) / 100).toFixed(6) : Number(s);

/** One line: what the guardrails are now. */
export const limitsLine = (l: LiveLimits): string =>
  `${l.markets.length ? l.markets.join(', ') : 'No futures allowed yet'} · ${l.lots} lot${l.lots === 1 ? '' : 's'} · ${l.maxOpen} open · ${l.maxTradesDay} trades a day · risk ${showLimit('maxRiskTrade', l.maxRiskTrade)} a trade, ${showLimit('maxLossDay', l.maxLossDay)} a day · no new trade from ${hhmm(l.lastEntry)} · all closed at ${hhmm(l.hardFlat)}`;

/** The guardrail editor. Starts from the limits it was opened with; the panel's polling does not touch what is typed. */
export function ArLiveLimits({ limits, markets, armed, closesNow, onSave, onClose }: {
  limits: LiveLimits;
  /** The futures the trader follows. */
  markets: string[];
  armed: boolean;
  /** Would these limits close an open position straight away? */
  closesNow: (l: LiveLimits) => boolean;
  /** Resolves to an error message, or null when saved. */
  onSave: (next: LiveLimits, seen: LiveLimits) => Promise<string | null>;
  onClose: () => void;
}) {
  const id = useId();
  const [seen] = useState(limits);
  const [picked, setPicked] = useState(limits.markets);
  const [draft, setDraft] = useState(() => asText(limits));
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState('');

  const next = { markets: picked, ...Object.fromEntries(LIMIT_KEYS.map((k) => [k, asValue(k, draft[k])])) } as LiveLimits;
  const errors = limitErrors(next, markets);
  const ok = Object.keys(errors).length === 0;
  const changed = !ok || !sameLimits(seen, next);
  const looser = ok ? loosened(seen, next) : [];
  const all = [...markets, ...seen.markets.filter((m) => !markets.includes(m))];

  const save = async () => {
    setBusy(true);
    setFailed('');
    const error = await onSave(next, seen);
    setBusy(false);
    if (error) setFailed(error);
  };

  return (
    <form className="ar-limits" aria-label="Guardrails" noValidate onSubmit={(e) => { e.preventDefault(); if (ok && changed && !busy) void save(); }}>
      <fieldset>
        <legend>{NAMES.markets}</legend>
        <div className="flex flex-wrap gap-2">
          {all.map((m) => (
            <label key={m} className="ar-control ar-tick">
              <input type="checkbox" checked={picked.includes(m)} onChange={(e) => setPicked(e.target.checked ? all.filter((x) => x === m || picked.includes(x)) : picked.filter((x) => x !== m))} />
              {m}
            </label>
          ))}
        </div>
        {errors.markets ? <p className="ar-limit-error" role="alert">{errors.markets}</p> : picked.length === 0 ? <p className="ar-muted">With none ticked, no real trade can be opened.</p> : null}
      </fieldset>
      <div className="ar-limit-groups">
        {GROUPS.map(([title, keys]) => (
          <fieldset key={title}>
            <legend>{title}</legend>
            {keys.map((k) => (
              <div key={k} className="ar-limit">
                <label htmlFor={`${id}-${k}`}>{NAMES[k]}</label>
                <input
                  id={`${id}-${k}`} type={isTime(k) ? 'time' : 'number'} value={draft[k]} aria-invalid={errors[k] ? true : undefined} aria-describedby={`${id}-${k}-help`}
                  {...(isTime(k) ? {} : { min: 1, step: 'any', max: k === 'maxSlipR' ? CEILING[k] * 100 : CEILING[k], inputMode: 'decimal' as const })}
                  onChange={(e) => setDraft({ ...draft, [k]: e.target.value })}
                />
                <p id={`${id}-${k}-help`}>
                  {errors[k] ? <span className="ar-limit-error">{errors[k]![0]!.toUpperCase() + errors[k]!.slice(1)}. </span> : null}
                  <span className="ar-muted">{HELP[k]} Default {showLimit(k, DEFAULT_LIMITS[k])}, {isTime(k) ? 'latest' : 'most'} {showLimit(k, CEILING[k])}.</span>
                </p>
              </div>
            ))}
          </fieldset>
        ))}
      </div>
      {looser.length ? (
        <p className="text-amber-600" role="status">
          Looser than now: {looser.map((k) => NAMES[k].replace(/ \(.*/, '')).join(', ')}. {armed ? 'Saving stops new trades until you approve the day again (pnpm ar:live arm).' : ''}
        </p>
      ) : null}
      {ok && changed && closesNow(next) ? <p className="ar-limit-error" role="alert">Saving this closes the open position now.</p> : null}
      {failed ? <p className="ar-limit-error" role="alert">{failed}</p> : null}
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" className="ar-control ar-primary" disabled={!ok || !changed || busy}>{busy ? 'Saving…' : 'Save guardrails'}</button>
        <button type="button" className="ar-control" onClick={onClose} disabled={busy}>Cancel</button>
        <button type="button" className="ar-link ml-auto" onClick={() => setDraft(asText(DEFAULT_LIMITS))} disabled={busy}>Reset numbers and times to defaults</button>
      </div>
    </form>
  );
}
