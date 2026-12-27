import { type ArStore, CONTROL_ID } from '../../ar-trader/store';
import { type PresetItem, type RunTrade, presetItems } from './presets';
import { presetRuns } from './replays.server';

/** The preset whose test trades the phone shows: the newest saved one for Bitcoin, Ether and gold. */
export async function cryptoPreset(store: ArStore): Promise<PresetItem | undefined> {
  const [presets, control] = await Promise.all([store.listPresets(), store.control.findOne({ _id: CONTROL_ID }, { projection: { live: 1, lives: 1 } })]);
  return presetItems(presets, control ?? {}, 'crypto')[0];
}

/** Its test trades as last worked out; none is replayed here. */
export async function cryptoTrades(store: ArStore): Promise<RunTrade[]> {
  const item = await cryptoPreset(store);
  return item ? ((await presetRuns(store, [item], 0, 'crypto')).runs.get(item.id)?.trades ?? []) : [];
}
