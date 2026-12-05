import type { BookLevel, Order, OrderBook, OrderType, Side } from "@/lib/types";

// The book as the matching engine sees it for me: the engine never matches
// my order against my own resting orders (self-trades are skipped), so my
// open orders come out of the levels first.
export function withoutMyOrders(book: OrderBook, mine: Order[]): OrderBook {
  const remove = (levels: BookLevel[], side: Side, type: OrderType) =>
    levels
      .map((level) => {
        const own = mine
          .filter((o) => o.side === side && o.order_type === type && o.price === level.price)
          .reduce((sum, o) => sum + o.remaining_quantity, 0);
        return { ...level, quantity: level.quantity - own };
      })
      .filter((level) => level.quantity > 0);
  return {
    ...book,
    yes: { asks: remove(book.yes.asks, "yes", "sell"), bids: remove(book.yes.bids, "yes", "buy") },
    no: { asks: remove(book.no.asks, "no", "sell"), bids: remove(book.no.bids, "no", "buy") },
  };
}

// Best prices in a book: buying a side is the cheaper of its lowest ask and
// 100 - the other side's highest bid; selling a side meets its highest bid.
export function bestPrices(book: OrderBook) {
  const minAsk = (s: Side) => Math.min(...book[s].asks.map((l) => l.price));
  const maxBid = (s: Side) => Math.max(...book[s].bids.map((l) => l.price));
  const finite = (n: number) => (Number.isFinite(n) ? n : null);
  return {
    buy_yes: finite(Math.min(minAsk("yes"), 100 - maxBid("no"))),
    buy_no: finite(Math.min(minAsk("no"), 100 - maxBid("yes"))),
    sell_yes: finite(maxBid("yes")),
    sell_no: finite(maxBid("no")),
  };
}

// What an order would do right now against the book, mirroring the matching
// engine: a BUY takes resting SELLs on its side (a transfer, at their price)
// and resting BUYs on the other side at 100 - their price (a mint), cheapest
// first; a SELL only meets resting BUYs on its side, highest first. Trades run
// at the maker's price, so a BUY gets back any price improvement. Pass the
// book through withoutMyOrders first. Orders arriving meanwhile can change the
// result, so it is an estimate.
export type OrderPreview = {
  fillNow: number; // contracts that fill immediately
  rest: number; // contracts left resting in the book
  matchedValue: number; // cents paid (BUY) or received (SELL) for the immediate part
  averagePrice: number | null; // cents per contract for the immediate part
  locked: number; // BUY: cents set aside when the order is placed (price x quantity)
  refund: number; // BUY: cents returned at once because fills ran below your price
};

const otherSide = (side: Side): Side => (side === "yes" ? "no" : "yes");

export function previewOrder(book: OrderBook, side: Side, type: OrderType, price: number, quantity: number): OrderPreview {
  const empty = { fillNow: 0, rest: 0, matchedValue: 0, averagePrice: null, locked: 0, refund: 0 };
  if (!Number.isInteger(price) || price < 1 || price > 99 || !Number.isInteger(quantity) || quantity < 1) {
    return empty;
  }

  let levels: { price: number; quantity: number }[];
  if (type === "buy") {
    levels = [
      ...book[side].asks.filter((l) => l.price <= price),
      ...book[otherSide(side)].bids
        .filter((l) => 100 - l.price <= price)
        .map((l) => ({ price: 100 - l.price, quantity: l.quantity })),
    ].sort((a, b) => a.price - b.price);
  } else {
    levels = book[side].bids.filter((l) => l.price >= price).sort((a, b) => b.price - a.price);
  }

  let fillNow = 0;
  let matchedValue = 0;
  for (const level of levels) {
    if (fillNow === quantity) break;
    const take = Math.min(level.quantity, quantity - fillNow);
    fillNow += take;
    matchedValue += take * level.price;
  }

  return {
    fillNow,
    rest: quantity - fillNow,
    matchedValue,
    averagePrice: fillNow > 0 ? matchedValue / fillNow : null,
    locked: type === "buy" ? price * quantity : 0,
    refund: type === "buy" ? fillNow * price - matchedValue : 0,
  };
}
