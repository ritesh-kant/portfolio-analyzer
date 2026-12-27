/** One line of the Brokers dialog on the AR Strategy page (GET /api/broker/setup). */
export interface BrokerSetup {
  id: 'kite' | 'delta';
  name: string;
  /** What it is used for. */
  trades: string;
  /** 'keys' = no API key on this server; 'login' = needs today's sign-in; 'problem' = it refused, see `note`. */
  state: 'keys' | 'login' | 'connected' | 'problem';
  /** The names to fill in, while they are missing. */
  keys: string[];
  note?: string;
}

export interface BrokerSetupResponse {
  /** Whether this server would let a real order through at all. */
  live: boolean;
  /** False on the deployed site, where keys are not kept. */
  local: boolean;
  brokers: BrokerSetup[];
}
