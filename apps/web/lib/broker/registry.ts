import { delta } from './delta';
import { dhan } from './dhan';
import { kite } from './kite';
import { getToken } from './session-store';
import { upstox } from './upstox';
import { BrokerError, type BrokerDefinition, type BrokerId } from './types';

const BROKERS: Record<BrokerId, BrokerDefinition> = { upstox, kite, dhan, delta };

export const allBrokers = (): BrokerDefinition[] => Object.values(BROKERS);

/** What `connect` needs, or null while the broker is not connected. */
export const sessionOf = (b: BrokerDefinition): string | null => (b.session ? b.session() : getToken(b.id));

export function brokerById(id: string): BrokerDefinition {
  const b = (BROKERS as Record<string, BrokerDefinition | undefined>)[id];
  if (!b) throw new BrokerError(`unknown broker ${id}`, 404);
  return b;
}
