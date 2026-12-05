import type {
  IChartApi,
  IPrimitivePaneRenderer,
  IPrimitivePaneView,
  ISeriesApi,
  ISeriesPrimitive,
  Logical,
  SeriesAttachedParameter,
  SeriesType,
  Time,
} from 'lightweight-charts';
import type { Bubble } from '../../lib/tv/bigtrades';

const BUY = '34, 171, 148';
const SELL = '239, 83, 80';
const R_MAX = 5.5;
const GROUP_WIDTH = 8;
const GROUP_HEIGHT = 12;
const MAX_DRAWN = 500;

export interface BigTradeDot {
  x: number;
  y: number;
  radius: number;
  quantity: number;
  buyQuantity: number;
  count: number;
}

/** Index of the last bar that starts at or before `t` (unix s), or -1. */
export function barIndexAt(barTimes: number[], t: number): number {
  let lo = 0;
  let hi = barTimes.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (barTimes[mid]! <= t) {
      ans = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return ans;
}

/** Circles for large trades: green when the buyer was the aggressor, red when the seller was. Size = quantity. */
export class BigTradesPrimitive implements ISeriesPrimitive<Time> {
  private chart: IChartApi | null = null;
  private series: ISeriesApi<SeriesType, Time> | null = null;
  private requestUpdate: (() => void) | null = null;
  private bubbles: Bubble[] = [];
  private barTimes: number[] = [];
  private barSecs = 60;
  private dots: BigTradeDot[] = [];
  private view: IPrimitivePaneView = {
    zOrder: () => 'top',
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
    this.series = param.series;
    this.requestUpdate = param.requestUpdate;
  }

  detached() {
    this.chart = null;
    this.series = null;
    this.requestUpdate = null;
    this.dots = [];
  }

  paneViews() {
    return [this.view];
  }

  /** `barTimes`: start of every chart candle (unix s), ascending; `barSecs`: the candle length. */
  setState(bubbles: Bubble[], barTimes: number[], barSecs: number) {
    this.bubbles = bubbles;
    this.barTimes = barTimes;
    this.barSecs = barSecs;
    this.requestUpdate?.();
  }

  /** Locate the nearest visible mark, with a little extra room around small dots. */
  dotAt(x: number, y: number): BigTradeDot | null {
    let nearest: BigTradeDot | null = null;
    let distance = Infinity;
    for (const dot of this.dots) {
      const d = Math.hypot(dot.x - x, dot.y - y);
      if (d <= dot.radius + 4 && d < distance) {
        nearest = dot;
        distance = d;
      }
    }
    return nearest;
  }

  private paint(ctx: CanvasRenderingContext2D, width: number) {
    this.dots = [];
    if (!this.chart || !this.series || !this.bubbles.length || !this.barTimes.length) return;
    const ts = this.chart.timeScale();
    const first = this.barTimes[0]!;
    const last = this.barTimes[this.barTimes.length - 1]! + this.barSecs;
    const range = ts.getVisibleLogicalRange();
    const lo = range ? Math.floor(range.from) - 1 : -Infinity;
    const hi = range ? Math.ceil(range.to) + 1 : Infinity;
    const groups = new Map<string, Omit<BigTradeDot, 'radius'>>();
    for (const b of this.bubbles) {
      const sec = b.t / 1000;
      if (sec < first || sec >= last || b.q <= 0) continue;
      const i = barIndexAt(this.barTimes, sec);
      if (i < lo || i > hi) continue;
      const x = ts.logicalToCoordinate(i as Logical);
      const y = this.series.priceToCoordinate(b.p);
      if (x == null || y == null || x < -R_MAX || x > width + R_MAX) continue;
      // Group nearby marks at the current zoom and retain the volume on each side.
      const key = `${Math.floor(x / GROUP_WIDTH)}|${Math.floor(y / GROUP_HEIGHT)}`;
      const buyQuantity = b.side === 'buy' ? b.q : 0;
      const group = groups.get(key);
      if (group) {
        const quantity = group.quantity + b.q;
        group.x = (group.x * group.quantity + x * b.q) / quantity;
        group.y = (group.y * group.quantity + y * b.q) / quantity;
        group.quantity = quantity;
        group.buyQuantity += buyQuantity;
        group.count += 1;
      } else {
        groups.set(key, { x, y, quantity: b.q, buyQuantity, count: 1 });
      }
    }
    const visible = [...groups.values()].sort((a, b) => b.quantity - a.quantity).slice(0, MAX_DRAWN);
    const max = visible[0]?.quantity;
    if (!max) return;
    for (const group of visible.reverse()) {
      const radius = 2 + (R_MAX - 2) * Math.sqrt(group.quantity / max);
      const dot = { ...group, radius };
      this.dots.push(dot);
      const sellQuantity = dot.quantity - dot.buyQuantity;
      const rgb = dot.buyQuantity === sellQuantity ? '176, 181, 190' : dot.buyQuantity > sellQuantity ? BUY : SELL;
      ctx.beginPath();
      ctx.arc(dot.x, dot.y, radius, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(${rgb}, 0.82)`;
      ctx.fill();
    }
  }
}
