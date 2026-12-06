import { formatPrice, formatQuantity } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { BookLevel, OrderBook, Side } from "@/lib/types";

// Resting orders summed per price, for each side: sell orders (asks) above the
// line, the cheapest nearest it; buy orders (bids) below, the highest first.
// The bar behind a row shows its size against the biggest level shown on that
// side. Like a trading app's depth view, each half shows only the prices
// closest to the line, so the book keeps its size in a busy market.
const DEPTH = 6;
export function OrderBookView({ book }: { book: OrderBook }) {
  return (
    <div className="grid gap-8 md:grid-cols-2">
      <BookSide side="yes" asks={book.yes.asks} bids={book.yes.bids} bestBuy={book.best.buy_yes} />
      <BookSide side="no" asks={book.no.asks} bids={book.no.bids} bestBuy={book.best.buy_no} />
    </div>
  );
}

function BookSide({ side, asks, bids, bestBuy }: { side: Side; asks: BookLevel[]; bids: BookLevel[]; bestBuy: number | null }) {
  const label = side === "yes" ? "YES" : "NO";
  // asks arrive cheapest first and bids highest first: the first few are the closest to the line
  const shownAsks = asks.slice(0, DEPTH);
  const shownBids = bids.slice(0, DEPTH);
  const max = Math.max(1, ...shownAsks.map((l) => l.quantity), ...shownBids.map((l) => l.quantity));
  const lowestAsk = asks[0]?.price ?? null;
  // the cheapest way in can be a mint: meeting a bid on the other side
  const viaMint = bestBuy !== null && (lowestAsk === null || bestBuy < lowestAsk);

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h3 className={cn("text-lg", side === "yes" ? "text-yes" : "text-no")}>{label}</h3>
        <p className="text-sm text-muted-foreground">
          Buy now from <span className="num text-foreground">{formatPrice(bestBuy)}</span>
          {viaMint && <span> by meeting a {side === "yes" ? "NO" : "YES"} bid</span>}
        </p>
      </div>
      <div className="mb-1 flex justify-between text-[13px] font-medium text-muted-foreground" aria-hidden="true">
        <span>Price</span>
        <span>Contracts</span>
      </div>
      <ul aria-label={`${label} sell orders`}>
        <MorePrices count={asks.length - shownAsks.length} kind="higher" />
        {asks.length === 0 && <li className="py-1.5 text-sm text-muted-foreground">No sell orders</li>}
        {[...shownAsks].reverse().map((l) => (
          <Level key={l.price} level={l} max={max} tone="neutral" kind="to sell" />
        ))}
      </ul>
      <div aria-hidden="true" className="my-1.5 h-px bg-foreground/25" />
      <ul aria-label={`${label} buy orders`}>
        {shownBids.map((l) => (
          <Level key={l.price} level={l} max={max} tone={side} kind="to buy" />
        ))}
        {bids.length === 0 && <li className="py-1.5 text-sm text-muted-foreground">No buy orders</li>}
        <MorePrices count={bids.length - shownBids.length} kind="lower" />
      </ul>
    </div>
  );
}

// the prices left out, further from the line
function MorePrices({ count, kind }: { count: number; kind: "higher" | "lower" }) {
  if (count <= 0) return null;
  return (
    <li className="px-2 py-1 text-[13px] text-muted-foreground">
      +<span className="num">{count}</span> {kind} {count === 1 ? "price" : "prices"}
    </li>
  );
}

function Level({ level, max, tone, kind }: { level: BookLevel; max: number; tone: "neutral" | Side; kind: string }) {
  return (
    <li className="relative flex justify-between px-2 py-1.5 text-sm">
      <span
        aria-hidden="true"
        className={cn(
          "absolute inset-y-0.5 left-0 rounded-sm",
          tone === "neutral" ? "bg-foreground/8" : tone === "yes" ? "bg-yes/15" : "bg-no/15"
        )}
        style={{ width: `${Math.max(4, (level.quantity / max) * 100)}%` }}
      />
      <span className="num relative">{formatPrice(level.price)}</span>
      <span className="num relative">
        {formatQuantity(level.quantity)}
        <span className="sr-only"> contracts {kind}</span>
      </span>
    </li>
  );
}
