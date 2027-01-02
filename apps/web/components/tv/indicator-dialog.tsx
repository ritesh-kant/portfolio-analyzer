'use client';

import { type ReactNode, useState } from 'react';
import {
  AR_TEMPLATE,
  CATALOG,
  type CatalogEntry,
  type IndicatorCfg,
  isArType,
  PALETTE,
  catalogOf,
  dpdOf,
  type DpdSettings,
  indicatorLabel,
  VOL_DOWN_DEFAULT,
  VOL_MA_DEFAULT,
  VOL_UP_DEFAULT,
} from '../../lib/tv/indicator-defs';
import { arMarket } from '../../lib/tv/ar';
import { AR_STRATEGY_DEFAULTS, type ArStrategyCfg, arStrategyDefaults, COMPOSITE_MEET, compositeMeetOf, type FvgMode, fvgMode, type FvgTrade, fvgTradeOf, type EqhTrade, eqhTradeOf, LOCATION_SOURCES, LOCATION_TURN_KEYS, type LocationSource, migrateLocations, type MtfBiasMode, mtfBiasMode, stampLocations, turnModesOf, type ValueBiasMode, type WeeklyMode, weeklyMode } from '../../lib/tv/ar-strategy';
import { CVD_ANCHORS, type CvdAnchor } from '../../lib/tv/cvd';
import { GEX_LINES, type GexConvention, gexHistogramMode, gexLineColor, gexLineOn } from '../../lib/tv/gex';
import { GexHistogramField } from './gex-histogram';
import { Icons } from './icons';
import { LOCATION_TAGS } from './location-tags';

/** Indicators that live in a docked side panel rather than a chart series: Add opens it, Remove closes it. */
export interface PanelEntry {
  id: string;
  name: string;
  description: string;
  open: boolean;
  onToggle: () => void;
}

interface PickerProps {
  active: IndicatorCfg[];
  panels?: PanelEntry[];
  onAdd: (type: IndicatorCfg['type']) => void;
  /** Add every AR-model indicator not on the chart yet (one click). */
  onAddTemplate?: () => void;
  onRemove: (id: string) => void;
  onClose: () => void;
}

