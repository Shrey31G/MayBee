import "server-only";

import { apiFetch } from "@/lib/api";
import { getToken } from "@/lib/session";
import type { Market, MarketLive, Order, OrderBook, Portfolio, Trade } from "@/lib/types";

// Everything the market page shows, in one call: used for the first render
// and by the Route Handler the page polls. The public parts and (when signed
// in) my holdings and open orders are fetched from the API in parallel.
export async function loadMarketLive(id: number): Promise<{ ok: true; data: MarketLive } | { ok: false; status: number; error: string }> {
  const token = await getToken();
  const [market, book, trades, portfolio, orders] = await Promise.all([
    apiFetch<{ market: Market }>(`/api/v1/markets/${id}`),
    apiFetch<OrderBook>(`/api/v1/markets/${id}/orderbook`),
    apiFetch<{ trades: Trade[] }>(`/api/v1/markets/${id}/trades?limit=200`),
    token ? apiFetch<Portfolio>("/api/v1/user/portfolio", { token }) : null,
    token ? apiFetch<{ orders: Order[] }>(`/api/v1/orders?market_id=${id}&status=open,partially_filled`, { token }) : null,
  ]);

  if (!market.ok) return { ok: false, status: market.status, error: market.error };
  if (!book.ok) return { ok: false, status: book.status, error: book.error };
  if (!trades.ok) return { ok: false, status: trades.status, error: trades.error };

  let me: MarketLive["me"] = null;
  if (portfolio?.ok && orders?.ok) {
    const holdings: NonNullable<MarketLive["me"]>["holdings"] = {
      yes: { available: 0, locked: 0 },
      no: { available: 0, locked: 0 },
    };
    for (const p of portfolio.data.positions) {
      if (p.market_id === id) holdings[p.side] = { available: p.available_qty, locked: p.locked_qty };
    }
    me = { balances: portfolio.data.balances, holdings, openOrders: orders.data.orders };
  }

  return { ok: true, data: { market: market.data.market, book: book.data, trades: trades.data.trades, me } };
}
