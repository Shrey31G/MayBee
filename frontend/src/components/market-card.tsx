import Link from "next/link";
import { CategoryChips } from "@/components/category-chips";
import { Countdown } from "@/components/countdown";
import { StatusBadge } from "@/components/status-badge";
import { formatPrice, formatQuantity } from "@/lib/format";
import type { Market } from "@/lib/types";

// The price to show for each side: what it costs to buy it now, else the last
// trade (YES at p means NO at 100 - p), else nothing yet.
function displayPrices(m: Market) {
  const lastYes = m.last_yes_price;
  return {
    yes: m.best_buy_yes ?? lastYes,
    no: m.best_buy_no ?? (lastYes == null ? null : 100 - lastYes),
  };
}

export function MarketCard({ market }: { market: Market }) {
  const prices = displayPrices(market);
  return (
    <Link
      href={`/markets/${market.id}`}
      className="card-link flex h-full flex-col justify-between gap-6 rounded-lg border bg-card p-6"
    >
      <div>
        <div className="mb-4 flex items-center justify-between gap-3 text-[13px] font-medium text-muted-foreground">
          <StatusBadge status={market.status} resolution={market.resolution} />
          <Countdown expiry={market.expiry} status={market.status} />
        </div>
        <CategoryChips categories={market.categories} />
        <h2 className="mt-2 text-xl leading-snug tracking-[-0.02em]">{market.title}</h2>
      </div>

      <div>
        <div className="grid grid-cols-2 gap-3">
          <PriceTile label="YES" price={prices.yes} tone="yes" />
          <PriceTile label="NO" price={prices.no} tone="no" />
        </div>
        <p className="mt-4 text-sm text-muted-foreground">
          <span className="num text-foreground">{formatQuantity(market.volume)}</span> contracts traded
        </p>
      </div>
    </Link>
  );
}

function PriceTile({ label, price, tone }: { label: string; price: number | null; tone: "yes" | "no" }) {
  return (
    <div className="rounded-md border bg-background px-4 py-3">
      <div className={tone === "yes" ? "text-[13px] font-medium text-yes" : "text-[13px] font-medium text-no"}>{label}</div>
      <div className="num mt-0.5 text-2xl">{formatPrice(price)}</div>
    </div>
  );
}