export function IndicatorPicker({ active, panels = [], onAdd, onAddTemplate, onRemove, onClose }: PickerProps) {
  const [q, setQ] = useState('');
  const matches = (c: CatalogEntry) =>
    `${c.name} ${c.description} ${c.type} ${c.group ?? ''}`.toLowerCase().includes(q.toLowerCase());
  const list = CATALOG.filter((c) => !c.group && matches(c));
  const arList = CATALOG.filter((c) => c.group === 'AR Model' && matches(c));
  const arMissing = AR_TEMPLATE.filter((t) => !active.some((a) => a.type === t)).length;
  const row = (c: CatalogEntry) => {
    const count = active.filter((a) => a.type === c.type).length;
    return (
      <div key={c.type} className="flex items-center gap-3 px-5 py-2 hover:bg-[#2a2e39]">
        <button type="button" className="min-w-0 flex-1 text-left" onClick={() => onAdd(c.type)}>
          <div className="text-[14px] font-medium text-[#d1d4dc]">{c.name}</div>
          <div className="text-[12px] text-[#787b86]">{c.description}</div>
        </button>
        {count > 0 ? (
          <span className="rounded bg-[#2962ff]/20 px-2 py-0.5 text-[11px] text-[#7ea4ff]">
            {count} on chart
          </span>
        ) : null}
        <button
          type="button"
          onClick={() => onAdd(c.type)}
          className="rounded border border-[#363a45] px-2 py-1 text-[12px] text-[#d1d4dc] hover:border-[#2962ff]"
        >
          Add
        </button>
      </div>
    );
  };
  const panelList = panels.filter((p) =>
    `${p.name} ${p.description}`.toLowerCase().includes(q.toLowerCase()),
  );
  return (
    <div
      className="fixed inset-0 z-[70] flex items-start justify-center bg-black/50 pt-[10vh]"
      onMouseDown={onClose}
    >
      <div
        className="flex max-h-[70vh] w-[min(560px,94vw)] flex-col overflow-hidden rounded-lg border border-[#363a45] bg-[#1e222d] shadow-2xl"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 pt-4 text-[18px] font-semibold text-[#d1d4dc]">
          Indicators
          <button
            type="button"
            onClick={onClose}
            className="text-[#787b86] hover:text-white"
            aria-label="Close"
          >
            <Icons.close size={22} />
          </button>
        </div>
        <div className="flex items-center gap-3 border-b border-[#2a2e39] px-5 py-3 text-[#787b86]">
          <Icons.search size={20} />
          <input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => e.key === 'Escape' && onClose()}
            placeholder="Search"
            className="w-full bg-transparent text-[15px] text-[#d1d4dc] outline-none placeholder:text-[#5d606b]"
          />
        </div>
        <div className="tv-scroll overflow-y-auto pb-2">
          {arList.length ? (
            <div className="border-b border-[#2a2e39] pb-1">
              <div className="flex items-center justify-between gap-3 px-5 pb-1 pt-3">
                <div>
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-[#ffb74d]">
                    AR Model · Auction Resolution
                  </div>
                  <div className="text-[12px] text-[#787b86]">
                    The orderflow course’s trend, location and path tools. Intraday charts.
                  </div>
                </div>
                {onAddTemplate ? (
                  <button
                    type="button"
                    disabled={!arMissing}
                    onClick={onAddTemplate}
                    title="Add every AR Model indicator with his settings"
                    className="shrink-0 rounded bg-[#2962ff] px-2.5 py-1 text-[12px] font-semibold text-white hover:bg-[#1e4fd6] disabled:bg-[#2a2e39] disabled:text-[#787b86]"
                  >
                    {arMissing ? `Add all ${arMissing}` : 'All on chart'}
                  </button>
                ) : null}
              </div>
              {arList.map(row)}
            </div>
          ) : null}
          {list.map(row)}
          {panelList.map((p) => (
            <div key={p.id} className="flex items-center gap-3 px-5 py-2 hover:bg-[#2a2e39]">
              <button type="button" className="min-w-0 flex-1 text-left" onClick={p.onToggle}>
                <div className="text-[14px] font-medium text-[#d1d4dc]">{p.name}</div>
                <div className="text-[12px] text-[#787b86]">{p.description}</div>
              </button>
              {p.open ? (
                <span className="rounded bg-[#2962ff]/20 px-2 py-0.5 text-[11px] text-[#7ea4ff]">
                  open
                </span>
              ) : null}
              <button
                type="button"
                onClick={p.onToggle}
                className="rounded border border-[#363a45] px-2 py-1 text-[12px] text-[#d1d4dc] hover:border-[#2962ff]"
              >
                {p.open ? 'Remove' : 'Add'}
              </button>
            </div>
          ))}
          {active.length ? (
            <div className="mt-2 border-t border-[#2a2e39] px-5 pt-3">
              <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-[#787b86]">
                On chart
              </div>
              {active.map((a) => (
                <div
                  key={a.id}
                  className="flex items-center justify-between py-1 text-[13px] text-[#d1d4dc]"
                >
                  <span className="flex items-center gap-2">
                    <span className="h-2.5 w-2.5 rounded-full" style={{ background: a.color }} />
                    {indicatorLabel(a)}
                  </span>
                  <button
                    type="button"
                    onClick={() => onRemove(a.id)}
                    className="text-[#787b86] hover:text-[#f23645]"
                    aria-label="Remove"
                  >
                    <Icons.close size={16} />
                  </button>
                </div>
              ))}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

interface SettingsProps {
  cfg: IndicatorCfg;
  onChange: (cfg: IndicatorCfg) => void;
  onClose: () => void;
  /** The chart's exchange time zone (AR settings follow its market). */
  timeZone?: string;
}

function settingInputStyle(changed: boolean) {
  return changed
    ? 'border-[#ffb74d] bg-[#30271d] text-[#ffb74d]'
    : 'border-[#363a45] bg-[#131722] text-[#d1d4dc]';
}

const HintLabel = ({ label, hint }: { label: string; hint?: string }) =>
  hint ? (
    <span title={hint} className="cursor-help underline decoration-[#5d606b] decoration-dotted underline-offset-4">
      {label}
    </span>
  ) : (
    <>{label}</>
  );

export const NumberField = ({
  label,
  value,
  onChange,
  min = 1,
  step,
  changed = false,
  hint,
}: {
  label: string;
  value: number;
  min?: number;
  step?: number;
  changed?: boolean;
  /** Longer explanation, on hover over the (dotted) label. */
  hint?: string;
  onChange: (n: number) => void;
}) => {
  // Keep what is being typed separately: while typing "30" the field passes
  // through "3" (below min), which must not snap back to the old value.
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <label className="flex items-center justify-between gap-6 py-1.5 text-[13px] text-[#d1d4dc]">
      <HintLabel label={label} hint={hint} />
      <input
        type="number"
        min={min}
        step={step}
        value={draft ?? value}
        onChange={(e) => {
          setDraft(e.target.value);
          const n = Number(e.target.value);
          if (e.target.value !== '' && Number.isFinite(n) && n >= min) onChange(n);
        }}
        onBlur={() => setDraft(null)}
        title={changed ? 'Changed vs chart' : undefined}
        className={`w-24 rounded border px-2 py-1 text-right outline-none focus:border-[#2962ff] ${settingInputStyle(changed)}`}
      />
    </label>
  );
};

const Check = ({
  label,
  checked,
  onChange,
  changed = false,
  hint,
}: {
  label: string;
  checked: boolean;
  onChange: (on: boolean) => void;
  changed?: boolean;
  /** Longer explanation, on hover over the (dotted) label. */
  hint?: string;
}) => (
  <label className={`flex items-center gap-2 py-1.5 text-[13px] ${changed ? 'text-[#ffb74d]' : 'text-[#d1d4dc]'}`}>
    <input
      type="checkbox"
      checked={checked}
      onChange={(e) => onChange(e.target.checked)}
      title={changed ? 'Changed vs chart' : undefined}
      className={`h-3.5 w-3.5 ${changed ? 'rounded-sm accent-[#ffb74d] ring-1 ring-[#ffb74d]' : 'accent-[#2962ff]'}`}
    />
    <HintLabel label={label} hint={hint} />
  </label>
);

const ColorField = ({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (hex: string) => void;
}) => (
  <label className="flex items-center justify-between py-1.5 pl-6 text-[13px] text-[#d1d4dc]">
    {label}
    <input
      type="color"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="h-6 w-10 cursor-pointer rounded border border-[#363a45] bg-transparent p-0.5"
    />
  </label>
);

/** Gamma levels: MenthorQ's Style tab, one row per level with show/hide and colour. */
function GexLevelFields({ cfg, onChange }: { cfg: IndicatorCfg; onChange: (cfg: IndicatorCfg) => void }) {
  const style = cfg.gexStyle;
  const set = (key: string, patch: { on?: boolean; color?: string }) =>
    onChange({ ...cfg, gexStyle: { ...style, [key]: { ...style?.[key], ...patch } } });
  return (
    <div className="mt-3 border-t border-[#363a45] pt-3">
      <div className="mb-1 flex items-center justify-between text-[12px] uppercase tracking-wide text-[#787b86]">
        Levels
        <button
          type="button"
          onClick={() => onChange({ ...cfg, gexStyle: undefined })}
          className="rounded border border-[#363a45] px-2 py-0.5 text-[11px] normal-case tracking-normal text-[#b2b5be] hover:text-white"
        >
          Defaults
        </button>
      </div>
      {GEX_LINES.map((def) => {
        const on = gexLineOn(def, style);
        return (
          <div key={def.key} className="flex items-center justify-between py-1 text-[13px] text-[#d1d4dc]">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={on}
                onChange={(e) => set(def.key, { on: e.target.checked })}
                className="h-3.5 w-3.5 accent-[#2962ff]"
              />
              <span className={on ? '' : 'text-[#787b86]'}>{def.name}</span>
            </label>
            <span className="flex items-center gap-2">
              <svg width="28" height="6" aria-hidden>
                <line
                  x1="0"
                  y1="3"
                  x2="28"
                  y2="3"
                  stroke={gexLineColor(def, style)}
                  strokeWidth="1.5"
                  strokeDasharray={def.style === 'dashed' ? '5 3' : def.style === 'dotted' ? '1.5 2.5' : undefined}
                  opacity={on ? 1 : 0.35}
                />
              </svg>
              <input
                type="color"
                value={gexLineColor(def, style)}
                onChange={(e) => set(def.key, { color: e.target.value })}
                aria-label={`${def.name} colour`}
                className={`h-6 w-10 cursor-pointer rounded border border-[#363a45] bg-transparent p-0.5 ${on ? '' : 'opacity-40'}`}
              />
            </span>
          </div>
        );
      })}
    </div>
  );
}

/** Volume, laid out like TradingView's Vol dialog: Inputs (MA length, colouring) and Style (colours, MA, output). */
function VolumeFields({ cfg, onChange }: { cfg: IndicatorCfg; onChange: (cfg: IndicatorCfg) => void }) {
  const [tab, setTab] = useState<'inputs' | 'style'>('style');
  return (
    <div>
      <div className="mb-2 flex gap-4 border-b border-[#2a2e39] text-[13px] font-medium">
        {(['inputs', 'style'] as const).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTab(t)}
            className={`-mb-px border-b-2 pb-1.5 capitalize ${
              tab === t ? 'border-[#2962ff] text-white' : 'border-transparent text-[#787b86] hover:text-white'
            }`}
          >
            {t}
          </button>
        ))}
      </div>
      {tab === 'inputs' ? (
        <>
          <NumberField
            label="Volume MA length"
            value={cfg.length}
            onChange={(length) => onChange({ ...cfg, length })}
          />
          <Check
            label="Color based on previous close"
            checked={cfg.volPrevClose ?? false}
            onChange={(volPrevClose) => onChange({ ...cfg, volPrevClose })}
          />
        </>
      ) : (
        <>
          <ColorField
            label="Growing"
            value={cfg.volUp ?? VOL_UP_DEFAULT}
            onChange={(volUp) => onChange({ ...cfg, volUp })}
          />
          <ColorField
            label="Falling"
            value={cfg.volDown ?? VOL_DOWN_DEFAULT}
            onChange={(volDown) => onChange({ ...cfg, volDown })}
          />
          <Check
            label="Volume MA"
            checked={cfg.volMa ?? false}
            onChange={(volMa) => onChange({ ...cfg, volMa })}
          />
          {cfg.volMa ? (
            <ColorField
              label="MA colour"
              value={cfg.volMaColor ?? VOL_MA_DEFAULT}
              onChange={(volMaColor) => onChange({ ...cfg, volMaColor })}
            />
          ) : null}
          <div className="mt-2 text-[11px] font-semibold uppercase tracking-wide text-[#787b86]">
            Output values
          </div>
          <Check
            label="Labels on price scale"
            checked={cfg.volLabels ?? false}
            onChange={(volLabels) => onChange({ ...cfg, volLabels })}
          />
          <Check
            label="Values in status line"
            checked={cfg.volStatus ?? true}
            onChange={(volStatus) => onChange({ ...cfg, volStatus })}
          />
          <button
            type="button"
            onClick={() =>
              onChange({
                ...cfg,
                length: 20,
                volUp: undefined,
                volDown: undefined,
                volPrevClose: undefined,
                volMa: undefined,
                volMaColor: undefined,
                volLabels: undefined,
                volStatus: undefined,
              })
            }
            className="mt-2 text-[12px] text-[#787b86] hover:text-white"
          >
            Reset to defaults
          </button>
        </>
      )}
    </div>
  );
}

/** Settings for the AR-model indicators, in plain words. */
function ArFields({
  cfg,
  onChange,
  timeZone,
}: {
  cfg: IndicatorCfg;
  onChange: (cfg: IndicatorCfg) => void;
  /** The chart's exchange time zone: picks the market's sessions (`arMarket`). */
  timeZone?: string;
}) {
  const note = (text: string) => <div className="mb-2 text-[12px] leading-snug text-[#787b86]">{text}</div>;
  const nse = timeZone != null && arMarket(timeZone).key === 'nse';
  switch (cfg.type) {
    case 'arsess':
      return note(
        nse
          ? 'NSE: one box for the first 90 minutes, 09:15–10:45 India time (our stand-in for his New York window). Asia, London and New York happen while NSE is closed.'
          : 'Asia 20:00–00:00, London 02:00–05:00 and New York 09:30–11:00, New York time, on every market (his trading window is the first 90 minutes after the open).',
      );
    case 'avr':
      return (
        <>
          {note(
            nse
              ? 'Not used on NSE: the levels hang off the overnight Asia session, which NSE does not trade.'
              : 'Levels hang off the Asia high and low, sized from the daily ATR known when Asia started.',
          )}
          <NumberField
            label="Daily ATR length (days)"
            value={cfg.length || 20}
            min={5}
            onChange={(length) => onChange({ ...cfg, length: Math.min(60, length) })}
          />
        </>
      );
    case 'arfib':
      return (
        <>
          <label className="flex items-center justify-between gap-6 py-1.5 text-[13px] text-[#d1d4dc]">
            Range
            <select
              value={cfg.arRange ?? 'week'}
              onChange={(e) => onChange({ ...cfg, arRange: e.target.value as 'week' | 'swing' })}
              className="w-40 rounded border border-[#363a45] bg-[#131722] px-2 py-1 text-[#d1d4dc] outline-none focus:border-[#2962ff]"
            >
              <option value="week">Week range: last week&apos;s high and low (his)</option>
              <option value="swing">Latest swing leg</option>
            </select>
          </label>
          {(cfg.arRange ?? 'week') === 'week' ? (
            <>
              {note('His "most active range" on the hourly: the highest high and lowest low of the last N days, drawn from the earlier one to the later one. Same range as the AR Strategy.')}
              <NumberField
                label="Days back"
                value={cfg.arRangeDays ?? 7}
                min={2}
                onChange={(d) => onChange({ ...cfg, arRangeDays: Math.min(60, d) })}
              />
            </>
          ) : (
            <>
              {note('A swing counts once price moves this many ATRs away from it. Bigger = fewer, larger legs.')}
              <NumberField
                label="Swing size (× ATR 14)"
                value={cfg.mult ?? 2}
                min={0.5}
                onChange={(mult) => onChange({ ...cfg, mult: Math.min(10, mult) })}
              />
            </>
          )}
          <NumberField
            label="Value-area rows"
            value={cfg.length || 30}
            min={8}
            onChange={(length) => onChange({ ...cfg, length: Math.min(200, length) })}
          />
          <Check
            label="Also draw the decoder box on this leg"
            checked={cfg.arDecoder === true}
            onChange={(on) => onChange({ ...cfg, arDecoder: on })}
          />
          {note('The Dark Pool Decoder indicator draws the box on every recent leg, with its own levels and history.')}
        </>
      );
    case 'ardpd':
      return <DpdFields cfg={cfg} onChange={onChange} />;
    case 'arstruct':
      return (
        <>
          {note('Swing size for HH/HL/LH/LL labels and for the trend on each timeframe.')}
          <NumberField
            label="Swing size (× ATR 14)"
            value={cfg.mult ?? 2}
            min={0.5}
            onChange={(mult) => onChange({ ...cfg, mult: Math.min(10, mult) })}
          />
        </>
      );
    case 'arenv':
      return (
        <>
          {note('Reads the last N candles. Our definition: he gives no numbers.')}
          <NumberField
            label="Window (candles)"
            value={cfg.length || 24}
            min={8}
            onChange={(length) => onChange({ ...cfg, length: Math.min(500, length) })}
          />
        </>
      );
    case 'arstrat':
      return <ArStrategyFields cfg={cfg} onChange={onChange} timeZone={timeZone} />;
    case 'arstack':
      return (
        <>
          {note(
            'Built from the footprint: a row is imbalanced when buyers beat the sellers one row lower (or sellers beat the buyers one row higher) by the ratio. Enough rows in a row = a zone, kept until price trades through it. Estimated from 1-minute bars except on recorded-tick candles; works on candles from about the last 4 weeks.',
          )}
          <NumberField
            label="Rows that must stack"
            value={cfg.length || 3}
            min={2}
            onChange={(length) => onChange({ ...cfg, length: Math.min(10, Math.max(2, length)) })}
          />
          <NumberField
            label="Imbalance ratio (3 = 300 %)"
            value={cfg.mult ?? 3}
            min={1.5}
            onChange={(mult) => onChange({ ...cfg, mult: Math.min(10, Math.max(1.5, mult)) })}
          />
          <Check
            label="Also show zones price traded through"
            checked={!!cfg.stackUsed}
            onChange={(on) => onChange({ ...cfg, stackUsed: on })}
          />
        </>
      );
    default:
      return null;
  }
}

const toHhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const fromHhmm = (s: string) => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(s);
  return m ? Math.min(1439, Number(m[1]) * 60 + Number(m[2])) : null;
};

/** Dark Pool Decoder settings: swing size, boxes kept, the three levels and which legs. */
function DpdFields({ cfg, onChange }: { cfg: IndicatorCfg; onChange: (c: IndicatorCfg) => void }) {
  const v = dpdOf(cfg);
  const set = (p: Partial<DpdSettings>) => onChange({ ...cfg, dpd: { ...cfg.dpd, ...p } });
  const lvl = (n: number) => Math.min(1.5, Math.max(0, Math.round(n * 1000) / 1000));
  const sel = 'w-40 rounded border border-[#363a45] bg-[#131722] px-2 py-1 text-[#d1d4dc] outline-none focus:border-[#2962ff]';
  return (
    <>
      <div className="py-1.5 text-[12px] leading-snug text-[#787b86]">
        A stand-in for his private tool. He drags it from one swing to the next like a Fib; this draws it on every
        recent swing leg instead. The levels are measured back from the leg&apos;s end, like Fib levels: the near
        edge, the &quot;DLP&quot; line where his shading changes, and the far edge. The defaults are what his drags
        show at 1:27, 1:34 and 1:42 in the video; one drag at 1:42 drew 0.55 / 0.70 / 0.78 instead, for a reason the
        video does not show. It uses no dark-pool data: futures have none, and neither does his box.
      </div>
      <NumberField
        label="Swing size (× ATR 14)"
        value={cfg.mult ?? 2}
        min={0.5}
        step={0.5}
        onChange={(mult) => onChange({ ...cfg, mult: Math.min(10, mult) })}
      />
      <NumberField
        label="Boxes kept (latest legs)"
        value={cfg.length || 3}
        min={1}
        onChange={(length) => onChange({ ...cfg, length: Math.min(20, Math.round(length)) })}
      />
      <NumberField label="Near edge" value={v.near} min={0} step={0.01} onChange={(n) => set({ near: lvl(n) })} />
      <NumberField label="DLP line" value={v.mid} min={0} step={0.01} onChange={(n) => set({ mid: lvl(n) })} />
      <NumberField label="Far edge (a close past it breaks the box)" value={v.far} min={0} step={0.01} onChange={(n) => set({ far: lvl(n) })} />
      <label className="flex items-center justify-between gap-6 py-1.5 text-[13px] text-[#d1d4dc]">
        Legs
        <select value={v.side} onChange={(e) => set({ side: e.target.value as DpdSettings['side'] })} className={sel}>
          <option value="both">Every leg</option>
          <option value="trend">Only with the 1h trend (his rule)</option>
          <option value="up">Up legs only (long boxes)</option>
          <option value="down">Down legs only (short boxes)</option>
        </select>
      </label>
      <Check label="Keep boxes that held or broke (faded)" checked={v.showDone} onChange={(on) => set({ showDone: on })} />
    </>
  );
}

type ValueBiasKey = 'fibValueBias' | 'gammaValueBias' | 'sessionValueBias' | 'valueStackValueBias' | 'ibValueBias';
type ValueFlipKey = 'fibValueFlip' | 'gammaValueFlip' | 'sessionValueFlip' | 'valueStackValueFlip' | 'ibValueFlip' | 'valueMigrationFlip';

/** A location's own market-turn settings (`LocationTurnCfg`). */
const turnKeys = (s: LocationSource) => [`${s}TrendUsed`, `${s}TrendUsedShare`, `${s}VwapSide`] as const;

type InsideFibKey = 'gammaInsideFib' | 'sessionInsideFib' | 'valueMigrationInsideFib' | 'valueStackInsideFib' | 'ibInsideFib' | 'weeklyInsideFib' | 'eqhInsideFib' | 'compositeInsideFib';
type FillRatioKey = 'fibFillRatio' | 'gammaFillRatio' | 'sessionFillRatio' | 'valueMigrationFillRatio' | 'valueStackFillRatio' | 'ibFillRatio' | 'fvgFillRatio' | 'weeklyFillRatio' | 'eqhFillRatio' | 'compositeFillRatio';

/** The older way past the target, off the screen since `afterTarget`; still counted and reset with its section. */
const OLD_RUNNER_KEYS = ['runner', 'runnerLockR', 'runnerTrail', 'runnerOnTouch', 'runnerExtendR', 'gammaPositiveRunner'] as const satisfies readonly (keyof ArStrategyCfg)[];
/** The AR strategy's settings, grouped by his steps, then the continuation test, entries, exits and the session. */
const GROUP_KEYS = {
  market: ['envRule', 'mtfBias', 'sideways', 'edgeShare', 'gammaCounter', 'counterMove', 'counterMeasure', 'counterAnchor', 'counterRank', 'minVolume', 'ibRead', 'chopRule', 'compress', 'chopVolume', 'chopIndex', 'breakHolds', 'equalSwings', 'swing4hMult', 'structTf', 'sidewaysWhen', 'envWindow', 'envWindow4h', 'trendRule'],
  location: [
    // Fib zone, gamma levels, previous-session levels, zone filters (the sub-headings below)
    'fibZones', 'range', 'legRule', 'rangeDays', 'rangeAnchor', 'legTrades', 'zone', 'swingMult', 'sessionLegs',
    'gammaLocations', 'gammaScope', 'gammaBand', 'gammaFresh', 'gammaStack', 'gammaPlanHvl', 'gammaDeadShare',
    'levelFailure', 'levelFailureKey', 'sessionLevels', 'sessionProfile', 'sessionLvn', 'valueMigration', 'valueWeeks', 'fibValueBias', 'gammaValueBias', 'sessionValueBias', 'valueStackValueBias', 'ibValueBias', 'fibValueFlip', 'gammaValueFlip', 'sessionValueFlip', 'valueStackValueFlip', 'ibValueFlip', 'valueMigrationFlip', 'valueStack', 'ibLevels', 'ibMinutes', 'ibVwap', 'ibRequireStack',
    'requireOutsideValue', 'fibValue', 'requireStack', 'gammaRequireOutside', 'gammaRequireStack', 'sessionRequireOutside', 'sessionRequireStack', 'valueMigrationRequireOutside', 'valueMigrationRequireStack', 'valueStackRequireOutside', 'valueStackRequireStack', 'fibFillRatio', 'gammaFillRatio', 'sessionFillRatio', 'valueMigrationFillRatio', 'valueStackFillRatio', 'ibFillRatio', 'parallelZones',
    'gammaInsideFib', 'sessionInsideFib', 'valueMigrationInsideFib', 'valueStackInsideFib', 'ibInsideFib',
    'fvg', 'fvgRequireOutside', 'fvgRequireStack', 'fvgFillRatio', 'allowOverlap',
    'weeklyLevels', 'weeklyRequireOutside', 'weeklyRequireStack', 'weeklyFillRatio', 'weeklyInsideFib',
    'equalHighs', 'eqhTrade', 'eqhRequireOutside', 'eqhRequireStack', 'eqhFillRatio', 'eqhInsideFib',
    ...LOCATION_TURN_KEYS,
    'compositeLevels', 'compositePoc', 'compositeMeet', 'compositeRequireOutside', 'compositeRequireStack', 'compositeFillRatio', 'compositeInsideFib',
    'usSessionLevels', 'oldLevels',
  ],
  confirmation: ['flowRule', 'footprint', 'rangeShare', 'rangePast', 'rangeLeaves', 'rangeEffort', 'rangeWick', 'rangeLastPush', 'range2Share', 'range2Move', 'range2Entry', 'oneCandle', 'absorbVol', 'flipShare', 'confirmWithin'],
  continuation: ['continuation', 'contSignal', 'contBigX', 'contRows', 'contClose', 'contWithin', 'contEntry', 'contHold', 'stackRatio'],
  entry: ['entry', 'entryWait', 'stopBuffer', 'minRR', 'gammaNearLevel'],
  exits: ['breakeven', 'breakevenUnit', 'breakevenRule', 'breakevenCosts', 'breakevenExtraR', 'trail', 'stations', 'targetR', 'nearTarget', 'afterTarget', 'afterTargetStop', 'afterTargetStopR', 'afterTargetTrail', ...OLD_RUNNER_KEYS],
  session: ['windowStart', 'windowEnd', 'flatAt', 'allowWarnings'],
} satisfies Record<string, (keyof ArStrategyCfg)[]>;
type GroupId = keyof typeof GROUP_KEYS;
const GROUP_IDS = Object.keys(GROUP_KEYS) as GroupId[];

/** One collapsible section of the AR strategy settings; the header counts the settings that differ. */
/** The location cards' on/off switches: a reset ↺ never changes them. */
const LOCATION_SWITCHES = new Set<keyof ArStrategyCfg>(['fibZones', 'gammaLocations', 'sessionLevels', 'valueMigration', 'valueStack', 'ibLevels', 'fvg', 'weeklyLevels', 'equalHighs', 'compositeLevels', 'usSessionLevels', 'oldLevels']);

/** What a reset-to-defaults icon needs: how many settings differ from his defaults, and how to put them back. */
interface ResetDefaults {
  count: number;
  onReset: () => void;
}

/** A small ↺ that puts a group's or card's settings back to his defaults; shown only while something differs. */
function ResetIcon({ title, reset }: { title: string; reset?: ResetDefaults }) {
  if (!reset || reset.count === 0) return null;
  return (
    <button
      type="button"
      aria-label={`${title}: reset to his defaults`}
      title={`Reset to his defaults (${reset.count} setting${reset.count === 1 ? '' : 's'} here differ${reset.count === 1 ? 's' : ''})`}
      onClick={(e) => {
        e.stopPropagation();
        reset.onReset();
      }}
      className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-[#787b86] hover:bg-[#2a2e39] hover:text-white"
    >
      <svg aria-hidden viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
        <path d="M2.5 8a5.5 5.5 0 1 0 1.7-4" />
        <path d="M2.5 2.5v3h3" />
      </svg>
    </button>
  );
}

function Group({
  title,
  changed,
  changedLabel,
  open,
  onToggle,
  summary,
  reset,
  children,
}: {
  /** The ↺ that resets this group to his defaults. */
  reset?: ResetDefaults;
  title: string;
  changed: number;
  changedLabel: string;
  open: boolean;
  onToggle: () => void;
  /** One line under the heading, shown open or closed: what the group's settings add up to. */
  summary?: string;
  children: ReactNode;
}) {
  return (
    <section className="border-t border-[#2a2e39] first-of-type:border-t-0">
      <div className="flex items-center gap-1">
      <button
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        className="flex min-w-0 flex-1 items-center gap-2 py-2 text-left text-[13px] font-semibold text-[#d1d4dc] hover:text-white"
      >
        <span aria-hidden className={`inline-block w-3 text-[10px] text-[#787b86] transition-transform ${open ? 'rotate-90' : ''}`}>
          ▶
        </span>
        <span className="flex-1">{title}</span>
        {changed > 0 && (
          <span className="rounded bg-[#2962ff]/20 px-1.5 py-0.5 text-[11px] font-normal text-[#7ea4ff]">
            {changed} {changedLabel}
          </span>
        )}
      </button>
      <ResetIcon title={title} reset={reset} />
      </div>
      {summary && <div className="-mt-1 pb-2 pl-5 text-[12px] leading-snug text-[#b2b5be]">{summary}</div>}
      {open && <div className="pb-2 pl-5">{children}</div>}
    </section>
  );
}

/** A heading inside a group (the Location group's four ways to find and filter a zone), with its own changed count. */
function SubHead({
  title,
  changed,
  changedLabel,
  toggle,
  reset,
}: {
  title: string;
  changed: number;
  changedLabel: string;
  /** The ↺ that resets this card to his defaults. */
  reset?: ResetDefaults;
  /** An on/off switch for the whole sub-section (a location source a backtest can leave out). */
  toggle?: { on: boolean; onChange: (on: boolean) => void; tips?: { on: string; off: string } };
}) {
  return (
    <div className="mt-3 mb-0.5 flex items-center gap-2 border-b border-[#2a2e39] pb-1 text-[11px] font-semibold uppercase tracking-wide text-[#9598a1] first:mt-0">
      <span className={`flex-1 ${toggle && !toggle.on ? 'text-[#5d606b]' : ''}`}>{title}</span>
      {changed > 0 && (
        <span className="font-normal normal-case tracking-normal text-[#7ea4ff]">
          {changed} {changedLabel}
        </span>
      )}
      <ResetIcon title={title} reset={reset} />
      {toggle && (
        <button
          type="button"
          role="switch"
          aria-checked={toggle.on}
          aria-label={`${title}: ${toggle.on ? 'on' : 'off'}`}
          title={toggle.on ? (toggle.tips?.on ?? 'On: click to leave this location out') : (toggle.tips?.off ?? 'Off: click to use this location')}
          onClick={() => toggle.onChange(!toggle.on)}
          className={`relative h-4 w-7 shrink-0 rounded-full transition-colors ${toggle.on ? 'bg-[#2962ff]' : 'bg-[#434651]'}`}
        >
          <span className={`absolute top-0.5 h-3 w-3 rounded-full bg-white transition-all ${toggle.on ? 'left-3.5' : 'left-0.5'}`} />
        </button>
      )}
    </div>
  );
}

/** The AR strategy's rules, editable, in plain words. */
export function ArStrategyFields({
  cfg,
  onChange,
  timeZone,
  baseline,
}: {
  cfg: IndicatorCfg;
  onChange: (cfg: IndicatorCfg) => void;
  /** The chart's exchange time zone: the default window and the clock follow the market (`arMarket`). */
  timeZone?: string;
  /** What each group's "changed" count compares against (the Strategy Tester's variant passes the chart's settings). */
  baseline?: { cfg: Partial<ArStrategyCfg> | undefined; label: string };
}) {
  const defaults = timeZone ? arStrategyDefaults(timeZone) : AR_STRATEGY_DEFAULTS;
  // settings saved before the nested location model (2026-12-19) show, and run, their old locations
  // (absent = {} as the chart runs it: `dropGamma`)
  const v: ArStrategyCfg = { ...defaults, ...migrateLocations(cfg.arStrat ?? {}) };
  const base: ArStrategyCfg = { ...defaults, ...migrateLocations(baseline?.cfg ?? {}) };
  const market = arMarket(timeZone ?? 'America/New_York');
  const set = (patch: Partial<ArStrategyCfg>) => onChange({ ...cfg, arStrat: { ...stampLocations(cfg.arStrat), ...patch } });
  const differs = (key: keyof ArStrategyCfg) => key !== 'locVersion' && v[key] !== base[key];
  const changed = (key: keyof ArStrategyCfg) => baseline !== undefined && differs(key);
  const controlStyle = (key: keyof ArStrategyCfg, width: string) => ({
    title: changed(key) ? 'Changed vs chart' : undefined,
    className: `${width} rounded border px-2 py-1 outline-none focus:border-[#2962ff] ${settingInputStyle(changed(key))}`,
  });
  // Groups open at first only where something differs, so the panel starts short.
  const [open, setOpen] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(Object.entries(GROUP_KEYS).map(([id, keys]) => [id, keys.some(differs)])),
  );
  const allOpen = GROUP_IDS.every((id) => open[id]);
  const [lastTrail, setLastTrail] = useState<Exclude<ArStrategyCfg['trail'], 'off'>>(() => (v.trail === 'off' ? 'candle' : v.trail));
  const r1 = (n: number) => String(Math.round(n * 100) / 100);
  const beOn = v.breakeven > 0;
  const afterTarget = v.afterTarget ?? 'exit';
  const oldRunner = afterTarget === 'exit' && v.runner === true;
  // what falling back to the new stop gives, before charges; a second lot loses the way back from the target
  const lots = afterTarget === 'add' ? 2 : 1;
  const stopTo = v.afterTargetStop ?? 'entry';
  const stopR = v.afterTargetStopR ?? defaults.afterTargetStopR ?? 1;
  const line = afterTarget === 'exit' ? null : v.afterTargetTrail === 'ema9' ? '9 EMA' : v.afterTargetTrail === 'ema21' ? '21 EMA' : null;
  const nearOn = v.nearTarget === 'exit' || v.nearTarget === 'both';
  const stationsOn = v.stations === 'all' || v.stations === 'positive';
  // with the nearest level as the target, `targetR` is not used
  const fixedR = nearOn ? 0 : (v.targetR ?? 0);
  // the first lot's result at the new stop, in R; null where it hangs on a target that is not a fixed R
  const firstR = stopTo === 'entry' ? 0 : stopTo === 'distance' ? stopR : fixedR > 0 ? fixedR / 2 : null;
  const heldR = firstR == null ? null : lots === 1 ? firstR : fixedR > 0 ? 2 * firstR - fixedR : null;
  const noRoom = stopTo === 'distance' && fixedR > 0 && stopR >= fixedR;
  const heldText =
    stopTo === 'costs'
      ? 'you come out about even after all charges'
      : heldR == null
      ? null
      : heldR === 0
        ? 'you come out even before charges'
        : heldR > 0
          ? `you keep ${r1(heldR)} R before charges`
          : `you lose ${r1(-heldR)} R before charges`;
  const afterTargetNote = oldRunner
    ? 'This preset still has the old rule: once a candle closes beyond the target, the stop moves up behind it. Its own settings are no longer shown. Any other choice replaces it.'
    : afterTarget === 'exit'
      ? 'The trade closes when price reaches the target.'
      : noRoom
        ? `The target is ${r1(fixedR)} R from the entry, so a stop at ${r1(stopR)} R has no room: the profit is taken as usual. Set less than ${r1(fixedR)} R.`
      : `${heldText ? `If price falls back to that stop, ${heldText}${fixedR > 0 ? `, in place of the ${r1(fixedR)} R you would have taken` : ''}. ` : ''}${line ? `Once the ${line} is past that stop, the stop follows it, candle by candle, until it is hit or the flat-by time.` : 'Otherwise it holds until the flat-by time.'}`;
  const exitPlan = [
    !beOn
      ? 'No breakeven'
      : `${v.breakevenRule === 'prevCandle' ? 'Breakeven when a candle breaks the previous one' : `Breakeven at +${r1(v.breakeven)} ${v.breakevenUnit === 'R' ? 'R' : 'points'}`}${
          v.breakevenCosts || (v.breakevenExtraR ?? 0) > 0
            ? ` (${[v.breakevenCosts && 'covers charges', (v.breakevenExtraR ?? 0) > 0 && `+${r1(v.breakevenExtraR ?? 0)} R cushion`].filter(Boolean).join(', ')})`
            : ''
        }`,
    v.trail === 'off' ? 'no trailing stop' : v.trail === 'candle' ? 'trail behind each candle' : 'trail past the 15-min POC',
    ...(stationsOn && !nearOn ? ['stop moves at levels on the way'] : []),
    `${nearOn ? 'target the nearest level' : fixedR > 0 ? `target ${r1(fixedR)} R` : 'target the next level'}${
      afterTarget !== 'exit'
        ? `, then ${afterTarget === 'add' ? 'add the same quantity' : 'keep the trade'} with the stop ${{ entry: 'at the entry', costs: 'at breakeven with charges', middle: 'halfway', distance: `${r1(stopR)} R from the entry` }[stopTo]}${line ? `, then along the ${line}` : ''}`
        : v.runner
          ? `, then the stop goes to ${(v.runnerLockR ?? 0) > 0 ? `${r1(v.runnerLockR ?? 0)} R` : 'the target'}${v.runnerTrail === 'off' ? ' and stays' : ' and trails'}`
          : ''
    }`,
  ].join(' · ');
  // One line per group, under its heading: what its settings add up to, readable with the group closed.
  const structure = v.envRule === 'structure';
  const tfSecs = v.structTf > 0 ? v.structTf : 14400;
  const tfLabel = tfSecs % 3600 === 0 ? `${tfSecs / 3600}h` : `${Math.round(tfSecs / 60)}m`;
  const marketPlan = [
    structure ? `Trend from ${tfLabel} swings` : 'Trend from efficiency (older)',
    `sideways (${structure ? tfLabel : v.sidewaysWhen === 'both' ? '1h and 4h' : '1h or 4h'}) = ${v.sideways === 'block' ? 'no trade' : v.sideways === 'edges' ? `levels at the range's edge only (outer ${Math.round(v.edgeShare * 100)}%)` : 'warn only'}`,
    v.gammaCounter === 'extremes'
      ? `against the trend: HVL, or an extreme after ${
          v.counterMeasure === 'rank'
            ? `a move larger than ${Math.round(v.counterRank * 100)}% of sessions'`
            : `${r1(v.counterMove)}× ${v.counterMeasure === 'adr' ? "a normal day's whole range" : "a normal day's move"}`
        }${v.counterAnchor === 'open' ? ' from the open' : v.counterAnchor === 'extreme' ? " from the day's high or low" : ''}`
      : v.gammaCounter === 'warn'
        ? 'against the trend: any level'
        : null,
    structure
      ? v.chopRule === 'hour'
        ? `choppy under ${r1(v.compress)}× the hour's usual range${v.chopVolume > 0 ? ` and ${r1(v.chopVolume)}× volume` : ''}`
        : v.chopRule === 'index'
          ? `choppy at Choppiness Index ${r1(v.chopIndex)} or more`
          : `choppy under ${r1(v.compress)}× a normal day's range`
      : null,
    mtfBiasMode(v) === 'block' ? 'only when the lower and higher timeframes both agree' : mtfBiasMode(v) === 'tag' ? 'trades tagged with / against the timeframes' : null,
    v.minVolume > 0 ? `no trade under ${r1(v.minVolume)}× usual volume` : 'no volume floor',
    v.range === 'swing' ? (v.trendRule === 'swings' ? 'swing trend: up / down / unclear' : 'swing trend: break of structure') : null,
  ].filter(Boolean).join(' · ');
  const rangeName = v.range === 'both' ? 'week range + intraday swing' : v.range === 'week' ? 'week range' : 'latest swing';
  /** The ratio a location's fill reads: its own, or the continuation's `stackRatio` while its own is 0 (a preset saved before). */
  const fillRatio = (k: FillRatioKey) => ((v[k] ?? 0) > 0 ? v[k] : v.stackRatio ?? 3);
  const nested = (on: boolean | undefined) => (on ? ' inside the Fib zone' : '');
  const nestedAny =
    (v.gammaLocations && v.gammaInsideFib) || (v.sessionLevels === 'on' && v.sessionInsideFib) || (v.valueMigration === true && v.valueMigrationInsideFib) || (v.valueStack === true && v.valueStackInsideFib) || (!!v.ibLevels && v.ibInsideFib) || (weeklyMode(v) !== 'off' && v.weeklyInsideFib === true) || (v.equalHighs === true && v.eqhInsideFib === true) || (v.compositeLevels === true && v.compositeInsideFib !== false);
  const fvgOn = fvgMode(v) !== 'off';
  const weeklyOn = weeklyMode(v) !== 'off';
  const eqhOn = v.equalHighs === true;
  const compositeOn = v.compositeLevels === true;
  const meetOn = compositeOn && compositeMeetOf(v) > 0;
  const usOn = v.usSessionLevels === true;
  const oldOn = v.oldLevels === true;
  const noLocation = !v.fibZones && !v.gammaLocations && v.sessionLevels !== 'on' && !v.ibLevels && v.valueMigration !== true && v.valueStack !== true && !fvgOn && !weeklyOn && !eqhOn && !compositeOn && !usOn && !oldOn;
  /** Location sources switched on: side by side only matters with two or more. */
  const sourceCount = [v.fibZones, v.gammaLocations, v.sessionLevels === 'on' || v.valueMigration === true || v.valueStack === true || weeklyOn, v.ibLevels, fvgOn, eqhOn, compositeOn, usOn, oldOn].filter(Boolean).length;
  const locationOn: Record<LocationSource, boolean> = {
    fib: v.fibZones, gamma: v.gammaLocations, session: v.sessionLevels === 'on', ib: v.ibLevels, value: v.valueMigration === true,
    stack: v.valueStack === true, fvg: fvgOn, weekly: weeklyOn, eqh: eqhOn, composite: compositeOn, us: usOn, old: oldOn,
  };
  // the locations in use that label or refuse a trade once the market has turned, one line per check and mode
  const turnPlan = (['used', 'vwap'] as const).flatMap((check) =>
    (['block', 'tag'] as const).map((mode) => {
      const on = LOCATION_SOURCES.filter((s) => locationOn[s]);
      const at = on.filter((s) => turnModesOf(v, s)[check] === mode);
      if (!at.length) return null;
      const what = check === 'used' ? 'when the 4h trend is mostly given back' : 'on the wrong side of VWAP';
      return `${mode === 'block' ? 'no trade' : 'labelled'} ${what}${at.length === on.length ? '' : ` (${at.map((s) => LOCATION_TAGS[s].text).join(', ')})`}`;
    }),
  );
  const locationPlan = noLocation
    ? 'Every location is off: no trades'
    : [
        v.fibZones ? `${v.zone === 'fib' ? 'Fib 0.705–0.886' : 'Decoder 0.62–0.81'} of the ${rangeName}` : null,
        !v.fibZones && nestedAny ? `levels inside the ${v.zone === 'fib' ? 'Fib 0.705–0.886' : 'decoder 0.62–0.81'} of the ${rangeName} (his location within location)` : null,
        v.gammaLocations ? `gamma levels (${v.gammaScope === 'nearest' ? 'nearest expiry' : 'every expiry'})${nested(v.gammaInsideFib)}` : null,
        v.sessionLevels === 'on' ? `previous-session levels${nested(v.sessionInsideFib)}` : null,
        v.valueMigration === true ? `value migration (edge of prior value${v.valueWeeks === 'run' ? ', weeks read as a run of three' : ''}${v.valueMigrationFlip === true ? ', read flips in the session' : ''})${nested(v.valueMigrationInsideFib)}` : null,
        ...([
          ['Fib', v.fibZones, v.fibValueBias, v.fibValueFlip],
          ['gamma', v.gammaLocations, v.gammaValueBias, v.gammaValueFlip],
          ['session-level', v.sessionLevels === 'on', v.sessionValueBias, v.sessionValueFlip],
          ['stacked-value', v.valueStack === true, v.valueStackValueBias, v.valueStackValueFlip],
          ['first-hour', v.ibLevels, v.ibValueBias, v.ibValueFlip],
        ] as const).map(([name, on, mode, flip]) => {
          const f = flip === true ? ' (read flips in the session)' : '';
          return !on ? null : mode === 'block' ? `no ${name} trade against value migration${f}` : mode === 'tag' ? `${name} trades tagged with / against value${f}` : null;
        },
        ),
        ...turnPlan,
        v.valueStack === true ? `stacked value-area highs${nested(v.valueStackInsideFib)}` : null,
        v.ibLevels ? `first-hour range (${v.ibMinutes} min${v.ibVwap ? ', VWAP at the middle' : ''})${nested(v.ibInsideFib)}` : null,
        fvgOn ? `thin fair value gaps (${fvgMode(v) === 'first' ? 'first after the opening range' : 'every thin gap'})` : null,
        fvgOn && v.fvgRequireOutside ? 'FVG zone outside the previous value area' : null,
        fvgOn && v.fvgRequireStack ? `FVG fill in a ${fillRatio('fvgFillRatio')}× stacked imbalance` : null,
        weeklyOn ? `weekly value-area levels (${weeklyMode(v) === 'last' ? 'last finished week' : 'developing week'})${nested(v.weeklyInsideFib === true)}` : null,
        weeklyOn && v.weeklyRequireOutside ? 'weekly zone outside the 30-day composite value area' : null,
        weeklyOn && v.weeklyRequireStack ? `weekly fill in a ${fillRatio('weeklyFillRatio')}× stacked imbalance` : null,
        eqhOn ? `broken equal highs retested from above (long only${eqhTradeOf(v) === 'k41n' ? ', his absorption entry' : ''})${nested(v.eqhInsideFib === true)}` : null,
        eqhOn && v.eqhRequireOutside ? 'equal-highs zone outside the previous value area' : null,
        eqhOn && v.eqhRequireStack ? `equal-highs fill in a ${fillRatio('eqhFillRatio')}× stacked imbalance` : null,
        compositeOn ? `30-day composite value-area high and low${meetOn ? ' where they meet the previous session’s value edge' : v.compositePoc === true ? ' and POC' : ''}${nested(v.compositeInsideFib !== false)}` : null,
        compositeOn && !meetOn && v.compositeRequireOutside ? 'composite zone outside the previous value area' : null,
        compositeOn && v.compositeRequireStack ? `composite fill in a ${fillRatio('compositeFillRatio')}× stacked imbalance` : null,
        usOn ? 'Asia, London, overnight and regular-session levels (US markets only)' : null,
        oldOn ? 'older weekly, daily and 4-hour highs and lows' : null,
        v.parallelZones && sourceCount > 1 ? 'side by side' : null,
        (v.fibZones || nestedAny) && v.requireOutsideValue ? 'Fib zone outside the value area' : null,
        v.fibZones && v.requireStack ? `Fib fill in a ${fillRatio('fibFillRatio')}× stacked imbalance` : null,
        v.gammaLocations && v.gammaRequireOutside ? 'gamma zone outside the previous value area' : null,
        v.gammaLocations && v.gammaRequireStack ? `gamma fill in a ${fillRatio('gammaFillRatio')}× stacked imbalance` : null,
        v.sessionLevels === 'on' && v.sessionRequireOutside ? 'session-level zone outside the previous value area' : null,
        v.valueMigration === true && v.valueMigrationRequireOutside ? 'value-migration zone outside the 30-day composite value area' : null,
        v.valueStack === true && v.valueStackRequireOutside ? 'stacked-value zone outside the 30-day composite value area' : null,
        v.sessionLevels === 'on' && v.sessionRequireStack ? `session-level fill in a ${fillRatio('sessionFillRatio')}× stacked imbalance` : null,
        v.valueMigration === true && v.valueMigrationRequireStack ? `value-migration fill in a ${fillRatio('valueMigrationFillRatio')}× stacked imbalance` : null,
        v.valueStack === true && v.valueStackRequireStack ? `stacked-value fill in a ${fillRatio('valueStackFillRatio')}× stacked imbalance` : null,
        v.ibLevels && v.ibRequireStack ? `first-hour fill in a ${fillRatio('ibFillRatio')}× stacked imbalance` : null,
      ].filter(Boolean).join(' · ');
  const flowName = {
    tree: 'His decision tree (aggression fails, delta flips)',
    range: `Selling into the low fails, buying after it ≥ ${Math.round((v.rangeShare ?? 0.25) * 100)}% of it${v.rangePast ? ', close above the low candle' : ''}${v.rangeLeaves === true ? ', close out of the zone' : ''}${v.rangeEffort === true ? ', a hard push' : ''}${v.rangeWick === true ? ', selling read in the wicks' : ''}${v.rangeLastPush === true ? ', latest push only' : ''} (test)`,
    range2: `Selling that moved price ≤ ${r1(v.range2Move ?? 0.5)} × ATR holds the low, buying after it ≥ ${Math.round((v.range2Share ?? 0.25) * 100)}% of it closes above the low candle (v2, test)`,
    minute: `On 1-minute candles: selling that moved price ≤ ${r1(v.range2Move ?? 0.5)} × their ATR holds the low, buying ≥ ${Math.round((v.range2Share ?? 0.25) * 100)}% of it closes above that candle (test)`,
    video: 'One absorption candle (POC in the wick)',
    ours: `Absorption ≥ ${r1(v.absorbVol)}× usual, delta flip ≥ ${Math.round(v.flipShare * 100)}%`,
  }[v.flowRule];
  const confirmationPlan = [
    flowName,
    v.oneCandle === true ? 'or inside a single candle (test)' : null,
    (v.footprint ?? 'ticks') === 'ticks' ? 'recorded ticks only' : 'ticks + 1-minute estimates',
    `within ${v.confirmWithin} candles of the touch`,
  ].filter(Boolean).join(' · ');
  const cont = v.continuation ?? 'off';
  const contSignal = v.contSignal ?? 'stack';
  const continuationPlan = cont === 'off'
    ? 'Off'
    : [
        `${cont === 'also' ? 'Also, when the reversal does not confirm' : 'Only'}: retest of a ${
          contSignal === 'stack' ? `${v.stackRatio ?? 3}× stack` : contSignal === 'bigTrade' ? `big trade (${r1(v.contBigX ?? 20)}×)` : 'stack or big trade'
        } within ${v.contWithin ?? 1} candle${(v.contWithin ?? 1) === 1 ? '' : 's'}`,
        `enter at ${(v.contEntry ?? 'close') === 'close' ? "the retest's close" : "the stack's edge"}`,
      ].join(' · ');
  const entryPlan = [
    v.entry === 'close' ? 'Enter at the confirmation close' : `Enter on a pull-back to the ${v.entry === 'lvn' ? "candle's LVN" : 'mid-candle'} (waits ${v.entryWait} candle${v.entryWait === 1 ? '' : 's'})`,
    `stop ${r1(v.stopBuffer)}× ATR past the extreme`,
    `reward ≥ ${r1(v.minRR)}× risk`,
  ].join(' · ');
  const sessionPlan = [
    `Entries ${toHhmm(v.windowStart)}–${toHhmm(v.windowEnd)}, flat by ${toHhmm(v.flatAt)}`,
    v.allowWarnings ? 'setups with a warning are taken' : 'setups with a warning are skipped',
  ].join(' · ');
  // Breakeven off = distance 0; the last distance used comes back when it is switched on again.
  const [lastBreakeven, setLastBreakeven] = useState(() =>
    v.breakeven > 0 ? { breakeven: v.breakeven, breakevenUnit: v.breakevenUnit } : { breakeven: defaults.breakeven, breakevenUnit: defaults.breakevenUnit },
  );
  // What is being typed in the distance: "0.6" passes through "0", which would mean off and fold the section away.
  const [breakevenDraft, setBreakevenDraft] = useState<string | null>(null);
  /**
   * The ↺ for a set of settings: those that differ from his defaults (for this market), and putting them back. A
   * location card's on/off switch is left as it is: the reset is for the settings inside it.
   */
  const resetOf = (keys: readonly (keyof ArStrategyCfg)[]): ResetDefaults => {
    const off = keys.filter((k) => k !== 'locVersion' && !LOCATION_SWITCHES.has(k) && JSON.stringify(v[k]) !== JSON.stringify(defaults[k]));
    return { count: off.length, onReset: () => set(Object.fromEntries(off.map((k) => [k, defaults[k]])) as Partial<ArStrategyCfg>) };
  };
  const group = (id: GroupId) => ({
    reset: resetOf(GROUP_KEYS[id]),
    changed: GROUP_KEYS[id].filter(differs).length,
    changedLabel: baseline?.label ?? 'changed',
    open: !!open[id],
    onToggle: () => setOpen((o) => ({ ...o, [id]: !o[id] })),
  });
  // One technique inside a group, in its own box so where it starts and ends is plain to see.
  // A location source can be switched off from its heading (`toggle`): its settings then fold away behind `offNote`.
  const sub = (
    title: string,
    keys: (keyof ArStrategyCfg)[],
    children: React.ReactNode,
    toggle?: { on: boolean; onChange: (on: boolean) => void; offNote: string; tips?: { on: string; off: string }; showWhenOff?: boolean },
  ) => (
    <div className={`mb-2.5 mt-1 rounded-md border border-[#363a45] px-3 pb-1.5 pt-2 ${toggle && !toggle.on ? 'bg-transparent' : 'bg-[#1a1e2a]'}`}>
      <SubHead title={title} changed={keys.filter(differs).length} changedLabel={baseline?.label ?? 'changed'} toggle={toggle} reset={resetOf(keys)} />
      {toggle && !toggle.on ? <div className="pb-1 text-[11px] leading-snug text-[#787b86]">{toggle.offNote}</div> : null}
      {!toggle || toggle.on ? (
        children
      ) : toggle.showWhenOff ? (
        // switched off but still the frame of a level: its settings stay one click away, folded, so turning a level on
        // does not open the whole Fib card
        <details className="pb-1">
          <summary className="cursor-pointer select-none py-1 text-[12px] text-[#2962ff]">Frame settings</summary>
          {children}
        </details>
      ) : null}
    </div>
  );
  // "Only inside the Fib zone": one switch per location (his "location within location")
  const insideFibCheck = (key: InsideFibKey, what: string) => (
    <>
      <Check
        label="Only inside the Fib zone (premium / discount)"
        changed={changed(key)}
        checked={v[key] === true}
        onChange={(on) => set({ [key]: on })}
      />
      <div className="pb-1 text-[11px] leading-snug text-[#787b86]">
        {v[key] === true
          ? `On (his "location within location"): ${what} counts only while it lies inside a live Fib 0.705–0.886 zone of the same direction, a long one in the discount zone, a short one in the premium zone (the range and filters of the Fib zone card). Price must reach the level itself; the Fib zone closing past its 0.886 cancels it; the target is the Fib leg's end, his draw on liquidity. A level reached outside any Fib zone is marked and skipped.`
          : `Off: ${what} is a location on its own, with its own target, whether or not a Fib zone is around it.`}
      </div>
    </>
  );
  /** A location source on, nested in the Fib zone: the Fib card's range settings still decide something. */
  const fibFrameUsed =
    (v.gammaLocations && v.gamma === 'levels' && v.gammaInsideFib) ||
    (v.sessionLevels === 'on' && v.sessionInsideFib) ||
    (v.valueMigration === true && v.valueMigrationInsideFib) ||
    (v.valueStack === true && v.valueStackInsideFib) ||
    (!!v.ibLevels && v.ibInsideFib) ||
    (weeklyOn && v.weeklyInsideFib === true) ||
    (eqhOn && v.eqhInsideFib === true) ||
    (compositeOn && v.compositeInsideFib !== false);
  /** The location settings as saved before the nested model: Fib zones traded, every level on its own. */
  const legacyLocations = v.fibZones && !v.gammaInsideFib && !v.sessionInsideFib && !v.valueMigrationInsideFib && !v.valueStackInsideFib && !v.ibInsideFib;
  /** The two signs that the market has turned (`LocationTurnCfg`): the same controls in every location's card, each location with its own values. */
  const turnFilters = (source: LocationSource) => {
    const [used, share, vwap] = turnKeys(source);
    const select = (key: typeof used | typeof vwap, label: string) => (
      <label className="flex items-center justify-between gap-6 py-1.5 text-[13px] text-[#d1d4dc]">
        {label}
        <select value={v[key] ?? 'off'} onChange={(e) => set({ [key]: e.target.value as ValueBiasMode })} {...controlStyle(key, 'w-40')}>
          <option value="off">Off</option>
          <option value="tag">Label only</option>
          <option value="block">No trade</option>
        </select>
      </label>
    );
    return (
      <>
        {select(used, '4h trend mostly given back')}
        {(v[used] ?? 'off') !== 'off' && (
          <>
            <NumberField
              label="Counts from (share of the 4h move given back)"
              changed={changed(share)}
              value={v[share]}
              min={0.1}
              step={0.05}
              onChange={(n) => set({ [share]: Math.max(0.1, n) })}
            />
            <div className="pb-1 text-[11px] leading-snug text-[#787b86]">
              The 4h trend still points this way, but price has given back most of the move it was read from: a buy in a
              falling market, or a short in a rising one. For this location only. Ours, not from his videos.
            </div>
          </>
        )}
        {select(vwap, 'Wrong side of the day’s VWAP')}
        {(v[vwap] ?? 'off') !== 'off' && (
          <div className="pb-1 text-[11px] leading-snug text-[#787b86]">
            A buy confirmed below the day&apos;s volume-weighted average price, or a short confirmed above it. For this
            location only. Ours, not from his videos.
          </div>
        )}
      </>
    );
  };
  /** `valueWeeks`: one read for every location, so the same setting shows wherever value migration is used. */
  const weekRead = (
    <>
      <label className="flex items-center justify-between gap-6 py-1.5 text-[13px] text-[#d1d4dc]">
        How the weeks are read
        <select
          value={v.valueWeeks === 'run' ? 'run' : 'pair'}
          onChange={(e) => set({ valueWeeks: e.target.value as ArStrategyCfg['valueWeeks'] })}
          {...controlStyle('valueWeeks', 'w-40')}
        >
          <option value="pair">Newest two weeks</option>
          <option value="run">Run of three weeks</option>
        </select>
      </label>
      <div className="pb-1 text-[11px] leading-snug text-[#787b86]">
        {v.valueWeeks === 'run'
          ? 'When the newest two weeks overlap, the last three finished weeks decide: both edges of the value area lower each week is value down, both higher is value up, anything else sideways. On his charts of 8 and 22 November 2026 the weeks overlap and he still calls value lower. The three weeks and the both-edges test are ours: he reads them by eye. One setting for every location that uses value migration. Chart only.'
          : 'Default: the newest week against the one before it; any shared price is sideways.'}
      </div>
    </>
  );
  const zoneFilters = (
    outsideKey: 'requireOutsideValue' | 'gammaRequireOutside' | 'sessionRequireOutside' | 'valueMigrationRequireOutside' | 'valueStackRequireOutside' | null,
    stackKey: 'requireStack' | 'gammaRequireStack' | 'sessionRequireStack' | 'ibRequireStack' | 'valueMigrationRequireStack' | 'valueStackRequireStack',
    valueLabel: string,
    ratioKey: FillRatioKey,
    biasKey: ValueBiasKey | null,
    flipKey: ValueFlipKey,
  ) => (
    <>
        {biasKey && (
          <>
            <label className="flex items-center justify-between gap-6 py-1.5 text-[13px] text-[#d1d4dc]">
              Trades against value migration
              <select
                value={v[biasKey] ?? 'off'}
                onChange={(e) => set({ [biasKey]: e.target.value as ValueBiasMode })}
                {...controlStyle(biasKey, 'w-40')}
              >
                <option value="off">Off</option>
                <option value="tag">Tag only</option>
                <option value="block">No trade</option>
              </select>
            </label>
            {(v[biasKey] ?? 'off') !== 'off' && (
              <div className="pb-1 text-[11px] leading-snug text-[#787b86]">
                His higher-time-frame bias: before each session the weekly and the last two sessions&apos; value areas say
                whether value is stepping up, stepping down or sideways. A long from this location while value steps down,
                or a short while it steps up, is against value. Tag only marks each trade with or against value and changes
                nothing; No trade refuses the against ones (ours: he gives no such rule). Sideways value marks and blocks
                nothing. This location&apos;s own setting: the others keep theirs. Chart only.
              </div>
            )}
            {(v[biasKey] ?? 'off') !== 'off' && weekRead}
          </>
        )}
        {(!biasKey || (v[biasKey] ?? 'off') !== 'off') && (
          <>
            <Check
              label="Value read flips when today's value is back in prior value"
              changed={changed(flipKey)}
              checked={v[flipKey] === true}
              onChange={(on) => set({ [flipKey]: on })}
            />
            <div className="pb-1 text-[11px] leading-snug text-[#787b86]">
              {v[flipKey] === true
                ? `On. His words after a break higher: "we would realistically want to hold above prior value. In the event that we actually accept below prior value and we build value down here … then we may consolidate or we may even move lower." From 30 minutes into the session, once today's POC is back inside the previous session's value area (at or below its VAH after value stepped up, at or above its VAL after it stepped down), the read is sideways for the rest of the session${biasKey ? ', so this location is tagged and blocked by nothing' : ': no new zone, and a confirmed one is refused'}. Ours: the POC as built value, the previous session as prior value (his is a ceiling of several sessions), the 30 minutes, the value-down mirror${biasKey ? ', and using it on the bias: he says it of a location' : ''}.`
                : 'Off: the morning read holds all session.'}
            </div>
          </>
        )}
        {outsideKey && (
          <Check
            label={valueLabel}
            changed={changed(outsideKey)}
            checked={v[outsideKey]}
            onChange={(on) => set({ [outsideKey]: on })}
          />
        )}
        <Check
          label="Fill must be in a stacked-imbalance zone (estimated)"
          changed={changed(stackKey)}
          checked={v[stackKey]}
          onChange={(on) => set({ [stackKey]: on })}
        />
        {v[stackKey] && (
          <>
            <label className="flex items-center justify-between gap-6 py-1.5 text-[13px] text-[#d1d4dc]">
              Stacked imbalance ratio
              <select
                value={fillRatio(ratioKey)}
                onChange={(e) => set({ [ratioKey]: Number(e.target.value) })}
                {...controlStyle(ratioKey, 'w-40')}
              >
                <option value={3}>3× (ours, the AR trader&apos;s)</option>
                <option value={4}>4× (his 400 % filter)</option>
              </select>
            </label>
            <div className="pb-1 text-[11px] leading-snug text-[#787b86]">
              A row is imbalanced when one side is at least this × the other on the diagonal; 3 such rows in a row are a
              stack. This location&apos;s own ratio: the others keep theirs. A preset saved before this follows the
              continuation&apos;s ratio until you pick one here. Chart only: the AR auto trader always uses 3×. On the 35
              recorded sessions (30 Nov–4 Dec) 4× found 24% fewer stacks and the same trades.
            </div>
          </>
        )}
    </>
  );
  const time = (label: string, value: number, key: 'windowStart' | 'windowEnd' | 'flatAt') => (
    <label className="flex items-center justify-between gap-6 py-1.5 text-[13px] text-[#d1d4dc]">
      {label}
      <input
        type="time"
        value={toHhmm(value)}
        onChange={(e) => {
          const m = fromHhmm(e.target.value);
          if (m != null) set({ [key]: m });
        }}
        {...controlStyle(key, 'w-24')}
      />
    </label>
  );
  return (
    <>
      <div className="mb-2 text-[12px] leading-snug text-[#787b86]">
        Each candle is checked against his four steps (environment, location, path, confirmation). Confirmation is
        read from the footprint, as in his examples. Times are {market.clock} time
        {market.key === 'nse' ? ' (NSE: entries all session, 09:15–15:15)' : ' (entries 09:30–16:00 New York)'}; his own rule was only the first 90 minutes. Results
        are in points before costs.
      </div>
      <div className="mb-1 flex justify-end">
        <button
          type="button"
          onClick={() => setOpen(Object.fromEntries(GROUP_IDS.map((id) => [id, !allOpen])))}
          className="text-[12px] text-[#7ea4ff] hover:underline"
        >
          {allOpen ? 'Collapse all' : 'Expand all'}
        </button>
      </div>
      <Group title="Market (environment)" {...group('market')} summary={marketPlan}>
        {sub('Market read', ['envRule', 'mtfBias', 'sideways', 'edgeShare', 'gammaCounter', 'counterMove', 'counterMeasure', 'counterAnchor', 'counterRank', 'minVolume', 'ibRead'], <>
        <label className="flex items-center justify-between gap-6 py-1.5 text-[13px] text-[#d1d4dc]">
          Market read
          <select
            value={v.envRule}
            onChange={(e) => set({ envRule: e.target.value as ArStrategyCfg['envRule'] })}
            {...controlStyle('envRule', 'w-40')}
          >
            <option value="structure">Swings + last hour</option>
            <option value="efficiency">Efficiency (older)</option>
          </select>
        </label>
        <label className="flex items-center justify-between gap-6 py-1.5 text-[13px] text-[#d1d4dc]">
          Multi-timeframe bias
          <select
            value={mtfBiasMode(v)}
            onChange={(e) => set({ mtfBias: e.target.value as MtfBiasMode })}
            {...controlStyle('mtfBias', 'w-40')}
          >
            <option value="off">Off</option>
            <option value="tag">Tag only</option>
            <option value="block">No trade unless both agree</option>
          </select>
        </label>
        {mtfBiasMode(v) !== 'off' && (
          <div className="pb-1 text-[11px] leading-snug text-[#787b86]">
            His &quot;MTF Sentiment Pro&quot; (video pAtJqUhTb5g): seven timeframes vote bullish or bearish from EMA 21,
            on-balance volume, MACD, Bollinger middle, RSI 50, VWAP and price action, with his weights. Lower = 2 of
            5m / 15m / 30m; higher = 3 of 1h / 4h / day / week, otherwise bearish. He enters when lower and higher point
            the same way. The votes are on the Environment line of the checklist. Ours: each timeframe is read on its
            own closed candles, as he describes it. His published script runs most of it on the chart&apos;s candles
            instead, so its table will not always match. A timeframe with fewer than 34 closed candles has no vote; on
            NSE futures the week never has them, so longs need 1h, 4h and day all bullish. Applies to every location.
            Chart only.
          </div>
        )}
        <label className="flex items-center justify-between gap-6 py-1.5 text-[13px] text-[#d1d4dc]">
          Sideways market
          <select
            value={v.sideways}
            onChange={(e) => set({ sideways: e.target.value as ArStrategyCfg['sideways'] })}
            {...controlStyle('sideways', 'w-40')}
          >
            <option value="block">No trade</option>
            <option value="edges">Levels at the edge (ours)</option>
            <option value="warn">Warn only</option>
          </select>
        </label>
        {v.sideways === 'edges' && (
          <>
            <NumberField
              label="Edge of the range (share from each end, ours)"
              changed={changed('edgeShare')}
              value={v.edgeShare}
              min={0.05}
              step={0.05}
              onChange={(n) => set({ edgeShare: Math.min(0.5, Math.max(0.05, n)) })}
            />
            <div className="pb-1 text-[11px] leading-snug text-[#787b86]">
              His &quot;fade the extremes&quot; made a rule: while the market is sideways, a gamma or previous-session
              level is traded only at the edge of that range (the span between the latest swing low and swing high on
              the trend-read candles): a long in the lowest share of it, a short in the highest. Fib zones still need a
              trend. The share is ours.
            </div>
          </>
        )}
        <label className="flex items-center justify-between gap-6 py-1.5 text-[13px] text-[#d1d4dc]">
          Against the 4h trend
          <select
            value={v.gammaCounter}
            onChange={(e) => set({ gammaCounter: e.target.value as ArStrategyCfg['gammaCounter'] })}
            {...controlStyle('gammaCounter', 'w-40')}
          >
            <option value="block">No trade</option>
            <option value="extremes">At extremes (course)</option>
            <option value="warn">Any level</option>
          </select>
        </label>
        {v.gammaCounter === 'extremes' && (
          <>
            <label className="flex items-center justify-between gap-6 py-1.5 text-[13px] text-[#d1d4dc]">
          Extended move: compared with
              <select
            value={v.counterMeasure}
            onChange={(e) => set({ counterMeasure: e.target.value as ArStrategyCfg['counterMeasure'] })}
            {...controlStyle('counterMeasure', 'w-40')}
          >
                <option value="side">Usual move that way (now)</option>
                <option value="adr">Average daily range</option>
                <option value="rank">Rank among sessions</option>
              </select>
            </label>
        <label className="flex items-center justify-between gap-6 py-1.5 text-[13px] text-[#d1d4dc]">
          Extended move: measured from
          <select
            value={v.counterAnchor}
            onChange={(e) => set({ counterAnchor: e.target.value as ArStrategyCfg['counterAnchor'] })}
            {...controlStyle('counterAnchor', 'w-40')}
          >
            <option value="close">Previous close (now)</option>
            <option value="open">Today&apos;s open</option>
            <option value="extreme">Day&apos;s high / low</option>
          </select>
        </label>
            {v.counterMeasure === 'rank' ? (
              <NumberField
                label="Extended move: larger than (share of the last 40 sessions, ours)"
                changed={changed('counterRank')}
                value={v.counterRank}
                min={0.5}
                step={0.05}
                onChange={(n) => set({ counterRank: Math.min(0.99, Math.max(0.5, n)) })}
              />
            ) : (
              <NumberField
                label={v.counterMeasure === 'adr' ? 'Extended move (× the average daily range, ours)' : 'Extended move (× a normal day’s, ours)'}
                changed={changed('counterMove')}
                value={v.counterMove}
                min={0.1}
                step={0.1}
                onChange={(n) => set({ counterMove: Math.min(5, Math.max(0.1, n)) })}
              />
            )}
            <div className="pb-1 text-[11px] leading-snug text-[#787b86]">
              His reversal in a trend: only at a higher-timeframe extreme, after an extended move, with a clear failure
              (the footprint confirmation). Taken at the HVL (18 May: he shorted it against a bullish higher timeframe when
              buyers failed to reclaim it), or at a wall or previous-session high, low or value edge once the day has moved
              this much that way (28 Apr: he bought the put wall after a 470-point drop). Never at
              pPOC. Applies to gamma and previous-session levels; Fib zones always follow the trend. &quot;Usual move
              that way&quot; averages the drop (or rally) of the last 14 sessions, up days included, so it is about half
              a day&apos;s range: on 621 NQ sessions 40% dropped at least 1× it, and his 28 Apr drop was 3.2×. The
              other choices compare with the full daily range, or rank today among the last 40 sessions; the move can
              be measured from the previous close (counts the gap), today&apos;s open, or the day&apos;s own high or low.
            </div>
          </>
        )}
        <NumberField
          label="Low volume below (× usual, 0 = off)"
          changed={changed('minVolume')}
          value={v.minVolume}
          min={0}
          step={0.1}
          onChange={(n) => set({ minVolume: Math.min(3, n) })}
        />
        <div className="pb-1 text-[11px] leading-snug text-[#787b86]">
          His &quot;low participation&quot;: no trade when the last 30 minutes traded less than this × the usual volume
          for that time of day (median of the previous 20 days). The number is ours; he gives none. NSE futures compare
          only with days since the previous expiry, so it warns &quot;not checked&quot; for the first 5 days of a contract.
          At 1× it refuses every below-median half hour (35% of NQ&apos;s regular hours), which includes every candle the
          choppy rule below would refuse.
        </div>
        <Check
          label="Show the first hour's range next to the usual"
          changed={changed('ibRead')}
          checked={v.ibRead}
          onChange={(on) => set({ ibRead: on })}
        />
        <div className="pb-1 text-[11px] leading-snug text-[#787b86]">
          Words on the market line only; it refuses nothing. Dalton&apos;s initial balance: a narrow first hour is easily
          broken, a wide one tends to hold the day&apos;s range. Under 0.75× and over 1.25× the median of the last 20
          sessions are our cut-offs for those words.
        </div>
        </>)}
        {sub('Trend, sideways and chop', ['chopRule', 'compress', 'chopVolume', 'chopIndex', 'breakHolds', 'equalSwings', 'swing4hMult', 'structTf', 'sidewaysWhen', 'envWindow', 'envWindow4h'], <>
        {v.envRule === 'structure' ? (
          <>
            <label className="flex items-center justify-between gap-6 py-1.5 text-[13px] text-[#d1d4dc]">
              Choppy read
              <select
                value={v.chopRule}
                onChange={(e) => set({ chopRule: e.target.value as ArStrategyCfg['chopRule'] })}
                {...controlStyle('chopRule', 'w-40')}
              >
                <option value="hour">Last hour vs usual</option>
                <option value="index">Choppiness Index (outside)</option>
                <option value="day">Last day&apos;s range (older)</option>
              </select>
            </label>
            {v.chopRule === 'index' ? (
              <NumberField
                label="Choppy at Choppiness Index (last 14 candles)"
                hint="100 × log10(sum of the last 14 true ranges ÷ their high-low) ÷ log10(14): 100 = going nowhere, 0 = a straight line. 61.8 is the indicator's usual level, a convention and not a measured constant. Not from the course."
                changed={changed('chopIndex')}
                value={v.chopIndex}
                min={30}
                step={1}
                onChange={(n) => set({ chopIndex: Math.min(100, Math.max(30, n)) })}
              />
            ) : (
              <NumberField
                label={v.chopRule === 'hour' ? 'Choppy: range below (× usual for the hour)' : "Choppy below (× a normal day's range)"}
                changed={changed('compress')}
                value={v.compress}
                min={0}
                step={0.05}
                onChange={(n) => set({ compress: Math.min(1.5, n) })}
              />
            )}
            {v.chopRule === 'hour' ? (
              <NumberField
                label="Choppy: and volume below (× usual, 0 = range alone)"
                changed={changed('chopVolume')}
                value={v.chopVolume}
                min={0}
                step={0.1}
                onChange={(n) => set({ chopVolume: Math.min(3, n) })}
              />
            ) : null}
            <Check
              label="A close past a 4h swing holds until a new swing forms"
              changed={changed('breakHolds')}
              checked={v.breakHolds}
              onChange={(on) => set({ breakHolds: on })}
            />
            <NumberField
              label="Equal highs / lows within (× ATR, 0 = off)"
              changed={changed('equalSwings')}
              value={v.equalSwings}
              min={0}
              step={0.05}
              onChange={(n) => set({ equalSwings: Math.min(2, n) })}
            />
            <NumberField
              label="4h swing size (× 4h ATR, 0 = same as the Fib swing size)"
              hint="How far price must move away from a 4h high or low before it counts as a swing for the 4h trend. At 2× a pull-back bounce of about 1× ATR never counts, so a falling market can still read as up (TCS 10–16 Dec 2026). Our number; he never sizes a swing."
              changed={changed('swing4hMult')}
              value={v.swing4hMult ?? 0}
              min={0}
              step={0.25}
              onChange={(n) => set({ swing4hMult: Math.min(10, n) })}
            />
            <label className="flex items-center justify-between gap-6 py-1.5 text-[13px] text-[#d1d4dc]">
          Trend read on (candles)
              <select
            value={String(v.structTf > 0 ? v.structTf : 14400)}
            onChange={(e) => set({ structTf: Number(e.target.value) })}
            {...controlStyle('structTf', 'w-40')}
          >
                <option value="14400">4 hours (course)</option>
                <option value="7200">2 hours</option>
                <option value="4500">75 minutes</option>
                <option value="3600">1 hour</option>
              </select>
            </label>
            <div className="pb-1 text-[11px] leading-snug text-[#787b86]">
              The trend, the &quot;4h&quot; settings above and &quot;Against the 4h trend&quot; all follow these candles.
              4 hours is his, on a 23-hour NQ session (six candles a day). An NSE session holds one 4-hour candle and one
              of 2h15m, so the read there changes only at 09:20 and 13:15; 75 minutes cuts it into five equal candles.
              Anything but 4 hours is ours.
            </div>
            <div className="pb-1 text-[11px] leading-snug text-[#787b86]">
              Trending = higher highs and higher lows on 4-hour candles (or a close past the last swing), mirrored for
              down; overlapping swings = sideways (no trade by default; &quot;warn only&quot; allows a fade of the range&apos;s edge). Highs or lows closer than the
              &quot;equal&quot; setting are not a step, so they read sideways. Choppy = the last hour&apos;s range and
              volume are both small next to the usual for that hour of the day (median of the previous 20 days): no
              trade. These numbers are ours; he gives none. The 1h is shown but does not decide.
            </div>
          </>
        ) : (
          <>
        <label className="flex items-center justify-between gap-6 py-1.5 text-[13px] text-[#d1d4dc]">
          Sideways means
          <select
            value={v.sidewaysWhen}
            onChange={(e) => set({ sidewaysWhen: e.target.value as ArStrategyCfg['sidewaysWhen'] })}
            {...controlStyle('sidewaysWhen', 'w-40')}
          >
            <option value="both">1h and 4h both sideways</option>
            <option value="either">1h or 4h sideways (stricter)</option>
          </select>
        </label>
        <NumberField label="Market read: 1h candles" changed={changed('envWindow')} value={v.envWindow} min={4} onChange={(n) => set({ envWindow: Math.min(48, n) })} />
        <NumberField label="Market read: 4h candles" changed={changed('envWindow4h')} value={v.envWindow4h} min={3} onChange={(n) => set({ envWindow4h: Math.min(30, n) })} />
        <div className="pb-1 text-[11px] leading-snug text-[#787b86]">
          Trending, sideways or choppy is read on completed 1-hour and 4-hour candles, not on the pull-back itself.
          Choppy on either one is no trade.
        </div>
          </>
        )}
        </>)}
        {v.range === 'swing' && sub('Latest-swing trend', ['trendRule'], <>
        <label className="flex items-center justify-between gap-6 py-1.5 text-[13px] text-[#d1d4dc]">
          1h trend (latest-swing range)
          <select
            value={v.trendRule}
            onChange={(e) => set({ trendRule: e.target.value as ArStrategyCfg['trendRule'] })}
            {...controlStyle('trendRule', 'w-40')}
          >
            <option value="swings">Latest swings: up / down / unclear</option>
            <option value="break">Break of structure (never unclear)</option>
          </select>
        </label>
        <div className="pb-1 text-[11px] leading-snug text-[#787b86]">
          Up = higher high and higher low, down = lower high and lower low; anything else is unclear and takes no trade.
          A close through the latest swing makes it unclear until new swings confirm a direction.
        </div>
        </>)}
      </Group>
      <Group title="Location (where to trade)" {...group('location')} summary={locationPlan}>
        {noLocation && (
          <div className="mb-1 rounded border border-[#f23645]/50 bg-[#f23645]/10 px-2 py-1 text-[12px] text-[#f7a1a8]">
            Every location is off: no candle can be a place to trade, so the strategy takes no trades.
          </div>
        )}
        {sourceCount > 1 && (
          <div className="mb-2">
            <Check
              label="Run the locations side by side (test)"
              changed={changed('parallelZones')}
              checked={!!v.parallelZones}
              onChange={(on) => set({ parallelZones: on })}
            />
            <div className="pb-1 text-[11px] leading-snug text-[#787b86]">
              {v.parallelZones
                ? 'On: each location switched on below runs as its own setup, so a Fib zone that is waiting no longer hides a gamma or previous-session level. One trade at a time: the earlier entry wins. Chart only; the live trader runs one location at a time.'
                : 'Off (as the live trader): one location at a time, a Fib zone first, then a gamma or previous-session level. A Fib zone that is waiting hides the levels under it.'}
            </div>
            {v.parallelZones && (
              <>
                <Check
                  label="Allow overlapping / duplicate trades"
                  changed={changed('allowOverlap')}
                  checked={!!v.allowOverlap}
                  onChange={(on) => set({ allowOverlap: on })}
                />
                <div className="pb-1 text-[11px] leading-snug text-[#787b86]">
                  {v.allowOverlap
                    ? 'On: every location keeps its trades, even while another location\u2019s trade is open or on the same candle. When two locations find the same trade (a weekly level and a previous-session level a few points apart) it counts twice, so net and trade count are overstated. Chart only.'
                    : 'Off: one trade at a time. A setup that comes while another location\u2019s trade is open, or that is the same trade, is dropped and counted under Overlapped.'}
                </div>
              </>
            )}
          </div>
        )}
        {legacyLocations && (
          <div className="mb-2 rounded-md border border-[#363a45] px-3 py-2 text-[11px] leading-snug text-[#787b86]">
            These settings were saved before the nested location model: the Fib zone is traded by itself and every level
            is a location on its own, as before.{' '}
            <button
              type="button"
              className="text-[#7ea4ff] hover:underline"
              onClick={() => set({ fibZones: true, range: 'week', rangeAnchor: 'swing', fibValue: 'range', requireOutsideValue: true, gammaInsideFib: true, sessionInsideFib: true, valueMigrationInsideFib: true, valueStackInsideFib: true, ibInsideFib: true })}
            >
              Use his model: the Fib zone past value, and levels only inside it
            </button>
          </div>
        )}
        {sub('Fib zone (leg and band)', ['fibZones', 'range', 'legRule', 'rangeDays', 'rangeAnchor', 'legTrades', 'zone', 'swingMult', 'sessionLegs', 'requireOutsideValue', 'fibValue', 'requireStack', 'fibFillRatio', 'fibValueBias', 'fibValueFlip', ...turnKeys('fib')], <>
        <label className="flex items-center justify-between gap-6 py-1.5 text-[13px] text-[#d1d4dc]">
          Range (where the Fib is drawn)
          <select
            value={v.range}
            onChange={(e) => set({ range: e.target.value as ArStrategyCfg['range'] })}
            {...controlStyle('range', 'w-40')}
          >
            <option value="both">Week range + latest intraday swing</option>
            <option value="week">Week range only (his)</option>
            <option value="swing">Latest swing only</option>
          </select>
        </label>
        {v.range !== 'week' && (
          <label className="flex items-center justify-between gap-6 py-1.5 text-[13px] text-[#d1d4dc]">
            Intraday leg
            <select
              value={v.legRule}
              onChange={(e) => set({ legRule: e.target.value as ArStrategyCfg['legRule'] })}
              {...controlStyle('legRule', 'w-40')}
            >
              <option value="structure">Today&apos;s structure leg (pull-backs inside it don&apos;t replace it)</option>
              <option value="latest">Latest swing (older rule)</option>
            </select>
          </label>
        )}
        {v.range !== 'swing' ? (
          <>
            <NumberField label="Week range (days back)" changed={changed('rangeDays')} value={v.rangeDays} min={2} onChange={(n) => set({ rangeDays: Math.min(60, n) })} />
            <label className="flex items-center justify-between gap-6 py-1.5 text-[13px] text-[#d1d4dc]">
              Week range starts at
              <select
                value={v.rangeAnchor}
                onChange={(e) => set({ rangeAnchor: e.target.value as ArStrategyCfg['rangeAnchor'] })}
                {...controlStyle('rangeAnchor', 'w-40')}
              >
                <option value="swing">The swing high / low (his)</option>
                <option value="window">Exactly that many days back (older)</option>
              </select>
            </label>
            <NumberField label="Trades per week range" changed={changed('legTrades')} value={v.legTrades} min={1} onChange={(n) => set({ legTrades: Math.min(10, n) })} />
            <div className="pb-1 text-[11px] leading-snug text-[#787b86]">
              His &quot;most active range&quot;: the highest high and lowest low of the last week, drawn from the earlier one to
              the later one. It also sets the trend: high first = down (sell its premium), low first = up (buy its
              discount). A close past its 0.886 makes the trend unclear until a new high or low. While price sits in the
              zone the setup is watched again after each confirmation window, up to this many trades.
              {v.range === 'both' &&
                ' Both: the latest swing leg on the chart in the 4h trend\'s direction is watched too (with the structure read; none while the 4h is sideways), and whichever zone price reaches first is traded.'}
            </div>
          </>
        ) : null}
        <label className="flex items-center justify-between gap-6 py-1.5 text-[13px] text-[#d1d4dc]">
          Zone
          <select
            value={v.zone}
            onChange={(e) => set({ zone: e.target.value as ArStrategyCfg['zone'] })}
            {...controlStyle('zone', 'w-40')}
          >
            <option value="fib">0.705–0.886 (his rule)</option>
            <option value="decoder">Decoder box 0.62–0.81 (fitted)</option>
          </select>
        </label>
        {v.zone === 'decoder' ? (
          <div className="pb-1 text-[11px] leading-snug text-[#787b86]">
            A stand-in for his private &quot;dark pool decoder&quot;: fitted to boxes measured off his screen, not his
            formula. Two of his three filmed drags measure 0.61–0.62 / 0.75 / 0.81; one measures 0.55 / 0.70 / 0.78.
            A close past 0.81 cancels it.
          </div>
        ) : null}
        <NumberField label="Swing size (× ATR 14)" changed={changed('swingMult')} value={v.swingMult} min={0.5} onChange={(n) => set({ swingMult: Math.min(10, n) })} />
        <Check
          label="Swings start inside today's session (not across the overnight gap)"
          changed={changed('sessionLegs')}
          checked={v.sessionLegs}
          onChange={(on) => set({ sessionLegs: on })}
        />
        <label className="flex items-center justify-between gap-6 py-1.5 text-[13px] text-[#d1d4dc]">
          Value area (premium / discount)
          <select
            value={v.fibValue ?? 'range'}
            onChange={(e) => set({ fibValue: e.target.value as ArStrategyCfg['fibValue'] })}
            {...controlStyle('fibValue', 'w-40')}
          >
            <option value="range">Range to now, the part past value (his)</option>
            <option value="leg">The leg&apos;s own candles, whole zone (older)</option>
          </select>
        </label>
        <div className="pb-1 text-[11px] leading-snug text-[#787b86]">
          {(v.fibValue ?? 'range') === 'range'
            ? 'His: a fixed-range profile from the range\'s first swing, "extended to the right so that we can see all the volume from this existing range" (4m4ht 5:30), grown candle by candle. Discount is the part of 0.705–0.886 below its value area low, premium the part above its value area high: with "zone must sit outside the value area" on, the zone is reached only where price is in it and past value.'
            : 'Older: the value area of the leg\'s own candles, and the whole 0.705–0.886 must lie past it.'}
        </div>
        {zoneFilters('requireOutsideValue', 'requireStack', 'Zone must sit outside the value area', 'fibFillRatio', 'fibValueBias', 'fibValueFlip')}
        {turnFilters('fib')}
        </>, {
          on: v.fibZones,
          onChange: (on) => set({ fibZones: on }),
          showWhenOff: fibFrameUsed,
          offNote: fibFrameUsed
            ? 'Off: a Fib zone is not traded by itself (his default is on: the zone itself is a location, y11 28:19). It is still drawn and followed: it is the frame (premium / discount) for every location below set to "only inside the Fib zone", with the range, zone and filters set here, and the week range still sets the trend.'
            : 'Off: Fib zones are not traded. The week range and swings are still followed, so the week range still sets the trend.',
          tips: { on: 'On: a Fib zone is also traded by itself. Click to use it only as the frame for levels inside it', off: 'Off: click to also trade a Fib zone by itself' },
        })}
        {sub('Gamma levels', ['gammaInsideFib', 'gammaLocations', 'gammaScope', 'gammaBand', 'gammaFresh', 'gammaStack', 'gammaPlanHvl', 'gammaDeadShare', 'gammaRequireOutside', 'gammaRequireStack', 'gammaFillRatio', 'gammaValueBias', 'gammaValueFlip', ...turnKeys('gamma')], <>
        <label className="flex items-center justify-between gap-6 py-1.5 text-[13px] text-[#d1d4dc]">
          Gamma read from
          <select
            value={v.gammaScope}
            onChange={(e) => set({ gammaScope: e.target.value as ArStrategyCfg['gammaScope'] })}
            {...controlStyle('gammaScope', 'w-40')}
          >
            <option value="nearest">Nearest expiry (his screen: 0 DTE)</option>
            <option value="all">Every expiry recorded</option>
          </select>
        </label>
        {v.gammaBand != null ? (
          <NumberField
            label="Gamma level band (× ATR 14, ours)"
            changed={changed('gammaBand')}
            value={v.gammaBand}
            min={0.1}
            step={0.1}
            onChange={(n) => set({ gammaBand: Math.min(3, n) })}
          />
        ) : null}
        {v.gammaFresh != null ? (
          <>
            <NumberField
              label="Gamma snapshot max age (minutes, ours)"
              changed={changed('gammaFresh')}
              value={v.gammaFresh}
              min={5}
              step={5}
              onChange={(n) => set({ gammaFresh: Math.min(600, Math.round(n)) })}
            />
            <NumberField
              label="Stacked strike: labels needed"
              changed={changed('gammaStack')}
              value={v.gammaStack}
              min={2}
              step={1}
              onChange={(n) => set({ gammaStack: Math.min(8, Math.round(n)) })}
            />
            <NumberField
              label="Ignore dead strikes below (% of the busiest strike, 0 = off; ours)"
              hint="His rule: a gamma level with thin open interest or volume behind it is noise (video luMedeeFVug 12:14). He gives no number. Here a level is ignored, as a location and as a target, while its strike has less than this share of the busiest strike's open interest, or of its volume so far today. The day's two key levels are picked on open interest only, because volume has hardly started then. Gamma snapshots recorded before 22 Dec 2026 have no sizes, so nothing is ignored in them."
              changed={changed('gammaDeadShare')}
              value={Math.round((v.gammaDeadShare ?? 0) * 1000) / 10}
              min={0}
              step={5}
              onChange={(n) => set({ gammaDeadShare: Math.min(100, n) / 100 })}
            />
            <Check
              label="The gamma flip (HVL) is always one of the day's two key levels"
              hint="Off: the two levels are picked by most labels, then nearest to price; the flip has no labels, so it is almost never picked. On: the flip is one of the two and the other is picked as before. Test."
              changed={changed('gammaPlanHvl')}
              checked={v.gammaPlanHvl === true}
              onChange={(on) => set({ gammaPlanHvl: on })}
            />
          </>
        ) : null}
        <div className="pb-1 text-[11px] leading-snug text-[#787b86]">
          Uses recorded gamma snapshots (<code>pnpm bt:gex</code>; QQQ options scaled to NQ, NIFTY index options scaled to
          the future; Bitcoin, Ether and gold: Delta’s own options, recorded on AWS, past days rebuilt by <code>pnpm gex:delta</code>): each candle sees the newest one read before it closed. <b>His use (4-hour course 2:08–2:46 and the
          live trades):</b> gamma never triggers an entry. The target is the next gamma level: in positive gamma the first
          level on the way (take profit quickly; breakeven at the usual distance, as he gives no sooner one), in negative
          gamma the first major one (gamma flip, C1, P1, a stacked strike). <b>Levels as locations:</b> the gamma flip,
          C1, P1 and stacked strikes are places to trade on their own: a short if buyers fail there coming from below, a
          long if sellers fail coming from above, confirmed by the footprint, cancelled by a close through the band,
          target the next major level. The band, the snapshot age and which levels count in which regime are ours.
          Recording started 2026-11-14 (NQ) and 2026-11-25 (NIFTY), so older candles have no gamma. Delta’s options expire during the day (17:30 IST; gold 21:30): the day’s key levels are then picked again.
        </div>
        {insideFibCheck('gammaInsideFib', 'a gamma level (HVL, C1, P1, stacked strike)')}
        {zoneFilters('gammaRequireOutside', 'gammaRequireStack', 'Zone must sit outside the previous session’s value area', 'gammaFillRatio', 'gammaValueBias', 'gammaValueFlip')}
        {turnFilters('gamma')}
        </>, {
          on: v.gammaLocations,
          onChange: (on) => set({ gammaLocations: on }),
          offNote: 'Off as locations: the HVL, C1, P1 and stacked strikes are not traded. Gamma still sets the targets and the positive-gamma management, with the settings shown when this is on.',
        })}
        {sub('Previous-session levels (test)', ['sessionInsideFib', 'sessionLevels', 'sessionProfile', 'sessionLvn', 'sessionRequireOutside', 'sessionRequireStack', 'sessionFillRatio', 'sessionValueBias', 'sessionValueFlip', ...turnKeys('session')], <>
        <div className="pb-1 text-[11px] leading-snug text-[#787b86]">
          On: the previous session&apos;s high and low (PDH / PDL) and its VAH / POC / VAL are locations too, each a zone as
          wide as the gamma level band (ours).
        </div>
        <label className="flex items-center justify-between gap-6 py-1.5 text-[13px] text-[#d1d4dc]"
          title="Candles: each 5-minute candle's volume spread evenly over its range (the default, as before). Recorded ticks: the volume that really traded at each price, in 200 price rows; a session the ticks do not cover (under 70% of its candles) falls back to candles, and the level's name says which was used. PDH and PDL are the same either way.">
          <span>Value area (VAH / POC / VAL) from</span>
          <select
            value={v.sessionProfile ?? 'candles'}
            onChange={(e) => set({ sessionProfile: e.target.value as ArStrategyCfg['sessionProfile'] })}
            {...controlStyle('sessionProfile', 'w-40')}
          >
            <option value="candles">5-minute candles</option>
            <option value="ticks">Recorded ticks (exact)</option>
          </select>
        </label>
        <Check
          label="Also its low-volume nodes (LVN): thin areas of its profile (zones only, never a target)"
          changed={changed('sessionLvn')}
          checked={v.sessionLvn === true}
          onChange={(on) => set({ sessionLvn: on })}
        />
        {insideFibCheck('sessionInsideFib', "a previous session's level (PDH / PDL, VAH / POC / VAL)")}
        {zoneFilters('sessionRequireOutside', 'sessionRequireStack', 'Zone must sit outside the previous session’s value area', 'sessionFillRatio', 'sessionValueBias', 'sessionValueFlip')}
        {turnFilters('session')}
        </>, {
          on: v.sessionLevels === 'on',
          onChange: (on) => set({ sessionLevels: on ? 'on' : 'off' }),
          offNote: "Off (default): the previous session's high, low and value area (PDH / PDL, VAH / POC / VAL) are not locations.",
        })}
        {sub('Level failure (test)', ['levelFailure', 'levelFailureKey'], <>
        <div className="pb-1 text-[11px] leading-snug text-[#787b86]">
          His real NQ short (video KYzWjSurVqE 10:00–12:20): price fell to the weekly value-area high, buyers stepped in and
          went nowhere, sellers pushed below it: he shorted there, stop above the buyers&apos; failure. On: a gamma or
          previous-session level that price touched and then closed through is not just cancelled: the same band becomes a
          location for the other side, read by the footprint rule above. Chart only, the AR auto trader does not take
          it. The candles between the touch and the close through are the defence (ours: he gives no number).
        </div>
        <Check
          label="Only the key levels (no low-volume nodes) and only the first touch of each, in a session"
          changed={changed('levelFailureKey')}
          checked={v.levelFailureKey === true}
          onChange={(on) => set({ levelFailureKey: on })}
        />
        </>, {
          on: v.levelFailure === true,
          onChange: (on) => set({ levelFailure: on }),
          offNote: 'Off (default): a level price closed through is cancelled, as before.',
        })}
        {sub('Value migration (test)', ['valueMigrationInsideFib', 'valueMigration', 'valueWeeks', 'valueMigrationRequireOutside', 'valueMigrationRequireStack', 'valueMigrationFillRatio', 'valueMigrationFlip', ...turnKeys('value')], <>
        <div className="pb-1 text-[11px] leading-snug text-[#787b86]">
          His read: is value stepping up, stepping down or moving sideways? Taken before each session from the weekly
          value areas (the last four weeks and the week in progress) and the last two sessions&apos;. Value areas that
          share any price are overlapping (sideways), as on his chart. In his video this is a higher-time-frame bias
          and one level among those he stacks; he does not make it a location. Ours, so this is a test: value up makes
          the top of the previous session&apos;s value area (pVAH) a long location while price holds above it, value
          down makes the bottom (pVAL) a short location, sideways adds none. The zone width and target are those of a
          previous-session level; sessions decide the direction, the weeks when the sessions overlap. The read and the
          30-day composite profile are written on the Location line. His ceiling after a breakout is the stacked
          value-area location below.
        </div>
        {weekRead}
        {insideFibCheck('valueMigrationInsideFib', 'the value-migration edge (pVAH / pVAL)')}
        {zoneFilters('valueMigrationRequireOutside', 'valueMigrationRequireStack', 'Zone must sit outside the 30-day composite’s value area', 'valueMigrationFillRatio', null, 'valueMigrationFlip')}
        <div className="pb-1 text-[11px] leading-snug text-[#787b86]">
          These two switches are this location&apos;s own. &quot;Outside value&quot; reads the 30-day composite&apos;s
          value area (ours): the zone is the edge of the previous session&apos;s value area, so it always touches that one.
        </div>
        {turnFilters('value')}
        </>, {
          on: v.valueMigration === true,
          onChange: (on) => set({ valueMigration: on }),
          offNote: 'Off (default): value migration is not read and adds no location.',
        })}
        {sub('Stacked value-area highs (test)', ['valueStackSessions', 'valueStackLookback', 'valueStackSpread', 'valueStackMinBand', 'valueStackPrior', 'valueStackShort', 'valueStackInsideFib', 'valueStack', 'valueStackRequireOutside', 'valueStackRequireStack', 'valueStackFillRatio', 'valueStackValueBias', 'valueStackValueFlip', ...turnKeys('stack')], <>
        <div className="pb-1 text-[11px] leading-snug text-[#787b86]">
          His multi-session ceiling: the value-area highs of three sessions cluster around the same price (&quot;we
          created a ceiling here over multiple sessions&quot;). The location is the box from the lowest to the highest
          of those highs, as he draws it. It is a long location from the open when the session opens at or above the
          box&apos;s bottom (his 13 Aug trade was the opening candle), else once a candle closes there. Price in the box
          is the touch; the footprint must show sellers failing to push back below it. One candle closing below the box
          cancels it (ours: he says price must &quot;accept&quot; and build value below). The target is the monthly
          ceiling: the high of the last 30 days&apos; sessions (our reading), else the next previous-session
          level. With &quot;only inside the Fib zone&quot; on, the target is that zone&apos;s end instead; these two
          videos do not do that, so leave it off for his exact rule. He shows only the ceiling and longs; the settings
          below are ours, for testing.
        </div>
        <div className="pb-1 text-[11px] leading-snug text-[#787b86]">
          Ours: NSE has no overnight session, so his three profiles are three regular sessions: the last three, or,
          when the previous session moved up into the ceiling (closed at or above the box, his overnight session), the
          three before it. The highs cluster when they lie within a quarter of those sessions&apos; average value-area
          height (his box is about a ninth to a fifth of one). The read is written on the Location line every day.
        </div>
        <NumberField label="Sessions that must cluster (his: 3)" changed={changed('valueStackSessions')} value={v.valueStackSessions ?? 3} min={2} step={1} onChange={(n) => set({ valueStackSessions: Math.min(8, Math.max(2, Math.round(n))) })} />
        <NumberField label="Pick them from the last N sessions (0 = just the last ones)" changed={changed('valueStackLookback')} value={v.valueStackLookback ?? 0} min={0} step={1} onChange={(n) => set({ valueStackLookback: Math.min(20, Math.max(0, Math.round(n))) })} />
        <NumberField label="Clustered = highs within this share of a value area’s height (ours, 0.25)" changed={changed('valueStackSpread')} value={v.valueStackSpread ?? 0.25} min={0.05} step={0.05} onChange={(n) => set({ valueStackSpread: Math.min(2, Math.max(0.05, n)) })} />
        <NumberField label="Widen a thinner box to at least this % of the price (0 = his exact box)" changed={changed('valueStackMinBand')} value={v.valueStackMinBand ?? 0} min={0} step={0.05} onChange={(n) => set({ valueStackMinBand: Math.min(3, Math.max(0, n)) })} />
        <Check label="Also read the sessions before the previous one when it closed through their box" checked={v.valueStackPrior !== false} changed={changed('valueStackPrior')} onChange={(valueStackPrior) => set({ valueStackPrior })} hint="His stack is the three sessions before the overnight session that broke out; NSE has no overnight session, so the previous session stands in for it (ours)." />
        <Check label="Also trade clustered value-area lows: a short below a floor (our mirror)" checked={v.valueStackShort === true} changed={changed('valueStackShort')} onChange={(valueStackShort) => set({ valueStackShort })} hint="He shows only the ceiling and longs. Off by default." />
        {insideFibCheck('valueStackInsideFib', 'the stacked value-area box')}
        {zoneFilters('valueStackRequireOutside', 'valueStackRequireStack', 'Zone must sit outside the 30-day composite’s value area', 'valueStackFillRatio', 'valueStackValueBias', 'valueStackValueFlip')}
        {turnFilters('stack')}
        </>, {
          on: v.valueStack === true,
          onChange: (on) => set({ valueStack: on }),
          offNote: 'Off (default): stacked value-area highs and lows are not read and add no location.',
        })}
        {sub('Weekly value-area levels (test)', ['weeklyLevels', 'weeklyInsideFib', 'weeklyRequireOutside', 'weeklyRequireStack', 'weeklyFillRatio', ...turnKeys('weekly')], <>
        <div className="pb-1 text-[11px] leading-snug text-[#787b86]">
          His weekly profile (videos WEHgjZhg5bI 19:45–21:30 and KYzWjSurVqE 2:01–9:01): the week&apos;s value-area
          high, POC and low, marked before the open. In the course he stacks the weekly VAH inside premium with the call
          wall (&quot;location within location&quot;); in the DeepCharts video the weekly VAH is the one level he watches
          all day: hold above it and value keeps searching higher, fail there and price goes back into the value the week
          has built. Each level is a zone like a previous-session level: long when price is above it and sellers fail
          there, short when below it and buyers fail; a close through the band cancels it. With Level failure on, a
          weekly level closed through gives his short (buyers failed at the weekly VAH).
        </div>
        {weeklyOn && v.levelFailure !== true && (
          <div className="pb-1 text-[11px] leading-snug text-[#f7a600]">
            Level failure is off: the one weekly trade he shows (19 Nov, short after buyers failed at the weekly VAH) cannot
            be taken. Turn on the Level failure card for it.
          </div>
        )}
        <label className="flex items-center justify-between gap-6 py-1.5 text-[13px] text-[#d1d4dc]"
          title="Developing week: the profile of this week's finished sessions as it stood at the open (his DeepCharts profile is 'the profile for this week'). NQ: the week starts on Sunday evening, and at 09:30 New York the overnight session is included. On NSE's first session of the week, the last finished week. Last finished week: always the week before.">
          Which week
          <select
            value={weeklyMode(v) === 'last' ? 'last' : 'developing'}
            onChange={(e) => set({ weeklyLevels: e.target.value as WeeklyMode })}
            {...controlStyle('weeklyLevels', 'w-40')}
          >
            <option value="developing">Developing week (his)</option>
            <option value="last">Last finished week</option>
          </select>
        </label>
        <div className="pb-1 text-[11px] leading-snug text-[#787b86]">
          Ours: the band (the gamma level band × ATR), a finished week = 3 or more full sessions, the developing week on an
          NSE Monday = last week, the target (the next weekly level past the entry, else the next previous-session level,
          else today&apos;s high / low; he took about 1:1). Chart only, the AR auto trader does not read it.
        </div>
        {insideFibCheck('weeklyInsideFib', 'a weekly level (wVAH / wPOC / wVAL)')}
        {v.weeklyInsideFib === true && (
          <div className="pb-1 text-[11px] leading-snug text-[#787b86]">
            From his course (the weekly VAH stacked in premium). His 19 Nov trade had no Fib zone, so a failed weekly level
            (Level failure) counts without one.
          </div>
        )}
        <Check
          label="Zone must sit outside the 30-day composite’s value area"
          changed={changed('weeklyRequireOutside')}
          checked={v.weeklyRequireOutside === true}
          onChange={(on) => set({ weeklyRequireOutside: on })}
        />
        <Check
          label="Fill must be in a stacked-imbalance zone (estimated)"
          changed={changed('weeklyRequireStack')}
          checked={v.weeklyRequireStack === true}
          onChange={(on) => set({ weeklyRequireStack: on })}
        />
        {v.weeklyRequireStack === true && (
          <label className="flex items-center justify-between gap-6 py-1.5 text-[13px] text-[#d1d4dc]">
            Stacked imbalance ratio
            <select
              value={fillRatio('weeklyFillRatio')}
              onChange={(e) => set({ weeklyFillRatio: Number(e.target.value) })}
              {...controlStyle('weeklyFillRatio', 'w-40')}
            >
              <option value={3}>3× (ours, the AR trader&apos;s)</option>
              <option value={4}>4× (his 400 % filter)</option>
            </select>
          </label>
        )}
        {turnFilters('weekly')}
        </>, {
          on: weeklyOn,
          onChange: (on) => set({ weeklyLevels: on ? 'developing' : 'off' }),
          offNote: 'Off (default): the weekly value area is not a location (value migration still reads it as a bias when that is on).',
        })}
        {sub('Broken equal highs, retested (test)', ['equalHighs', 'eqhTrade', 'eqhInsideFib', 'eqhRequireOutside', 'eqhRequireStack', 'eqhFillRatio', ...turnKeys('eqh')], <>
        <div className="pb-1 text-[11px] leading-snug text-[#787b86]">
          His second absorption example (video k41nIqVZaTg 18:53–22:57, 15-minute chart): several highs stop at about the
          same price (&quot;equal highs that was acting as a resistance&quot;), price breaks through, then comes back down to
          that price. If sellers fail to push it back below, it is a long; the target is the high made since the break. His
          line runs along the tops of the candle bodies; wicks through it are not a break. Long only: he shows no broken
          equal lows.
        </div>
        <div className="pb-1 text-[11px] leading-snug text-[#787b86]">
          Ours: two highs are enough (his chart has four or five); equal = body tops within half of the average 15-minute candle range,
          with a pull-back of one such range between them; broken = a 15-minute close past that; both highs from today or
          the previous session; the zone is the gamma level band × ATR either side. A close through the band, or a
          15-minute close back below the highs, cancels it. Chart only, the AR auto trader does not read it.
        </div>
        <label className="flex items-center justify-between gap-6 py-1.5 text-[13px] text-[#d1d4dc]">
          How to trade it
          <select
            value={eqhTradeOf(v)}
            onChange={(e) => set({ eqhTrade: e.target.value as EqhTrade })}
            {...controlStyle('eqhTrade', 'w-40')}
          >
            <option value="k41n">His entry (k41n)</option>
            <option value="strategy">Like every location</option>
          </select>
        </label>
        <div className="pb-1 text-[11px] leading-snug text-[#787b86]">
          {eqhTradeOf(v) === 'k41n'
            ? 'His entry from the same example (19:19–22:57): a candle whose POC (busiest price) is at the level, wholly in the wick below the body and on the bid, the delta flipping from negative to positive on it or on the next candle (which closes green without breaking it), a buy limit at the top of that POC row, the stop below that candle, and the high made since the break as the target. No trade when that high is nearer than 1:2, and no breakeven, trailing or runner. It reads this chart’s candles: his is the 15-minute one, and he says the 3-minute gave the same entry. Ours: one footprint row for “just above the POC”, and the order rests until the flat time (the order-wait setting is not used).'
            : 'The order-flow rule, entry, target and stop set for every location.'}
        </div>
        {insideFibCheck('eqhInsideFib', 'a broken equal-highs level')}
        <Check
          label="Zone must sit outside the previous session’s value area"
          changed={changed('eqhRequireOutside')}
          checked={v.eqhRequireOutside === true}
          onChange={(on) => set({ eqhRequireOutside: on })}
        />
        <Check
          label="Fill must be in a stacked-imbalance zone (estimated)"
          changed={changed('eqhRequireStack')}
          checked={v.eqhRequireStack === true}
          onChange={(on) => set({ eqhRequireStack: on })}
        />
        {v.eqhRequireStack === true && (
          <label className="flex items-center justify-between gap-6 py-1.5 text-[13px] text-[#d1d4dc]">
            Stacked imbalance ratio
            <select
              value={fillRatio('eqhFillRatio')}
              onChange={(e) => set({ eqhFillRatio: Number(e.target.value) })}
              {...controlStyle('eqhFillRatio', 'w-40')}
            >
              <option value={3}>3× (ours, the AR trader&apos;s)</option>
              <option value={4}>4× (his 400 % filter)</option>
            </select>
          </label>
        )}
        {turnFilters('eqh')}
        </>, {
          on: eqhOn,
          onChange: (on) => set({ equalHighs: on }),
          offNote: 'Off (default): equal highs are not read and add no location.',
        })}
        {sub('30-day composite levels (test)', ['compositeLevels', 'compositePoc', 'compositeMeet', 'compositeInsideFib', 'compositeRequireOutside', 'compositeRequireStack', 'compositeFillRatio', ...turnKeys('composite')], <>
        <div className="pb-1 text-[11px] leading-snug text-[#787b86]">
          One volume profile over the last 30 calendar days; its value area is where 70% of the volume traded. In his course
          (video WEHgjZhg5bI 20:28–21:15) the composite is one of the finer levels he marks inside the premium or discount
          zone. He shows one entry at a composite edge: a short on 2 Sep where its value-area low met the value-area high of
          the session before (A9EfGw52UvI 4:06 and 13:12; the checkbox below). On 31 Jul the composite&apos;s value-area high
          was a place to be careful: he moved his stop up as a long got near it (GfyeI6OozqA 13:58).
        </div>
        <div className="pb-1 text-[11px] leading-snug text-[#787b86]">
          Ours: taking a trade at an edge on its own, the long from above (if sellers fail; he shows the short from below, if
          buyers fail), the band (the gamma level band × ATR), a close through the band cancelling it, only sessions finished before
          today, at least 10 of them, and the target of a level on its own (the nearer of the next composite level and the
          next previous-session level, else today&apos;s high / low). The Location line says how many sessions were used and
          when the chart holds less than 30 days. Chart only, the AR auto trader does not read it.
        </div>
        {insideFibCheck('compositeInsideFib', 'a composite level (cVAH / cVAL)')}
        <Check
          label="Only where an edge meets the previous session’s value edge (his 2 Sep example)"
          changed={changed('compositeMeet')}
          checked={compositeMeetOf(v) > 0}
          onChange={(on) => set({ compositeMeet: on ? COMPOSITE_MEET : 0 })}
          hint="The two edges make one zone, from the one to the other. Off (default): each edge counts on its own."
        />
        {compositeMeetOf(v) > 0 && (
          <NumberField label="Meets = within this share of the previous value area’s height (ours, 0.25)" changed={changed('compositeMeet')} value={compositeMeetOf(v)} min={0.05} step={0.05} onChange={(n) => set({ compositeMeet: Math.min(2, Math.max(0.05, n)) })} />
        )}
        <Check
          label="Also trade its POC (he uses it as context only)"
          changed={changed('compositePoc')}
          checked={v.compositePoc === true}
          onChange={(on) => set({ compositePoc: on })}
        />
        <Check
          label="Zone must sit outside the previous session’s value area"
          changed={changed('compositeRequireOutside')}
          checked={v.compositeRequireOutside === true}
          onChange={(on) => set({ compositeRequireOutside: on })}
        />
        <div className="pb-1 text-[11px] leading-snug text-[#787b86]">
          Ours. Not the composite&apos;s own value area: these levels are its edges, so every zone would be refused.
        </div>
        <Check
          label="Fill must be in a stacked-imbalance zone (estimated)"
          changed={changed('compositeRequireStack')}
          checked={v.compositeRequireStack === true}
          onChange={(on) => set({ compositeRequireStack: on })}
        />
        {v.compositeRequireStack === true && (
          <label className="flex items-center justify-between gap-6 py-1.5 text-[13px] text-[#d1d4dc]">
            Stacked imbalance ratio
            <select
              value={fillRatio('compositeFillRatio')}
              onChange={(e) => set({ compositeFillRatio: Number(e.target.value) })}
              {...controlStyle('compositeFillRatio', 'w-40')}
            >
              <option value={3}>3× (ours, the AR trader&apos;s)</option>
              <option value={4}>4× (his 400 % filter)</option>
            </select>
          </label>
        )}
        {turnFilters('composite')}
        </>, {
          on: compositeOn,
          onChange: (on) => set({ compositeLevels: on }),
          offNote: 'Off (default): the composite is not a location (value migration still shows it as context when that is on).',
        })}
        {sub('Asia, London and overnight levels (US, test)', ['usSessionLevels', ...turnKeys('us')], <>
        <div className="pb-1 text-[11px] leading-snug text-[#787b86]">
          For markets that trade around the clock, such as NQ. His list of levels (video gsRDKji_1yU 12:44): the highs and lows of
          the Asia, London and overnight sessions, and the value area (where 70% of the volume traded) of the overnight
          session and of the regular session before. Marked at 09:30 New York. On NSE this does nothing: it has no
          overnight session. On a US stock there is no Asia or London, and the overnight part is its pre-market, if the chart shows extended hours.
        </div>
        <div className="pb-1 text-[11px] leading-snug text-[#787b86]">
          Ours: the hours (read off his charts: Asia 20:00–00:00, London 02:00–05:00 New York), the band (the gamma level band
          × ATR), a close through the band cancelling the idea, and the target (the next of these or of the previous
          day&apos;s levels). The AR auto trader reads this only from a preset you make live with it on.
        </div>
        {turnFilters('us')}
        </>, {
          on: usOn,
          onChange: (on) => set({ usSessionLevels: on }),
          offNote: 'Off (default): these levels are not read and add no location.',
        })}
        {sub('Older highs and lows (test)', ['oldLevels', ...turnKeys('old')], <>
        <div className="pb-1 text-[11px] leading-snug text-[#787b86]">
          Before every week he marks the nearest highs and lows of the weekly, daily and 4-hour chart, as areas and targets (video 5BVfxjVlwvc 4:21).
          Here: the nearest one above and below the open on each of the three, if price has not traded through it since.
          Yesterday&apos;s own high and low are the previous-session levels.
        </div>
        <div className="pb-1 text-[11px] leading-snug text-[#787b86]">
          Ours: taking trades at them, marking them every day, one per side and chart, and what counts as a high, because he never says how large it must be. Weekly and daily: above the high of the
          candle before it. 4-hour: a swing of the strategy&apos;s own 4-hour structure. Also ours: the band, the cancel rule and
          the target, as for the levels above. A chart that loads only a few days (1- or 3-minute) has no weekly level. The
          AR auto trader reads this only from a preset you make live with it on.
        </div>
        {turnFilters('old')}
        </>, {
          on: oldOn,
          onChange: (on) => set({ oldLevels: on }),
          offNote: 'Off (default): no level older than the previous session is read.',
        })}
        {sub('Thin fair value gaps (test)', ['fvg', 'fvgRequireOutside', 'fvgRequireStack', 'fvgFillRatio', 'fvgTrade', ...turnKeys('fvg')], <>
        <div className="pb-1 text-[11px] leading-snug text-[#787b86]">
          His FVG video: a gap is three candles where candle one&apos;s wick and candle three&apos;s wick do not overlap,
          but only a &quot;thin&quot; one counts: the middle (displacement) candle moved so fast that part of it barely
          traded, an &quot;air pocket&quot; inside the gap; volume all the way through is &quot;displacement with
          acceptance&quot; and does not count. The 50% line matters only when it lines up with that thin part, so the
          location is the thin part itself: long when price comes back into it in an up gap (short in a down gap), the
          footprint confirms, and a candle closing through the gap&apos;s far edge cancels it. A touch counts only
          while the thin part is still thin: if price has already traded heavily there since the gap, there is nothing
          left to fix. A later return is still watched, on later days too, until the gap is closed through or filled. Only with the trend: never against it, whatever the gamma counter-trend setting says. The first gap printed after the range gets his attention first.
        </div>
        <div className="pb-1 text-[11px] leading-snug text-[#787b86]">
          Ours: the air-pocket test (rows that traded at most 10% of the candle&apos;s busiest row; at a touch the
          volume traded there since the gap is added and at least one row must still pass), the range = the opening
          range (first hour, his Asia range has no NSE match), the target (the move&apos;s high or low since the gap,
          else the next previous-session level). Needs recorded-tick footprints: a gap without one is not judged, and a
          candle without one that traded in the thin part ends it. Chart only.
        </div>
        <label className="flex items-center justify-between gap-6 py-1.5 text-[13px] text-[#d1d4dc]">
          Which gaps
          <select
            value={fvgMode(v) === 'all' ? 'all' : 'first'}
            onChange={(e) => set({ fvg: e.target.value as FvgMode })}
            {...controlStyle('fvg', 'w-40')}
          >
            <option value="first">First after the opening range</option>
            <option value="all">Every thin gap</option>
          </select>
        </label>
        <div className="pb-1 text-[11px] leading-snug text-[#787b86]">
          {fvgMode(v) === 'all'
            ? 'Every thin gap of the session is a location.'
            : 'Only the first gap, up or down, printed after the opening range, and only when it is thin (his indicator marks that one; using only it is ours).'}
        </div>
        <label className="flex items-center justify-between gap-6 py-1.5 text-[13px] text-[#d1d4dc]">
          How to trade it
          <select
            value={fvgTradeOf(v)}
            onChange={(e) => set({ fvgTrade: e.target.value as FvgTrade })}
            {...controlStyle('fvgTrade', 'w-40')}
          >
            <option value="strategy">Like every location</option>
            <option value="k41n">His FVG entry (k41n)</option>
          </select>
        </label>
        <div className="pb-1 text-[11px] leading-snug text-[#787b86]">
          {fvgTradeOf(v) === 'k41n'
            ? 'His absorption entry from the FVG example (k41nIqVZaTg 10:04–18:30): a candle whose POC is inside the gap, wholly in the wick below the body and on the bid (a long; mirrored for a short), the delta flipping from negative to positive on it or on the next candle (which closes green without breaking it), a limit at the top of that POC row that waits for the retest until the flat time (the order-wait setting is not used), the stop below that candle, a 1:2 target, and the stop to breakeven when, after the fill, buyers get absorbed in a gap left on the way down (overhead, for a long). Ours: one footprint row for his "one or two points", and ending the order at the flat time.'
            : 'The order-flow rule, entry, target and stop set for every location.'}
        </div>
        <Check
          label="Zone must sit outside the previous session’s value area"
          changed={changed('fvgRequireOutside')}
          checked={v.fvgRequireOutside === true}
          onChange={(on) => set({ fvgRequireOutside: on })}
        />
        <Check
          label="Fill must be in a stacked-imbalance zone (estimated)"
          changed={changed('fvgRequireStack')}
          checked={v.fvgRequireStack === true}
          onChange={(on) => set({ fvgRequireStack: on })}
        />
        {v.fvgRequireStack === true && (
          <label className="flex items-center justify-between gap-6 py-1.5 text-[13px] text-[#d1d4dc]">
            Stacked imbalance ratio
            <select
              value={fillRatio('fvgFillRatio')}
              onChange={(e) => set({ fvgFillRatio: Number(e.target.value) })}
              {...controlStyle('fvgFillRatio', 'w-40')}
            >
              <option value={3}>3× (ours, the AR trader&apos;s)</option>
              <option value={4}>4× (his 400 % filter)</option>
            </select>
          </label>
        )}
        {turnFilters('fvg')}
        </>, {
          on: fvgOn,
          onChange: (on) => set({ fvg: on ? 'first' : 'off' }),
          offNote: 'Off (default): fair value gaps are not read and add no location.',
        })}
        {sub('First-hour range (test)', ['ibInsideFib', 'ibLevels', 'ibMinutes', 'ibVwap', 'ibRequireStack', 'ibFillRatio', 'ibValueBias', 'ibValueFlip', ...turnKeys('ib')], <>
        <div className="pb-1 text-[11px] leading-snug text-[#787b86]">
          The first hour&apos;s high, low and middle (&quot;initial balance&quot;), from the levels-trading video. Failed
          auction: price breaks outside the range, the footprint shows it failing and a candle closes back inside; trade
          back to the middle. Continuation: the first hour trended (closed in its top or bottom third, ours) and price pulls
          back to the middle; trade on to the far edge. The footprint confirms both, and the 4h rules above apply.
        </div>
        <NumberField
          label="First hour (minutes from the open)"
          changed={changed('ibMinutes')}
          value={v.ibMinutes}
          min={15}
          step={15}
          onChange={(n) => set({ ibMinutes: Math.min(180, Math.max(15, Math.round(n))) })}
        />
        <Check
          label="Middle: session VWAP must be near it (her confluence)"
          changed={changed('ibVwap')}
          checked={v.ibVwap}
          onChange={(on) => set({ ibVwap: on })}
        />
        {insideFibCheck('ibInsideFib', "the first hour's high, low or middle")}
        {zoneFilters(null, 'ibRequireStack', '', 'ibFillRatio', 'ibValueBias', 'ibValueFlip')}
        {turnFilters('ib')}
        </>, {
          on: !!v.ibLevels,
          onChange: (on) => set({ ibLevels: on }),
          offNote: 'Off (default): the first hour\u2019s high, low and middle are not locations.',
        })}
      </Group>
      <Group title="Confirmation (footprint)" {...group('confirmation')} summary={confirmationPlan}>
        {sub('Footprint rule', ['flowRule', 'footprint', 'rangeShare', 'rangePast', 'rangeLeaves', 'rangeEffort', 'rangeWick', 'rangeLastPush', 'range2Share', 'range2Move', 'range2Entry', 'oneCandle', 'absorbVol', 'flipShare'], <>
        <label className="flex items-center justify-between gap-6 py-1.5 text-[13px] text-[#d1d4dc]">
          Rule
          <select
            value={v.flowRule}
            onChange={(e) => set({ flowRule: e.target.value as ArStrategyCfg['flowRule'] })}
            {...controlStyle('flowRule', 'w-40')}
          >
            <option value="tree">His decision tree: aggression fails, delta flips</option>
            <option value="range">Over stretches: selling into the low fails, buying after it wins (test)</option>
            <option value="range2">Over stretches v2: selling gets no result, buying gets one (test)</option>
            <option value="minute">On 1-minute candles: the push gets no result, the other side gets one (test)</option>
            <option value="video">One absorption candle (POC in the wick)</option>
            <option value="ours">Our thresholds</option>
          </select>
        </label>
        <label className="flex items-center justify-between gap-6 py-1.5 text-[13px] text-[#d1d4dc]">
          Footprint that confirms
          <select
            value={v.footprint ?? 'ticks'}
            onChange={(e) => set({ footprint: e.target.value as ArStrategyCfg['footprint'] })}
            {...controlStyle('footprint', 'w-40')}
          >
            <option value="ticks">Recorded ticks only</option>
            <option value="estimates">Also 1-minute estimates (exploration)</option>
          </select>
        </label>
        <Check label="Also confirm inside a single candle (test)" changed={changed('oneCandle')} checked={v.oneCandle === true} onChange={(on) => set({ oneCandle: on })} />
        {v.oneCandle === true && (
          <div className="pb-1 text-[11px] leading-snug text-[#787b86]">
            His 13 Aug trade: the opening candle pushed down, sellers were aggressive at its low, and the same candle
            flipped up on buying. For a long the candle must make the low since the touch, have net selling in the
            lowest third of its range with that third below its open, and close green with its whole delta positive
            (mirror for shorts). The third is ours. It works at every location, on top of the rule above, and enters
            after the candle closes; he entered while it was still forming.
          </div>
        )}
        {v.flowRule === 'range' && (
          <>
            <NumberField
              label="Buying after the low (% of the selling into it)"
              changed={changed('rangeShare')}
              value={Math.round((v.rangeShare ?? 0.25) * 100)}
              min={0}
              onChange={(n) => set({ rangeShare: Math.min(500, n) / 100 })}
            />
            <Check label="Also close above the low candle's high" changed={changed('rangePast')} checked={v.rangePast ?? false} onChange={(on) => set({ rangePast: on })} />
            <Check label="Also close up and out of the zone" changed={changed('rangeLeaves')} checked={v.rangeLeaves === true} onChange={(on) => set({ rangeLeaves: on })} />
            <Check label="Only after a hard push" changed={changed('rangeEffort')} checked={v.rangeEffort === true} onChange={(on) => set({ rangeEffort: on })} />
            {v.rangeEffort === true && (
              <div className="pb-1 text-[11px] leading-snug text-[#787b86]">
                The candles of the failed push trade at least {r1(v.absorbVol)}× the usual volume on average, and at least{' '}
                {Math.round(v.flipShare * 100)}% of it is net selling. Our numbers: he asks for effort, without one. They are the
                same two as in the rule &quot;Our thresholds&quot;; choose that rule to change them.
              </div>
            )}
            <Check label="Read the selling in the lower wicks" changed={changed('rangeWick')} checked={v.rangeWick === true} onChange={(on) => set({ rangeWick: on })} />
            <Check label="Judge only the latest push" changed={changed('rangeLastPush')} checked={v.rangeLastPush === true} onChange={(on) => set({ rangeLastPush: on })} />
            {v.rangeLastPush === true && (
              <div className="pb-1 text-[11px] leading-snug text-[#787b86]">
                When a whole candle stayed outside the zone and price then came back, the count starts again there. The stop
                stays past the lowest low since the first touch.
              </div>
            )}
            <div className="pb-1 text-[11px] leading-snug text-[#787b86]">
              Test rule, chart only: the AR auto trader keeps his decision tree. Absorption = the selling summed from the
              touch to the low; the shift = the buying summed from the candle after the low (mirror for shorts). Tested
              2026-12-02 on 21 recorded-tick sessions: 25% was best, on ~9 trades.
            </div>
          </>
        )}
        {v.flowRule === 'range2' && (
          <>
            <NumberField
              label="Absorbed selling moved price at most (× ATR 14)"
              changed={changed('range2Move')}
              value={v.range2Move ?? 0.5}
              min={0}
              step={0.1}
              onChange={(n) => set({ range2Move: Math.min(5, n) })}
            />
            <NumberField
              label="Buying after the low (% of the absorbed selling)"
              changed={changed('range2Share')}
              value={Math.round((v.range2Share ?? 0.25) * 100)}
              min={0}
              onChange={(n) => set({ range2Share: Math.min(500, n) / 100 })}
            />
            <label className="flex items-center justify-between gap-6 py-1.5 text-[13px] text-[#d1d4dc]">
              Entry
              <select
                value={v.range2Entry ?? 'entry'}
                onChange={(e) => set({ range2Entry: e.target.value as ArStrategyCfg['range2Entry'] })}
                {...controlStyle('range2Entry', 'w-40')}
              >
                <option value="entry">As the Entry setting says</option>
                <option value="level">Limit at the low candle&apos;s high (pull-back)</option>
              </select>
            </label>
            <div className="pb-1 text-[11px] leading-snug text-[#787b86]">
              Test rule, chart only: the AR auto trader keeps his decision tree. His two conditions (video 17:36–22:04)
              with the result measured. Absorption = the selling in the candles ending at the low, over which price
              closed no more than this many ATR lower; selling on the way down that did move price is not counted. The
              shift = the buying summed after the low, on a candle that closes green and above the low candle&apos;s
              high (mirror for shorts). Both numbers are ours, not his.
            </div>
          </>
        )}
        {v.flowRule === 'minute' && (
          <>
            <NumberField
              label="Absorbed selling moved price at most (× 1-minute ATR 14)"
              changed={changed('range2Move')}
              value={v.range2Move ?? 0.5}
              min={0}
              step={0.1}
              onChange={(n) => set({ range2Move: Math.min(5, n) })}
            />
            <NumberField
              label="Buying after the low (% of the absorbed selling)"
              changed={changed('range2Share')}
              value={Math.round((v.range2Share ?? 0.25) * 100)}
              min={0}
              onChange={(n) => set({ range2Share: Math.min(500, n) / 100 })}
            />
            <div className="pb-1 text-[11px] leading-snug text-[#787b86]">
              Test rule, chart only: the AR auto trader keeps his decision tree. The two steps of &ldquo;Over stretches
              v2&rdquo; read on 1-minute candles, as in his entry video (CG5Lf8MGjt0): selling at the level gets nowhere,
              then a later minute closes green and above the low minute&apos;s high (mirror for shorts). Both can happen
              inside one 5-minute candle. The trade is still decided when the chart&apos;s candle closes, and only if the
              turn still stands then; he enters on the minute. Recorded ticks only. Both numbers are ours, not his.
            </div>
          </>
        )}
        {v.flowRule === 'ours' && (
          <>
        <NumberField
          label="Absorption volume (× usual)"
          changed={changed('absorbVol')}
          value={v.absorbVol}
          min={0}
          onChange={(n) => set({ absorbVol: Math.min(10, n) })}
        />
        <NumberField
          label="Delta flip (% of volume)"
          changed={changed('flipShare')}
          value={Math.round(v.flipShare * 100)}
          min={0}
          onChange={(n) => set({ flipShare: Math.min(100, n) / 100 })}
        />
          </>
        )}
        <div className="pb-1 text-[11px] leading-snug text-[#787b86]">
          Reads the footprint: real volume only where ticks were recorded (the Mac recorder, or the AR auto trader&apos;s
          own feed for the futures it trades); elsewhere it is estimated from 1-minute bars, where the delta mostly
          repeats the candle&apos;s colour. By default only recorded ticks confirm, so symbols nobody records (NQ, most
          stocks) take no trades. &quot;Also 1-minute estimates&quot; lets estimates confirm for exploration; those trades
          are marked est. The AR auto trader always uses recorded ticks only. This setting has no date range of its own:
          it covers the candles the chart has loaded (1-minute: last 7 days, 5-minute and above: last 60 days).
          Compare → Recorded futures always uses recorded ticks, and has a calendar to pick its dates.
        </div>
        </>)}
        {sub('Timing', ['confirmWithin'], <>
        <NumberField
          label="Confirm within (candles of the touch)"
          changed={changed('confirmWithin')}
          value={v.confirmWithin}
          min={1}
          onChange={(n) => set({ confirmWithin: Math.min(50, n) })}
        />
        </>)}
      </Group>
      <Group title="Continuation entry (test)" {...group('continuation')} summary={continuationPlan}>
        {sub('Turn on', ['continuation'], <>
        <label className="flex items-center justify-between gap-6 py-1.5 text-[13px] text-[#d1d4dc]">
          Use it
          <select
            value={v.continuation ?? 'off'}
            onChange={(e) => set({ continuation: e.target.value as ArStrategyCfg['continuation'] })}
            {...controlStyle('continuation', 'w-40')}
          >
            <option value="off">Off</option>
            <option value="also">Also: stack retest when the reversal does not confirm</option>
            <option value="only">Only the stack retest</option>
          </select>
        </label>
        </>)}
        {(v.continuation ?? 'off') !== 'off' && sub('Signal and retest', ['contSignal', 'contBigX', 'contRows', 'contClose', 'contWithin', 'contEntry', 'contHold'], <>
            <label className="flex items-center justify-between gap-6 py-1.5 text-[13px] text-[#d1d4dc]">
              Aggression to retest
              <select
                value={v.contSignal ?? 'stack'}
                onChange={(e) => set({ contSignal: e.target.value as ArStrategyCfg['contSignal'] })}
                {...controlStyle('contSignal', 'w-40')}
              >
                <option value="stack">Stacked imbalance</option>
                <option value="bigTrade">Big trade (sampled feed)</option>
                <option value="either">Either: stack, else big trade</option>
              </select>
            </label>
            {(v.contSignal ?? 'stack') !== 'stack' && (
              <NumberField
                label="Big trade: × the usual 1-second volume"
                changed={changed('contBigX')}
                value={v.contBigX ?? 20}
                min={2}
                onChange={(n) => set({ contBigX: Math.min(500, Math.max(2, n)) })}
              />
            )}
            <NumberField label="Stack rows (at least)" changed={changed('contRows')} value={v.contRows ?? 3} min={3} onChange={(n) => set({ contRows: Math.min(12, Math.max(3, n)) })} />
            <NumberField
              label="Stack candle closes in its top (% of range)"
              changed={changed('contClose')}
              value={Math.round((1 - (v.contClose ?? 0.7)) * 100)}
              min={5}
              onChange={(n) => set({ contClose: 1 - Math.min(95, Math.max(5, n)) / 100 })}
            />
            <NumberField label="Retest within (candles)" changed={changed('contWithin')} value={v.contWithin ?? 1} min={1} onChange={(n) => set({ contWithin: Math.min(6, Math.max(1, n)) })} />
            <label className="flex items-center justify-between gap-6 py-1.5 text-[13px] text-[#d1d4dc]">
              Continuation entry at
              <select
                value={v.contEntry ?? 'close'}
                onChange={(e) => set({ contEntry: e.target.value as ArStrategyCfg['contEntry'] })}
                {...controlStyle('contEntry', 'w-40')}
              >
                <option value="close">The retest candle’s close</option>
                <option value="stack">A limit at the stack’s edge</option>
              </select>
            </label>
            <label className="flex items-center justify-between gap-6 py-1.5 text-[13px] text-[#d1d4dc]">
              Retest must hold
              <select
                value={v.contHold ?? 'stack'}
                onChange={(e) => set({ contHold: e.target.value as ArStrategyCfg['contHold'] })}
                {...controlStyle('contHold', 'w-40')}
              >
                <option value="stack">The stack (his rule)</option>
                <option value="candle">The stack candle’s low/high (looser)</option>
              </select>
            </label>
            <div className="pb-1 text-[11px] leading-snug text-[#787b86]">
              Test rule, chart only: the AR auto trader never uses it. Creamer’s stacked-imbalance continuation, inside the
              same environment, location and path: a candle at the zone with a stack in its body closes strongly our way;
              the next candle pulls back into the stack, holds, and flips back. Stop past the stack candle. The row and close
              thresholds are ours.
            </div>
          </>)}
        {(v.continuation ?? 'off') !== 'off' && (v.contSignal ?? 'stack') !== 'bigTrade' && sub('Stacked imbalance', ['stackRatio'], <>
            <label className="flex items-center justify-between gap-6 py-1.5 text-[13px] text-[#d1d4dc]">
              Stacked imbalance ratio
              <select
                value={v.stackRatio ?? 3}
                onChange={(e) => set({ stackRatio: Number(e.target.value) })}
                {...controlStyle('stackRatio', 'w-40')}
              >
                <option value={3}>3× (ours, the AR trader&apos;s)</option>
                <option value={4}>4× (his 400 % filter)</option>
              </select>
            </label>
            <div className="pb-1 text-[11px] leading-snug text-[#787b86]">
              A row is imbalanced when one side is at least this × the other on the diagonal; 3 such rows in a row are a
              stack. This is the continuation&apos;s ratio, and what a location follows until it has its own (under each
              location). Chart only: the AR auto trader always uses 3×. On the 35 recorded sessions (30 Nov–4 Dec) 4×
              found 24% fewer stacks and the same trades.
            </div>
          </>)}
      </Group>
      <Group title="Entry and stop" {...group('entry')} summary={entryPlan}>
        {sub('Entry', ['entry', 'entryWait'], <>
        <label className="flex items-center justify-between gap-6 py-1.5 text-[13px] text-[#d1d4dc]">
          Entry
          <select
            value={v.entry}
            onChange={(e) => set({ entry: e.target.value as ArStrategyCfg['entry'] })}
            {...controlStyle('entry', 'w-40')}
          >
            <option value="pullback">Pull-back to mid-candle</option>
            <option value="lvn">Pull-back to the candle&apos;s LVN (his)</option>
            <option value="close">At the confirmation close</option>
          </select>
        </label>
        {v.entry !== 'close' ? (
          <NumberField label="Order waits (candles)" changed={changed('entryWait')} value={v.entryWait} min={1} onChange={(n) => set({ entryWait: Math.min(20, n) })} />
        ) : null}
        </>)}
        {sub('Stop and reward', ['stopBuffer', 'minRR', 'gammaNearLevel'], <>
        <NumberField label="Stop buffer (× ATR 14)" changed={changed('stopBuffer')} value={v.stopBuffer} min={0} onChange={(n) => set({ stopBuffer: Math.min(2, n) })} />
        <NumberField label="Min reward ÷ risk" changed={changed('minRR')} value={v.minRR} min={0} onChange={(n) => set({ minRR: Math.min(10, n) })} />
        <label className="flex items-center justify-between gap-6 py-1.5 text-[13px] text-[#d1d4dc]">
          <HintLabel
            label="Gamma level too close to pay that"
            hint="A gamma level just past the entry, nearer than the minimum reward. Skip it: aim at the next level that pays the minimum, else at the zone's own target. Refuse the trade: the near level is the target, so the reward check cancels the setup, even with a fixed-R target. Both are ours; he gives no rule for it."
          />
          <select
            value={v.gammaNearLevel}
            onChange={(e) => set({ gammaNearLevel: e.target.value as ArStrategyCfg['gammaNearLevel'] })}
            {...controlStyle('gammaNearLevel', 'w-40')}
          >
            <option value="skip">Skip the level</option>
            <option value="refuse">Refuse the trade</option>
          </select>
        </label>
        </>)}
      </Group>
      <Group title="Exits (breakeven, trail, target)" {...group('exits')} summary={exitPlan}>
        {sub('Breakeven', ['breakeven', 'breakevenUnit', 'breakevenRule', 'breakevenCosts', 'breakevenExtraR'], <>
        <label className="flex items-center justify-between gap-6 py-1.5 text-[13px] text-[#d1d4dc]">
          <HintLabel
            label="Breakeven when"
            hint="Distance: once a completed candle has gone that far past the entry. Previous candle (test): once a completed candle breaks the previous candle's high (long) / low (short). Either way the stop moves from the next candle."
          />
          <select
            value={v.breakevenRule ?? 'distance'}
            onChange={(e) => set({ breakevenRule: e.target.value as ArStrategyCfg['breakevenRule'] })}
            {...controlStyle('breakevenRule', 'w-48')}
          >
            <option value="distance">Price goes a distance</option>
            <option value="prevCandle">A candle breaks the previous one (test)</option>
          </select>
        </label>
        {(v.breakevenRule ?? 'distance') === 'distance' && (
        <label className="flex items-center justify-between gap-6 py-1.5 text-[13px] text-[#d1d4dc]">
          <HintLabel label="Distance" hint="How far past the entry a completed candle must go. R = multiples of the trade's risk (entry to stop), so it means the same on every stock; points are his unit on index futures (+25)." />
          <span className="flex items-center gap-1">
            <input
              type="number"
              min={0}
              step={v.breakevenUnit === 'R' ? 0.1 : 1}
              value={breakevenDraft ?? v.breakeven}
              onChange={(e) => {
                setBreakevenDraft(e.target.value);
                const n = Number(e.target.value);
                // 0 / empty is never saved from here: the switch turns breakeven off
                if (Number.isFinite(n) && n > 0) set({ breakeven: n });
              }}
              onBlur={() => setBreakevenDraft(null)}
              {...controlStyle('breakeven', 'w-20')}
            />
            <select
              value={v.breakevenUnit}
              onChange={(e) => set({ breakevenUnit: e.target.value as ArStrategyCfg['breakevenUnit'] })}
              {...controlStyle('breakevenUnit', 'w-20')}
            >
              <option value="points">points</option>
              <option value="R">R</option>
            </select>
          </span>
        </label>
        )}
        <Check
          label="Cover charges"
          hint="The breakeven stop goes to entry ± the round trip's brokerage, taxes and fees (Strategy Tester costs), so a breakeven exit nets about ₹0 instead of losing the charges."
          changed={changed('breakevenCosts')}
          checked={v.breakevenCosts ?? false}
          onChange={(breakevenCosts) => set({ breakevenCosts })}
        />
        <NumberField
          label="Profit cushion (R, test)"
          hint="On top of the charges: the breakeven stop goes this many R past the entry, so a breakeven exit keeps a small profit. 0 = none."
          changed={changed('breakevenExtraR')}
          value={v.breakevenExtraR ?? 0}
          min={0}
          step={0.1}
          onChange={(n) => set({ breakevenExtraR: Math.min(2, n) })}
        />
        <div className="pb-1 text-[11px] leading-snug text-[#787b86]">
          His live trades: breakeven at +25 points, then trail behind each 5-minute candle. NSE default 0.6 R, since 25
          points means very different things per stock.
        </div>
        </>, {
          on: beOn,
          onChange: (on) => {
            if (on) {
              set(lastBreakeven.breakeven > 0 ? lastBreakeven : { breakeven: defaults.breakeven, breakevenUnit: defaults.breakevenUnit });
            } else {
              setLastBreakeven({ breakeven: v.breakeven, breakevenUnit: v.breakevenUnit });
              set({ breakeven: 0 });
            }
          },
          tips: { on: 'On: click to turn breakeven off', off: 'Off: click to turn breakeven on' },
          offNote: v.trail === 'off'
            ? 'Off: the stop stays where it was placed until the stop or the target is hit (or the flat time).'
            : 'Off: no move to breakeven; the trailing stop starts from the first candle after the fill.',
        })}
        {sub('Trailing stop (until the target)', ['trail'], <>
        <label className="flex items-center justify-between gap-6 py-1.5 text-[13px] text-[#d1d4dc]">
          <HintLabel
            label="Trail"
            hint={`Behind each candle (his): the stop follows just past each completed candle's low (long) / high (short). 15-min POC: past the last 15-minute candle's highest-volume price. ${beOn ? 'Starts once breakeven is reached.' : 'Starts from the first candle after the fill (breakeven is off).'}`}
          />
          <select
            value={v.trail === 'off' ? lastTrail : v.trail}
            onChange={(e) => set({ trail: e.target.value as ArStrategyCfg['trail'] })}
            {...controlStyle('trail', 'w-40')}
          >
            <option value="candle">Behind each candle (his)</option>
            <option value="poc15">Past the last 15-min POC</option>
          </select>
        </label>
        </>, {
          on: v.trail !== 'off',
          onChange: (on) => {
            if (on) set({ trail: lastTrail });
            else {
              setLastTrail(v.trail === 'off' ? lastTrail : v.trail);
              set({ trail: 'off' });
            }
          },
          tips: { on: 'On: click to turn the trailing stop off', off: 'Off: click to turn the trailing stop on' },
          offNote: beOn
            ? 'Off: after breakeven the stop stays at breakeven until the target or the flat time.'
            : stationsOn && !nearOn
              ? 'Off: the stop moves only at the levels on the way (below).'
              : 'Off: the stop never moves; the trade ends at the stop, the target or the flat time.',
        })}
        {sub('Levels on the way to the target', ['stations'], <>
        <Check
          label="Move the stop at levels on the way"
          hint="His way with a far target: he keeps it, and when price takes a level on the way he moves the stop to the open of the running 5-minute candle (GfyeI6OozqA 8:43, 31 July 2026). Here the chart's candle is used. Levels: today's high or low at the entry signal, yesterday's levels, the weekly levels and the gamma levels, where those are switched on, from 1 R away (1 R = the distance from the entry to the stop) up to the target. If the candle already opened past the level, the stop goes to the level. The stop only ever gets closer. Which levels count, the 1 R and doing it at every level are ours. FVG trades taken his way keep their own stop. Test."
          changed={changed('stations')}
          checked={stationsOn}
          onChange={(on) => set({ stations: on ? 'all' : 'off' })}
        />
        {/* in the warning colour, which stays on screen when "Explain each setting" is off */}
        {stationsOn ? (
          <div className="pb-1 text-[11px] leading-snug text-[#f7a600]">
            {nearOn
              ? 'No effect while the target is the nearest level: there is no level left on the way to it.'
              : `The same setups are used and the target stays; only the stop moves.${v.stations === 'positive' ? ' Only in positive gamma.' : ''} Chart and replay only: a preset with this cannot go live.`}
          </div>
        ) : null}
        </>)}
        {sub('Target', ['targetR', 'nearTarget'], <>
        <NumberField
          label="Fixed target (R, 0 = next level)"
          hint="0 = aim at the next level (his). Above 0 = exit at that many R from the entry instead. Setups are still filtered by Min reward ÷ risk against the level target, so the same setups are taken. Test."
          changed={changed('targetR')}
          value={v.targetR ?? 0}
          min={0}
          step={0.5}
          onChange={(n) => set({ targetR: Math.min(10, n) })}
        />
        <Check
          label="Aim at the nearest level instead"
          hint="The target becomes the closest level in the trade's direction that is at least 1 R away (1 R = the distance from the entry to the stop). It looks at today's high or low so far, yesterday's levels, the weekly levels, the gamma levels and the setup's own target, where those are switched on. Which levels count is ours; the 1 R is his. FVG and equal-highs trades taken his way keep their own target. Test."
          changed={changed('nearTarget')}
          checked={nearOn}
          onChange={(on) => set({ nearTarget: on ? 'exit' : 'off' })}
        />
        {nearOn ? (
          <div className="pb-1 text-[11px] leading-snug text-[#787b86]">
            {`${v.nearTarget === 'both' ? 'A trade is skipped when even the very nearest level is closer than Min reward ÷ risk.' : 'The same trades are taken; only their exit changes. Levels closer than 1 R are passed over.'}${(v.targetR ?? 0) > 0 ? ` The fixed target of ${r1(v.targetR ?? 0)} R is not used.` : ''}`}
          </div>
        ) : null}
        </>)}
        {sub('After the target', ['afterTarget', 'afterTargetStop', 'afterTargetStopR', 'afterTargetTrail', ...OLD_RUNNER_KEYS], <>
        <label className="flex items-center justify-between gap-6 py-1.5 text-[13px] text-[#d1d4dc]">
          <HintLabel
            label="At the target"
            hint="What happens the moment price reaches the target. Take the profit: the trade closes there. Add the same quantity: buy the same amount again (sell, for a short) and hold both for a big move, as in the YouTube Short dmzjcqTsHxc by The Funded Room. Keep the trade: hold what you have without adding (ours). FVG and equal-highs trades taken his way keep their own exit. Test."
          />
          <select
            value={oldRunner ? 'old' : afterTarget}
            onChange={(e) => {
              if (e.target.value === 'old') return;
              // the old rule goes with any new choice, so nothing hidden is left on
              set({
                ...Object.fromEntries(OLD_RUNNER_KEYS.map((k) => [k, defaults[k]])),
                afterTarget: e.target.value as ArStrategyCfg['afterTarget'],
                ...(e.target.value === 'exit' ? { afterTargetTrail: 'off' as const } : {}),
              });
            }}
            {...controlStyle('afterTarget', 'w-56')}
          >
            {oldRunner ? <option value="old">Old rule: run past it</option> : null}
            <option value="exit">Take the profit</option>
            <option value="add">Add the same quantity (video)</option>
            <option value="keep">Keep the trade (ours)</option>
          </select>
        </label>
        {afterTarget !== 'exit' ? (
          <label className="flex items-center justify-between gap-6 py-1.5 text-[13px] text-[#d1d4dc]">
            <HintLabel
              label="Stop goes to"
              hint="Where the stop of the whole position goes at the target. It then stays there, unless you trail it along an EMA below: breakeven and the trailing stop above no longer move it. The first entry: as the video draws it. Breakeven with all charges: where the whole trade nets about ₹0 after brokerage, taxes and fees (Strategy Tester costs). With one lot that is just past the entry; with two it is just past halfway, because the second lot was bought at the target. Halfway: the middle between the entry and the target, where two lots together come out even before charges. My own distance: as far from the entry as you set. All but the first are ours. A stop that is already closer stays where it is. Test."
            />
            <select
              value={v.afterTargetStop ?? 'entry'}
              onChange={(e) => set({ afterTargetStop: e.target.value as ArStrategyCfg['afterTargetStop'] })}
              {...controlStyle('afterTargetStop', 'w-56')}
            >
              <option value="entry">The first entry (video)</option>
              <option value="costs">Breakeven with all charges</option>
              <option value="middle">Halfway to the target</option>
              <option value="distance">My own distance</option>
            </select>
          </label>
        ) : null}
        {afterTarget !== 'exit' && stopTo === 'distance' ? (
          <NumberField
            label="Distance from the entry (R)"
            hint="1 R = your risk on the trade: the distance from the entry to its first stop. 1 puts the new stop one risk past the entry, on the profit side; 0 is the entry itself; -0.5 leaves half the first risk open. It must be less than the target's own distance."
            changed={changed('afterTargetStopR')}
            value={stopR}
            min={-1}
            step={0.1}
            onChange={(n) => set({ afterTargetStopR: Math.min(10, n) })}
          />
        ) : null}
        <label className="flex items-center justify-between gap-6 py-1.5 text-[13px] text-[#d1d4dc]">
          <HintLabel
            label="Trail the stop along"
            hint="From the YouTube Short 6gQ0lq7U7Qs by Booming Bulls: do not trail before the target, then follow an EMA (a moving average that weighs recent candles more) on 5-minute candles. 9 EMA: close to price, a quicker exit. 21 EMA: further away, sits through bigger pull-backs. The stop rests on the EMA of the last completed candle and only ever gets closer. Here the chart's candle is used. He shows no exact stop price, so resting it right on the line is ours. Choosing one keeps the trade at the target instead of taking the profit. Test."
          />
          <select
            value={afterTarget === 'exit' ? 'off' : (v.afterTargetTrail ?? 'off')}
            onChange={(e) => {
              const afterTargetTrail = e.target.value as ArStrategyCfg['afterTargetTrail'];
              // an EMA only works on a trade kept past its target, so the first choice of one keeps it
              set(
                afterTarget === 'exit' && afterTargetTrail !== 'off'
                  ? { ...Object.fromEntries(OLD_RUNNER_KEYS.map((k) => [k, defaults[k]])), afterTarget: 'keep', afterTargetTrail }
                  : { afterTargetTrail },
              );
            }}
            {...controlStyle('afterTargetTrail', 'w-56')}
          >
            <option value="off">Off</option>
            <option value="ema9">9 EMA (video, quicker exit)</option>
            <option value="ema21">21 EMA (video, longer hold)</option>
          </select>
        </label>
        {/* in the warning colour, which stays on screen when "Explain each setting" is off: what it can cost */}
        <div className={`pb-1 text-[11px] leading-snug ${afterTarget === 'exit' && !oldRunner ? 'text-[#787b86]' : 'text-[#f7a600]'}`}>{afterTargetNote}</div>
        </>)}
      </Group>
      <Group title="Session" {...group('session')} summary={sessionPlan}>
        {sub('Trade window', ['windowStart', 'windowEnd', 'flatAt'], <>
        {time('Trade window from', v.windowStart, 'windowStart')}
        {time('Trade window to', v.windowEnd, 'windowEnd')}
        {time('Flat by', v.flatAt, 'flatAt')}
        <div className="pb-1 text-[11px] leading-snug text-[#787b86]">
          An open trade closes at exactly this minute, from the 1-minute candles. Without them it closes with the candle that reaches it.
        </div>
        </>)}
        {sub('Warnings', ['allowWarnings'], <>
        <Check
          label="Take setups where a step only warns"
          changed={changed('allowWarnings')}
          checked={v.allowWarnings}
          onChange={(on) => set({ allowWarnings: on })}
        />
        </>)}
      </Group>
      <button
        type="button"
        onClick={() => onChange({ ...cfg, arStrat: stampLocations(undefined) })}
        className="mt-1 text-[12px] text-[#7ea4ff] hover:underline"
      >
        Reset to his defaults
      </button>
    </>
  );
}

