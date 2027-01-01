import { type TradeFocus, chartUrlFor } from './trade-focus.ts';

/** The browser tabs other pages open trades in are named this plus the trade (see tradeTab). */
const TRADE_TAB = 'ar-chart:';
/** A chart opened this recently may not be listening yet: it is sent a new address instead of a message. */
const LOADING_MS = 10_000;
const openedAt = new Map<string, number>();

/** The browser tab of a trade: one per trade, so several stay open side by side and a second click finds the first. */
export function tradeTab(f: TradeFocus): string {
  return `${TRADE_TAB}${[f.symbol, f.entryTime ?? f.t, f.dir ?? '', f.booked?.key ?? '', f.label].join('|')}`;
}

/**
 * The channel the charts of a browser tab keep in step on (symbol, crosshair, trade shown …). Ordinary chart tabs share
 * one; a trade's tab has its own, or every trade opened would replace the trade in the tabs opened before it.
 */
export function chartChannel(tab: string): string {
  return tab.startsWith(TRADE_TAB) ? `tv-layout:${tab}` : 'tv-layout';
}

/**
 * A trade's tab went on to another page (the menu): it gives the name up. Otherwise the next click on that trade would
 * bring that page to the front and then replace it with the chart.
 */
export function leaveChartTab(pathname: string): void {
  if (pathname !== '/chart' && window.name.startsWith(TRADE_TAB)) window.name = '';
}

/**
 * Show a trade on the chart, in a tab of its own. Clicked again, its tab comes to the front and jumps back to the trade
 * without reloading (or is sent back to the chart). False when the browser blocked the tab.
 */
export function openOnChart(focus: TradeFocus): boolean {
  const name = tradeTab(focus);
  // an empty address returns the named tab as it is, or a new blank one
  const tab = window.open('', name);
  if (!tab) return false;
  let onChart = false;
  try {
    onChart = tab.location.pathname === '/chart' && tab.document.readyState === 'complete';
  } catch {
    // the tab has moved on to another site
  }
  if (onChart && Date.now() - (openedAt.get(name) ?? 0) > LOADING_MS && typeof BroadcastChannel !== 'undefined') {
    const channel = new BroadcastChannel(chartChannel(name));
    channel.postMessage({ trade: focus });
    channel.close();
  } else {
    openedAt.set(name, Date.now());
    tab.location.href = chartUrlFor(focus);
  }
  tab.focus();
  return true;
}
