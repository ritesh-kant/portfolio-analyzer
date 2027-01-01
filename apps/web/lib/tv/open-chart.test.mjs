import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { chartChannel, leaveChartTab, openOnChart, tradeTab } from './open-chart.ts';

const trade = (more = {}) => ({ symbol: 'TCS.NS', t: 1000, entryTime: 1000, dir: 'short', label: 'Gamma · short TCS', ...more });

/** A browser: window.open returns the tab of that name, or a new blank one. */
let tabs;
beforeEach(() => {
  tabs = new Map();
  globalThis.window = {
    name: '',
    open: (_url, name) => {
      if (!tabs.has(name)) tabs.set(name, { location: { pathname: 'blank', href: '' }, document: { readyState: 'complete' }, focused: 0, focus() { this.focused++; } });
      return tabs.get(name);
    },
  };
});

test('each trade opens in a tab of its own, and the same trade finds its tab again', () => {
  const axis = { symbol: 'AXISBANK.NS', dir: 'long', label: 'Gamma · long AXISBANK' };
  openOnChart(trade());
  openOnChart(trade(axis));
  openOnChart(trade({ ...axis, t: 2000, entryTime: 2000 }));
  assert.equal(tabs.size, 3);
  openOnChart(trade());
  assert.equal(tabs.size, 3);
  assert.equal(tabs.get(tradeTab(trade())).focused, 2);
});

test('a trade tab keeps in step only with itself; ordinary charts share one channel', () => {
  const [a, b] = [tradeTab(trade()), tradeTab(trade({ entryTime: 2000 }))];
  assert.notEqual(chartChannel(a), chartChannel(b));
  assert.equal(chartChannel(''), chartChannel('some other tab'));
  assert.notEqual(chartChannel(a), chartChannel(''));
});

test('a trade tab that went to another page gives its name up, and keeps it on the chart', () => {
  window.name = tradeTab(trade());
  leaveChartTab('/chart');
  assert.equal(window.name, tradeTab(trade()));
  leaveChartTab('/ar');
  assert.equal(window.name, '');
});
