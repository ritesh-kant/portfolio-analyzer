import type {
  IChartApi,
  IPrimitivePaneRenderer,
  IPrimitivePaneView,
  ISeriesApi,
  ISeriesPrimitive,
  SeriesAttachedParameter,
  SeriesType,
  Time,
} from 'lightweight-charts';
import type { Bar } from '../../lib/tv/types';
import { type VpSettings, VP_DEFAULTS, withAlpha } from '../../lib/tv/drawings';
import { type VolumeProfile, profileOver } from '../../lib/tv/volume-profile';
import { hvnPrices, lvnLevels, stackedCeiling, VS_SESSIONS, type ValueArea } from '../../lib/tv/ar-strategy';
import { logicalX } from './coords';

export interface SvpOptions {
  /** Price rows per session. */
  rows: number;
  /** Look and inputs, shared with the fixed range volume profile. */
  vp: VpSettings;
  /** Price decimals, for the level labels. */
  decimals: number;
  /** Candle length in seconds. */
  secs: number;
  /** 1-minute candles for a finer profile, where they cover the session. */
  fine: Bar[] | null;
  /** Draw a session only where the 1-minute candles cover it (1D and above: a candle alone has no shape). */
  fineOnly?: boolean;
}

const NONE: SvpOptions = {
  rows: 24,
  vp: { ...VP_DEFAULTS, showBackground: false },
  decimals: 2,
  secs: 60,
  fine: null,
};

/**
 * Session volume profile: for every trading session on screen, a volume-by-price
 * histogram anchored at the session's first candle, with its point of control and
 * value area. The current session's profile develops as candles arrive.
 *
 * Volume is spread over each candle's range, so the shape is only as good as the
 * candles: sessions covered by 1-minute data use it (a much finer shape); older ones
 * fall back to the chart's own candles.
 */
export class SessionProfilePrimitive implements ISeriesPrimitive<Time> {
  private chart: IChartApi | null = null;
  private series: ISeriesApi<SeriesType, Time> | null = null;
  private requestUpdate: (() => void) | null = null;
  private bars: Bar[] = [];
  private sessions: [number, number][] = [];
  private opts: SvpOptions = NONE;
  private cache = new Map<string, VolumeProfile | null>();
  private view: IPrimitivePaneView = {
    zOrder: () => 'bottom',
    renderer: (): IPrimitivePaneRenderer => ({
      draw: (target) => {
        target.useMediaCoordinateSpace(({ context, mediaSize }) =>
          this.paint(context, mediaSize.width),
        );
      },
    }),
  };

  attached(param: SeriesAttachedParameter<Time>) {
    this.chart = param.chart as IChartApi;
    this.series = param.series as ISeriesApi<SeriesType, Time>;
    this.requestUpdate = param.requestUpdate;
  }

  detached() {
    this.chart = null;
    this.series = null;
    this.requestUpdate = null;
  }

  paneViews() {
    return [this.view];
  }

  /** `sessions` are inclusive candle-index ranges; pass none to draw nothing. */
  setState(bars: Bar[], sessions: [number, number][], opts: SvpOptions = NONE) {
    this.bars = bars;
    this.sessions = sessions;
    this.opts = opts;
    this.requestUpdate?.();
  }

  private profileOf(a: number, b: number, rows: number, valueArea: number): VolumeProfile | null {
    const { fine, secs } = this.opts;
    return profileOver(this.bars, fine, secs, a, b, rows, valueArea, this.cache, this.opts.fineOnly);
  }

