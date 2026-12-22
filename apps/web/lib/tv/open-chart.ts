import { type TradeFocus, chartUrlFor } from './trade-focus.ts';

/** The one browser tab other pages open trades in. */
export const CHART_TAB = 'ar-chart';
/** A chart opened this recently may not be listening yet: it is sent a new address instead of a message. */
const LOADING_MS = 10_000;
let openedAt = 0;

/**
 * Show a trade on the chart, in one reused tab: a chart already open there jumps to the trade without reloading,
 * otherwise the tab is opened (or sent back to the chart) on it. False when the browser blocked the tab.
 */
export function openOnChart(focus: TradeFocus): boolean {
  // this page itself was opened in that tab (the chart's menu): give the name up, or the list would be replaced
  if (window.name === CHART_TAB) window.name = '';
  // an empty address returns the named tab as it is, or a new blank one
  const tab = window.open('', CHART_TAB);
  if (!tab) return false;
  let onChart = false;
  try {
    onChart = tab.location.pathname === '/chart' && tab.document.readyState === 'complete';
  } catch {
    // the tab has moved on to another site
  }
  if (onChart && Date.now() - openedAt > LOADING_MS && typeof BroadcastChannel !== 'undefined') {
    const channel = new BroadcastChannel('tv-layout');
    channel.postMessage({ trade: focus, tab: CHART_TAB });
    channel.close();
  } else {
    openedAt = Date.now();
    tab.location.href = chartUrlFor(focus);
  }
  tab.focus();
  return true;
}

/** True in the browser tab of that name, and in the chart panes (iframes) inside it. */
export function inTab(name: string): boolean {
  try {
    return (window.top ?? window).name === name;
  } catch {
    return false; // framed by another site
  }
}
