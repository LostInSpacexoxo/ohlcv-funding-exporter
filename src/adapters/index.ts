import { clientPool, type Clients } from './clients.js';
import { gateio, kucoin, htx } from './asia.js';
import { coinbase, hyperliquid, kraken } from './america.js';
import { binance, bybit, okx, bitget } from './markets.js';
import type { Exchange, Adapter } from '../model.js';

export type { Clients } from './clients.js';
export function createAdapters({ clients = {} }: { clients?: Partial<Clients> } = {}): Record<
  Exchange,
  Adapter
> {
  const pool = clientPool(clients);
  return {
    gateio: gateio(pool),
    kucoin: kucoin(pool),
    htx: htx(pool),
    coinbase: coinbase(pool),
    hyperliquid: hyperliquid(pool),
    kraken: kraken(pool),
    binance: binance(pool),
    bybit: bybit(pool),
    okx: okx(pool),
    bitget: bitget(pool),
  };
}
