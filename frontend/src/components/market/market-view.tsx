"use client";

import { useCallback } from "react";
import { CategoryChips } from "@/components/category-chips";
import { Countdown } from "@/components/countdown";
import { OrderBookView } from "@/components/market/order-book";
import { OrderForm } from "@/components/market/order-form";
import { MyOpenOrders, MyPosition, SplitMerge } from "@/components/market/my-panel";
import { PriceChart } from "@/components/market/price-chart";
import { TradesList } from "@/components/market/trades-list";
import { useMarketLive } from "@/components/market/use-market-live";
import { StatusBadge } from "@/components/status-badge";
import { formatPrice, formatQuantity } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { MarketLive } from "@/lib/types";

export function MarketView({ marketId, initial }: { marketId: number; initial: MarketLive }) {
  const { data, error, mutate } = useMarketLive(marketId, initial);
  const live = data ?? initial;
  const { market, book, trades, me } = live;
  const refreshNow = useCallback(() => {
    void mutate();
  }, [mutate]);

  return (
    <div>
      <div className="mb-8">
        <div className="mb-4 flex flex-wrap items-center gap-3 text-[13px] font-medium text-muted-foreground">
          <StatusBadge status={market.status} resolution={market.resolution} />
          <Countdown expiry={market.expiry} status={market.status} />
          {error && (
            <span role="status" className="text-destructive">
              Live updates paused: {error.message}. Retrying.
            </span>
          )}
        </div>
        <CategoryChips categories={market.categories} linked />
        <h1 className="mt-3 max-w-4xl text-3xl leading-tight sm:text-5xl">{market.title}</h1>
        <dl className="mt-6 flex flex-wrap gap-x-10 gap-y-4">
          <Figure label="Buy YES from" value={formatPrice(book.best.buy_yes)} tone="yes" />
          <Figure label="Buy NO from" value={formatPrice(book.best.buy_no)} tone="no" />
          <Figure label="Last YES trade" value={formatPrice(market.last_yes_price)} />
          <Figure label="Contracts traded" value={formatQuantity(market.volume)} />
          <Figure label="Pairs in issue" value={formatQuantity(market.total_issued)} />
        </dl>
      </div>

      {market.status === "resolved" && (
        <p className="mb-8 rounded-lg border bg-card p-5">
          This market resolved <strong className={market.resolution === "yes" ? "text-yes" : "text-no"}>{market.resolution?.toUpperCase()}</strong>. Every{" "}
          {market.resolution?.toUpperCase()} contract paid $1.00; open orders were cancelled and their money returned.
        </p>
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        <div className="grid content-start gap-6 lg:col-span-8">
          <Panel title="YES price">
            <PriceChart trades={trades} />
          </Panel>
          <Panel title="Order book" lead="Resting orders, summed by price. Updates every few seconds.">
            <OrderBookView book={book} />
          </Panel>
          <Panel title="Recent trades">
            <TradesList trades={trades} />
          </Panel>
        </div>

        <div className="grid content-start gap-6 lg:col-span-4">
          {market.status !== "resolved" && (
            <Panel title="Place an order">
              <OrderForm marketId={marketId} book={book} me={me} open={market.status === "open"} onPlaced={refreshNow} />
            </Panel>
          )}
          {me && (
            <>
              <Panel title="My position">
                <MyPosition me={me} />
              </Panel>
              {market.status !== "resolved" && (
                <Panel title="My open orders">
                  <MyOpenOrders orders={me.openOrders} onChange={refreshNow} />
                </Panel>
              )}
              {market.status !== "resolved" && (
                <Panel title="Split and merge" lead="One YES plus one NO is always worth exactly $1.00.">
                  <SplitMerge marketId={marketId} status={market.status} onDone={refreshNow} />
                </Panel>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function Panel({ title, lead, children }: { title: string; lead?: string; children: React.ReactNode }) {
  return (
    <section className="rounded-lg border bg-card p-6">
      <h2 className="text-xl tracking-[-0.02em]">{title}</h2>
      {lead && <p className="mt-1 text-sm text-muted-foreground">{lead}</p>}
      <div className="mt-5">{children}</div>
    </section>
  );
}

function Figure({ label, value, tone }: { label: string; value: string; tone?: "yes" | "no" }) {
  return (
    <div>
      <dt className="text-[13px] font-medium text-muted-foreground">{label}</dt>
      <dd className={cn("num mt-0.5 text-2xl", tone === "yes" && "text-yes", tone === "no" && "text-no")}>{value}</dd>
    </div>
  );
}