  /**
   * The previous full session's levels (a session under 3 hours, like the Muhurat hour, is skipped as the strategy
   * does), dashed across session `si`; on the latest session they run on to the right edge, which is where the next
   * open will be. Each is only drawn when its setting is on.
   */
  private paintPrior(ctx: CanvasRenderingContext2D, w: number, si: number, rows: number, valueArea: number, decimals: number) {
    const chart = this.chart;
    const series = this.series;
    if (!chart || !series) return;
    const { vp, secs } = this.opts;
    const [a, b] = this.sessions[si]!;
    const visible = chart.timeScale().getVisibleLogicalRange();
    if (!visible || b < visible.from - 1 || a > visible.to + 1) return;
    let pa = -1;
    let pb = -1;
    for (let k = si - 1; k >= 0; k--) {
      const [x, z] = this.sessions[k]!;
      if (this.bars[z]!.time + secs - this.bars[x]!.time >= 3 * 3600) {
        [pa, pb] = [x, z];
        break;
      }
    }
    if (pa < 0) return;
    const prof = this.profileOf(pa, pb, rows, valueArea);
    if (!prof || prof.maxRow <= 0) return;
    const x0 = logicalX(chart, a - 0.5);
    let x1 = logicalX(chart, b + 0.5);
    if (si === this.sessions.length - 1) x1 = w;
    if (x0 == null || x1 == null || x1 < 0 || x0 > w) return;
    // the strategy's `valueStack`: three full sessions' value-area highs clustering, as his box (the last three, or
    // the three before the previous session when that one closed at or above their box)
    if (vp.priorStack) {
      const areas: ValueArea[] = [];
      let lastClose: number | null = null;
      for (let k = si - 1; k >= 0 && areas.length < VS_SESSIONS + 1; k--) {
        const [x, z] = this.sessions[k]!;
        if (this.bars[z]!.time + secs - this.bars[x]!.time < 3 * 3600) continue;
        const p = this.profileOf(x, z, rows, valueArea);
        if (!p || p.maxRow <= 0) break;
        if (lastClose == null) lastClose = this.bars[z]!.close;
        areas.unshift({ vah: p.vah, val: p.val, poc: p.pocPrice });
      }
      const read = stackedCeiling(areas, lastClose);
      ctx.save();
      ctx.font = '10px -apple-system, BlinkMacSystemFont, "Trebuchet MS", Roboto, Ubuntu, sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'bottom';
      for (const [name, edge] of [['Stacked VAH', read?.ceiling]] as const) {
        if (!edge) continue;
        const yTop = series.priceToCoordinate(edge.hi);
        const yBottom = series.priceToCoordinate(edge.lo);
        if (yTop == null || yBottom == null) continue;
        const left = Math.max(0, x0);
        ctx.fillStyle = 'rgba(206, 147, 216, 0.18)';
        ctx.fillRect(left, yTop, x1 - left, Math.max(1, yBottom - yTop));
        ctx.strokeStyle = '#ce93d8';
        ctx.lineWidth = 1;
        ctx.strokeRect(left, yTop, x1 - left, Math.max(1, yBottom - yTop));
        ctx.fillStyle = '#ce93d8';
        ctx.fillText(`${name} ${edge.lo.toFixed(decimals)}–${edge.hi.toFixed(decimals)}`, left + 4, yTop - 2);
      }
      ctx.restore();
    }
    let hi = -Infinity;
    let lo = Infinity;
    for (let j = pa; j <= pb; j++) {
      hi = Math.max(hi, this.bars[j]!.high);
      lo = Math.min(lo, this.bars[j]!.low);
    }
    const lines: [string, number, string][] = [];
    if (vp.priorLevels) lines.push(['pVAH', prof.vah, vp.vaLineColor], ['pPOC', prof.pocPrice, vp.pocColor], ['pVAL', prof.val, vp.vaLineColor]);
    if (vp.priorHighLow) lines.push(['PDH', hi, '#b2b5be'], ['PDL', lo, '#b2b5be']);
    if (vp.priorLvn) for (const l of lvnLevels(prof)) lines.push([l.name, l.price, '#ffa726']);
    if (vp.priorHvn) for (const h of hvnPrices(prof)) lines.push(['pHVN', h, '#26a69a']);
    ctx.save();
    ctx.setLineDash([5, 4]);
    ctx.font = '10px -apple-system, BlinkMacSystemFont, "Trebuchet MS", Roboto, Ubuntu, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    for (const [name, price, color] of lines) {
      const ly = series.priceToCoordinate(price);
      if (ly == null) continue;
      ctx.strokeStyle = color;
      ctx.fillStyle = color;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(Math.max(0, x0), ly);
      ctx.lineTo(x1, ly);
      ctx.stroke();
      ctx.fillText(`${name} ${price.toFixed(decimals)}`, Math.max(0, x0) + 4, ly - 2);
    }
    ctx.restore();
  }

  private paint(ctx: CanvasRenderingContext2D, w: number) {
    const chart = this.chart;
    const series = this.series;
    if (!chart || !series || !this.sessions.length) return;
    const visible = chart.timeScale().getVisibleLogicalRange();
    if (!visible) return;
    const y = (price: number) => series.priceToCoordinate(price);
    const { vp, decimals } = this.opts;
    const rows = this.opts.rows > 0 ? this.opts.rows : 24;
    const fromRight = vp.placement === 'right';

    const carry = vp.priorLevels === true || vp.priorHighLow === true || vp.priorLvn === true || vp.priorHvn === true || vp.priorStack === true;
    for (let si = 0; si < this.sessions.length; si++) {
      const [a, b] = this.sessions[si]!;
      if (carry && si > 0) this.paintPrior(ctx, w, si, rows, vp.valueArea / 100, decimals);
      if (b < visible.from - 1 || a > visible.to + 1) continue;
      const x0 = logicalX(chart, a - 0.5);
      const x1 = logicalX(chart, b + 0.5);
      if (x0 == null || x1 == null || x1 < 0 || x0 > w) continue;

      const profile = this.profileOf(a, b, rows, vp.valueArea / 100);
      if (!profile || profile.maxRow <= 0) continue;

      if (vp.showBackground) {
        const yTop = y(profile.hi);
        const yBottom = y(profile.lo);
        if (yTop != null && yBottom != null) {
          ctx.fillStyle = withAlpha(vp.backgroundColor, vp.backgroundOpacity);
          ctx.fillRect(x0, yTop, x1 - x0, yBottom - yTop);
        }
      }

      // Histogram grows from the session's edge: up volume then down volume (or one colour for total), value area brighter.
      const maxLen = (x1 - x0) * (vp.width / 100);
      const edge = fromRight ? x1 : x0;
      const sign = fromRight ? -1 : 1;
      profile.rows.forEach((row, i) => {
        const top = y(row.price + profile.step);
        const bottom = y(row.price);
        const total = row.up + row.down;
        if (top == null || bottom == null || total <= 0) return;
        const h = Math.max(1, Math.abs(bottom - top) - 1);
        const yy = Math.min(top, bottom);
        const len = (maxLen * total) / profile.maxRow;
        const upLen = vp.volume === 'total' ? len : (len * row.up) / total;
        const inValue = i >= profile.vaLo && i <= profile.vaHi;
        const alpha = inValue ? vp.opacity : vp.opacity * 0.45;
        const seg = (from: number, length: number) => {
          const sx = edge + sign * from;
          ctx.fillRect(fromRight ? sx - length : sx, yy, length, h);
        };
        ctx.fillStyle = withAlpha(inValue ? vp.vaUpColor : vp.upColor, alpha);
        seg(0, upLen);
        if (vp.volume !== 'total') {
          ctx.fillStyle = withAlpha(inValue ? vp.vaDownColor : vp.downColor, alpha);
          seg(upLen, len - upLen);
        }
      });

      // Point of control and value-area edges run across the whole session.
      ctx.font = '10px -apple-system, BlinkMacSystemFont, "Trebuchet MS", Roboto, Ubuntu, sans-serif';
      ctx.textAlign = fromRight ? 'left' : 'right';
      ctx.textBaseline = 'bottom';
      const level = (price: number, label: string, color: string, lineWidth: number) => {
        const ly = y(price);
        if (ly == null) return;
        ctx.strokeStyle = color;
        ctx.fillStyle = color;
        ctx.lineWidth = lineWidth;
        ctx.beginPath();
        ctx.moveTo(x0, ly);
        ctx.lineTo(x1, ly);
        ctx.stroke();
        if (vp.showLabels) ctx.fillText(`${label} ${price.toFixed(decimals)}`, fromRight ? x0 + 4 : x1 - 4, ly - 2);
      };
      if (vp.showVa) {
        level(profile.vah, 'VAH', vp.vaLineColor, 1);
        level(profile.val, 'VAL', vp.vaLineColor, 1);
      }
      if (vp.showPoc) level(profile.pocPrice, 'POC', vp.pocColor, vp.pocWidth);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
    }
  }
}
