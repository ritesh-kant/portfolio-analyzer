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
import { logicalX } from './coords';

const FONT = '600 11px -apple-system, BlinkMacSystemFont, "Trebuchet MS", Roboto, sans-serif';
const WIN = '8, 153, 129';
const LOSS = '242, 54, 69';
const ENTRY = '41, 98, 255';
const PLAIN = '209, 212, 220';

/** A trade opened on the chart (trade list, /ar-auto link), in this chart's candles. */
export interface TradeFocusMark {
  long: boolean;
  /** Candle of the fill, and of the exit (while open: the last candle, with the last close as `exitPrice`). */
  fillIndex: number;
  exitIndex: number;
  fillPrice: number;
  exitPrice: number;
  /** Still open: the right end is "now", not an exit. */
  open: boolean;
  stop: number | null;
  target: number | null;
  /** Labels, already formatted. */
  fillText: string;
  exitText: string;
}

/**
 * Where a reviewed trade was held: a box over its candles from the fill to the exit (tinted by the result, with faint
 * stop and target zones), the entry level across it, and a labelled dot at the fill and at the exit. The price lines
 * across the whole chart say at what price; this says when.
 */
export class TradeFocusPrimitive implements ISeriesPrimitive<Time> {
  private chart: IChartApi | null = null;
  private series: ISeriesApi<SeriesType, Time> | null = null;
  private requestUpdate: (() => void) | null = null;
  private mark: TradeFocusMark | null = null;
  // zones under the candles, outline and labels on top
  private layer = (z: 'normal' | 'top'): IPrimitivePaneView => ({
    zOrder: () => z,
    renderer: (): IPrimitivePaneRenderer => ({
      draw: (target) => {
        target.useMediaCoordinateSpace(({ context, mediaSize }) => this.paint(context, mediaSize.width, z === 'top'));
      },
    }),
  });
  private views = [this.layer('normal'), this.layer('top')];

  attached(param: SeriesAttachedParameter<Time>) {
    this.chart = param.chart as IChartApi;
    this.series = param.series;
    this.requestUpdate = param.requestUpdate;
  }

  detached() {
    this.chart = null;
    this.series = null;
    this.requestUpdate = null;
  }

  paneViews() {
    return this.views;
  }

  setMark(mark: TradeFocusMark | null) {
    this.mark = mark;
    this.requestUpdate?.();
  }

  private paint(ctx: CanvasRenderingContext2D, width: number, over: boolean) {
    const t = this.mark;
    const chart = this.chart;
    const series = this.series;
    if (!t || !chart || !series) return;
    const half = (chart.timeScale().options().barSpacing ?? 8) / 2;
    const xa = logicalX(chart, t.fillIndex);
    const xb = logicalX(chart, t.exitIndex);
    const yFill = series.priceToCoordinate(t.fillPrice);
    const yExit = series.priceToCoordinate(t.exitPrice);
    if (xa == null || xb == null || yFill == null || yExit == null) return;
    const x0 = xa - half;
    const x1 = Math.max(x0 + 6, xb + half);
    if (x1 < 0 || x0 > width) return;
    const won = t.long ? t.exitPrice >= t.fillPrice : t.exitPrice <= t.fillPrice;
    const tone = won ? WIN : LOSS;
    ctx.save();
    if (!over) {
      const box = (a: number, b: number, rgb: string, alpha: number) => {
        ctx.fillStyle = `rgba(${rgb}, ${alpha})`;
        ctx.fillRect(x0, Math.min(a, b), x1 - x0, Math.abs(b - a));
      };
      const yStop = t.stop == null ? null : series.priceToCoordinate(t.stop);
      const yTarget = t.target == null ? null : series.priceToCoordinate(t.target);
      if (yStop != null) box(yFill, yStop, LOSS, 0.1);
      if (yTarget != null) box(yFill, yTarget, WIN, 0.07);
      box(yFill, yExit, tone, 0.3);
      ctx.restore();
      return;
    }
    ctx.strokeStyle = `rgba(${tone}, 0.95)`;
    ctx.lineWidth = 1;
    ctx.strokeRect(x0 + 0.5, Math.min(yFill, yExit) + 0.5, x1 - x0 - 1, Math.max(1, Math.abs(yExit - yFill)));
    ctx.setLineDash([4, 3]);
    ctx.strokeStyle = `rgba(${ENTRY}, 0.9)`;
    ctx.beginPath();
    ctx.moveTo(x0, yFill);
    ctx.lineTo(x1, yFill);
    ctx.stroke();
    ctx.setLineDash([]);

    const tag = (text: string, x: number, y: number, rgb: string, above: boolean) => {
      ctx.font = FONT;
      const w = ctx.measureText(text).width + 10;
      const bx = Math.max(2, Math.min(x - w / 2, width - w - 2));
      const by = above ? y - 28 : y + 10;
      ctx.fillStyle = 'rgba(19, 23, 34, 0.94)';
      ctx.fillRect(bx, by, w, 18);
      ctx.strokeStyle = `rgb(${rgb})`;
      ctx.strokeRect(bx + 0.5, by + 0.5, w - 1, 17);
      ctx.fillStyle = `rgb(${rgb})`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, bx + 5, by + 9.5);
    };
    const dot = (x: number, y: number, rgb: string) => {
      ctx.beginPath();
      ctx.arc(x, y, 5, 0, Math.PI * 2);
      ctx.fillStyle = `rgb(${rgb})`;
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = 'rgba(19, 23, 34, 1)';
      ctx.stroke();
    };
    // labels on the side away from the move, so the box stays readable
    const up = t.exitPrice >= t.fillPrice;
    dot(xa, yFill, ENTRY);
    tag(t.fillText, xa, yFill, PLAIN, !up);
    dot(xb, yExit, tone);
    tag(t.exitText, xb, yExit, t.open ? PLAIN : tone, up);
    ctx.restore();
  }
}
