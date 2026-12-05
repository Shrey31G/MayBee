// Shapes of the MayBee API's responses. Money is integer cents; prices are
// cents per contract (1 to 99); quantities are whole contracts.

export type Side = "yes" | "no";
export type OrderType = "buy" | "sell";
export type OrderStatus = "open" | "partially_filled" | "filled" | "cancelled";
export type MarketStatus = "open" | "expired" | "resolved";

export type User = {
  id: number;
  name: string;
  email: string;
  role: "admin" | "user";
  available_balance: number;
  locked_balance: number;
  created_at: string;
};

export type Category = { slug: string; label: string; open_markets: number };

export type Market = {
  id: number;
  title: string;
  categories: string[];
  recent_volume: number;
  creator_id: number;
  resolution: Side | null;
  total_issued: number;
  expiry: string;
  created_at: string;
  status: MarketStatus;
  best_buy_yes: number | null;
  best_buy_no: number | null;
  best_sell_yes: number | null;
  best_sell_no: number | null;
  last_yes_price: number | null;
  volume: number;
  trade_count: number;
};

export type BookLevel = { price: number; quantity: number; orders: number };
export type BookSide = { bids: BookLevel[]; asks: BookLevel[] };
export type OrderBook = {
  market_id: number;
  yes: BookSide;
  no: BookSide;
  best: { buy_yes: number | null; buy_no: number | null; sell_yes: number | null; sell_no: number | null };
};

export type Trade = {
  id: number;
  yes_price: number;
  no_price: number;
  quantity: number;
  taker_side: Side;
  taker_order_type: OrderType;
  created_at: string;
};

export type Order = {
  id: number;
  market_id: number;
  market_title: string;
  side: Side;
  order_type: OrderType;
  price: number;
  quantity: number;
  remaining_quantity: number;
  order_status: OrderStatus;
  created_at: string;
  updated_at: string;
};

export type Fill = {
  fill_id: number;
  market_id: number;
  market_title: string;
  order_id: number;
  role: "maker" | "taker";
  side: Side;
  order_type: OrderType;
  price: number;
  quantity: number;
  created_at: string;
};

export type Position = {
  market_id: number;
  market_title: string;
  side: Side;
  available_qty: number;
  locked_qty: number;
  quantity: number;
  market_status: MarketStatus;
  resolution: Side | null;
  expiry: string;
  payout: number | null;
  last_yes_price: number | null;
};

export type Balances = { available: number; locked: number; total: number };

export type Portfolio = { balances: Balances; positions: Position[] };

export type LedgerRow = {
  id: number;
  amount: number;
  account: "available" | "locked";
  trxn_type: "onramp" | "split" | "merge" | "payout" | "lock" | "trade" | "refund" | "cancel";
  market_id: number | null;
  fills_id: number | null;
  order_id: number | null;
  created_at: string;
};

export type ReconcileCheck = {
  invariant: number;
  name: string;
  description: string;
  ok: boolean;
  violations: Record<string, unknown>[];
};

export type Reconcile = { ok: boolean; checked_at: string; checks: ReconcileCheck[] };

// What the market page polls: public market data, plus my side of it when signed in.
export type MarketLive = {
  market: Market;
  book: OrderBook;
  trades: Trade[];
  me: null | {
    balances: Balances;
    holdings: Record<Side, { available: number; locked: number }>;
    openOrders: Order[];
  };
};

// What every Server Action returns to its form.
export type ActionState =
  | undefined
  | {
      ok: boolean;
      message: string;
      fieldErrors?: Record<string, string>;
      values?: Record<string, string>;
    };