export function IndicatorSettings({ cfg, onChange, onClose, timeZone }: SettingsProps) {
  const entry = catalogOf(cfg.type);
  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/50"
      onMouseDown={onClose}
    >
      <div
        className="max-h-[90vh] w-[min(360px,94vw)] tv-scroll overflow-y-auto rounded-lg border border-[#363a45] bg-[#1e222d] p-5 shadow-2xl"
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.key === 'Escape' && onClose()}
      >
        <div className="mb-3 flex items-center justify-between text-[16px] font-semibold text-[#d1d4dc]">
          {entry.name}
          <button
            type="button"
            onClick={onClose}
            className="text-[#787b86] hover:text-white"
            aria-label="Close"
          >
            <Icons.close size={20} />
          </button>
        </div>
        {cfg.type === 'volume' ? <VolumeFields cfg={cfg} onChange={onChange} /> : null}
        {isArType(cfg.type) ? <ArFields cfg={cfg} onChange={onChange} timeZone={timeZone} /> : null}
        {cfg.type !== 'vwap' && cfg.type !== 'volume' && cfg.type !== 'cvd' && !isArType(cfg.type) ? (
          <NumberField
            label={
              cfg.type === 'macd'
                ? 'Fast length'
                : cfg.type === 'svp' || cfg.type === 'avp'
                  ? 'Rows'
                  : cfg.type === 'gex'
                    ? 'Expiries within (days)'
                    : 'Length'
            }
            value={cfg.length}
            min={1}
            onChange={(length) =>
              onChange({ ...cfg, length: cfg.type === 'gex' ? Math.min(120, length) : length })
            }
          />
        ) : null}
        {cfg.type === 'gex' ? (
          <>
            <label className="flex items-center justify-between gap-6 py-1.5 text-[13px] text-[#d1d4dc]">
              Dealer position
              <select
                value={cfg.gexConvention ?? 'dealer_long_calls'}
                onChange={(e) =>
                  onChange({ ...cfg, gexConvention: e.target.value as GexConvention })
                }
                className="w-40 rounded border border-[#363a45] bg-[#131722] px-2 py-1 text-[#d1d4dc] outline-none focus:border-[#2962ff]"
              >
                <option value="dealer_long_calls">Long calls, short puts</option>
                <option value="dealer_short_all">Short everything</option>
              </select>
            </label>
            <GexHistogramField
              mode={gexHistogramMode(cfg.gexProfile)}
              onChange={(gexProfile) => onChange({ ...cfg, gexProfile })}
            />
            <Check
              label="Background: green above HVL, red below"
              checked={cfg.gexZones !== false}
              onChange={(gexZones) => onChange({ ...cfg, gexZones })}
            />
            {cfg.gexZones !== false ? (
              <NumberField
                label="Background strength (%)"
                min={0}
                value={cfg.gexZoneOpacity ?? 100}
                onChange={(n) => onChange({ ...cfg, gexZoneOpacity: Math.min(200, n) })}
              />
            ) : null}
            <Check
              label="Label chips and confluence bands (TanukiTrade style, at the left edge)"
              checked={cfg.gexChips !== false}
              onChange={(gexChips) => onChange({ ...cfg, gexChips })}
            />
            <Check
              label="Info panel (regime, net delta, level distances, put/call ratios)"
              checked={cfg.gexPanel !== false}
              onChange={(gexPanel) => onChange({ ...cfg, gexPanel })}
            />
            <GexLevelFields cfg={cfg} onChange={onChange} />
            <details className="mt-2 rounded border border-[#363a45] bg-[#131722] px-3 py-2 text-[12px] leading-relaxed text-[#b2b5be]">
              <summary className="cursor-pointer text-[13px] text-[#d1d4dc]">What do these lines mean?</summary>
              <p className="mt-2">
                GEX estimates how much option writers must buy or sell to stay hedged as price moves, from
                the live option chain. <b className="text-[#22d3ee]">HVL</b> is the gamma flip: above it
                hedging tends to damp moves, below it to amplify them. Walls follow TanukiTrade:{' '}
                <b className="text-[#22c55e]">C1–C7</b> are the strikes with the largest positive net GEX above
                the HVL, <b className="text-[#f23645]">P1–P7</b> the largest negative net GEX below it, ranked
                by size, not distance (so a put wall can sit above price while price is under the HVL).{' '}
                <b className="text-[#a78bfa]">Ab1–3</b> have the most call plus put gamma;{' '}
                <b className="text-[#eab308]">COI / POI / AbOI</b> the most call / put / total open interest
                (nCOI / nPOI: where one side most exceeds the other); <b className="text-[#e5e7eb]">D+ / D−</b>{' '}
                the largest positive / negative net delta exposure; <b className="text-[#2dd4bf]">CV / PV</b>{' '}
                the most call / put volume today (nCV / nPV: net). When several labels land on one strike the
                line shows a count such as <b>4×</b> (2 moderate, 3 strong, 4+ exceptional confluence): a place
                price may react, not a signal. 0DTE levels, Gamma Wall and GEX 1–10 (off by default) are
                MenthorQ&rsquo;s and use the nearest expiry or |net| GEX; 1D Min/Max is the one-day range implied
                by at-the-money volatility. The bars right of the prices are net GEX per strike per 1% move (₹
                crore for NSE, $ for US): green damps moves, red amplifies them.
              </p>
              <p className="mt-2">
                NSE chains come from Upstox; US chains from Yahoo (~15 minutes delayed, implied volatility
                re-solved from bid/ask). US futures have no free option chains, so ES uses SPX, NQ uses QQQ,
                RTY uses IWM, YM uses DIA, GC uses GLD and SI uses SLV, scaled onto the future&rsquo;s price.
              </p>
              <p className="mt-2">
                The sign rests on an assumption about who is short the options. &ldquo;Long calls, short
                puts&rdquo; is the US convention most GEX tools use; in India retail mostly buys options,
                so &ldquo;Short everything&rdquo; may be closer, and then there is no flip. The levels are a
                snapshot of today&rsquo;s open interest, so they are hidden in replay.
              </p>
            </details>
          </>
        ) : null}
        {cfg.type === 'cvd' ? (
          <label className="flex items-center justify-between gap-6 py-1.5 text-[13px] text-[#d1d4dc]">
            Anchor period
            <select
              value={cfg.anchor ?? 'session'}
              onChange={(e) => onChange({ ...cfg, anchor: e.target.value as CvdAnchor })}
              className="w-40 rounded border border-[#363a45] bg-[#131722] px-2 py-1 text-[#d1d4dc] outline-none focus:border-[#2962ff]"
            >
              {CVD_ANCHORS.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.label}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        {cfg.type === 'cvd' ? (
          <label className="flex items-center justify-between gap-6 py-1.5 text-[13px] text-[#d1d4dc]">
            Divergences
            <select
              value={cfg.divMode ?? 'regular'}
              onChange={(e) => onChange({ ...cfg, divMode: e.target.value as 'off' | 'regular' | 'all' })}
              className="w-40 rounded border border-[#363a45] bg-[#131722] px-2 py-1 text-[#d1d4dc] outline-none focus:border-[#2962ff]"
            >
              <option value="off">Off</option>
              <option value="regular">Regular</option>
              <option value="all">Regular + hidden</option>
            </select>
          </label>
        ) : null}
        {cfg.type === 'cvd' && (cfg.divMode ?? 'regular') !== 'off' ? (
          <>
            <NumberField
              label="Swing size (candles each side)"
              value={cfg.divPivot ?? 3}
              min={1}
              onChange={(divPivot) => onChange({ ...cfg, divPivot: Math.min(20, divPivot) })}
            />
            <NumberField
              label="Max candles between swings"
              value={cfg.divGap ?? 30}
              min={4}
              onChange={(divGap) => onChange({ ...cfg, divGap: Math.min(200, divGap) })}
            />
          </>
        ) : null}
        {cfg.type === 'cvd' ? (
          <details className="mt-2 rounded border border-[#363a45] bg-[#131722] px-3 py-2 text-[12px] leading-relaxed text-[#b2b5be]">
            <summary className="cursor-pointer text-[13px] text-[#d1d4dc]">What do these divergences mean?</summary>
            <p className="mt-2">
              A divergence is when price and the CVD (running buy minus sell volume) disagree between two
              consecutive swing highs or two consecutive swing lows. It is a warning, not a signal: it can persist
              or fail. The tag is drawn on the second swing.
            </p>
            <p className="mt-2">
              <b className="text-[#26a69a]">▲ Bull div (regular bullish)</b>: price makes a <i>lower low</i>, CVD
              makes a <i>higher low</i>. Sellers are running out of steam, so a reversal up is possible.
            </p>
            <p className="mt-2">
              <b className="text-[#ef5350]">▼ Bear div (regular bearish)</b>: price makes a <i>higher high</i>, CVD
              makes a <i>lower high</i>. Buyers are exhausted, so a reversal down is possible.
            </p>
            <p className="mt-2">
              <b className="text-[#26a69a]">▲ Hidden Bull</b>: price makes a <i>higher low</i>, CVD makes a{' '}
              <i>lower low</i>. Sellers pushed hard but price held higher, meaning buyers absorbed them. It hints
              that an uptrend continues, so it is not a reversal.
            </p>
            <p className="mt-2">
              <b className="text-[#ef5350]">▼ Hidden Bear</b>: price makes a <i>lower high</i>, CVD makes a{' '}
              <i>higher high</i>. Buyers pushed hard but price stayed lower, meaning sellers absorbed them. It
              hints that a downtrend continues.
            </p>
            <p className="mt-2">
              <b className="text-[#d1d4dc]">Line style</b>: solid = confirmed (a candle closed through the swing
              between the two points), dashed = still waiting, faded = failed. <b className="text-[#e879f9]">+ Δ</b>{' '}
              = a wick/delta setup pointing the same way sits next to it.
            </p>
            <p className="mt-2">
              CVD here is estimated from bars, and only candles with at least 5 minute-bars under them are used.
            </p>
          </details>
        ) : null}
        {cfg.type === 'macd' ? (
          <>
            <NumberField
              label="Slow length"
              value={cfg.length2 ?? 26}
              onChange={(length2) => onChange({ ...cfg, length2 })}
            />
            <NumberField
              label="Signal smoothing"
              value={cfg.length3 ?? 9}
              onChange={(length3) => onChange({ ...cfg, length3 })}
            />
          </>
        ) : null}
        {cfg.type === 'bb' ? (
          <NumberField
            label="Std dev"
            value={cfg.mult ?? 2}
            min={0.1}
            onChange={(mult) => onChange({ ...cfg, mult })}
          />
        ) : null}
        {cfg.type !== 'volume' &&
        cfg.type !== 'svp' &&
        cfg.type !== 'avp' &&
        cfg.type !== 'cvd' &&
        !isArType(cfg.type) ? (
          <div className="flex items-center justify-between py-1.5 text-[13px] text-[#d1d4dc]">
            Colour
            <div className="flex gap-1.5">
              {PALETTE.map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-label={c}
                  onClick={() => onChange({ ...cfg, color: c })}
                  className={`h-5 w-5 rounded-full ${cfg.color === c ? 'ring-2 ring-white ring-offset-2 ring-offset-[#1e222d]' : ''}`}
                  style={{ background: c }}
                />
              ))}
            </div>
          </div>
        ) : null}
        <div className="mt-4 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="rounded-md bg-[#2962ff] px-4 py-1.5 text-[13px] font-semibold text-white hover:bg-[#1e4fd6]"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
