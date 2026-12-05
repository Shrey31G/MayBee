import { formatDateTime, formatPrice } from "@/lib/format";
import type { Trade } from "@/lib/types";

// Recent fills, newest first. Every trade is shown as its YES price; the
// taker's own move says which side moved the price.
export function TradesList({ trades }: { trades: Trade[] }) {
  if (trades.length === 0) {
    return <p className="text-muted-foreground">No trades yet.</p>;
  }
  return (
    <div className="max-h-96 overflow-y-auto">
      <table className="w-full text-sm">
        <caption className="sr-only">Recent trades, newest first</caption>
        <thead className="sticky top-0 bg-card">
          <tr className="text-[13px] text-muted-foreground">
            <th scope="col" className="py-2 text-left font-medium">Time</th>
            <th scope="col" className="py-2 text-left font-medium">Trade</th>
            <th scope="col" className="py-2 text-right font-medium">YES price</th>
            <th scope="col" className="py-2 text-right font-medium">Contracts</th>
          </tr>
        </thead>
        <tbody>
          {trades.slice(0, 40).map((t) => (
            <tr key={t.id} className="border-t">
              <td className="py-2 text-muted-foreground">{formatDateTime(t.created_at)}</td>
              <td className="py-2">
                {t.taker_order_type === "buy" ? "Bought" : "Sold"}{" "}
                <span className={t.taker_side === "yes" ? "text-yes" : "text-no"}>{t.taker_side === "yes" ? "YES" : "NO"}</span>
              </td>
              <td className="num py-2 text-right">{formatPrice(t.yes_price)}</td>
              <td className="num py-2 text-right">{t.quantity}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
