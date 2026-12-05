import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { CancelButton } from "@/components/cancel-button";
import { Cell, DataTable } from "@/components/data-table";
import { EmptyState, ErrorNote, PageHeader, Section, SideTag, Stat } from "@/components/page-parts";
import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { apiFetch } from "@/lib/api";
import { formatDateTime, formatMoney, formatPrice, statusLabel } from "@/lib/format";
import { getToken, requireUser } from "@/lib/session";
import type { Fill, Order, Portfolio } from "@/lib/types";

export const metadata: Metadata = { title: "Portfolio" };

export default function PortfolioPage() {
  return (
    <>
      <PageHeader title="Portfolio" lead="Your cash, the contracts you hold, and every order and fill." />
      <Suspense fallback={<PortfolioSkeleton />}>
        <PortfolioContent />
      </Suspense>
    </>
  );
}

async function PortfolioContent() {
  await requireUser("/portfolio");
  const token = await getToken();
  const [portfolio, openOrders, history, fills] = await Promise.all([
    apiFetch<Portfolio>("/api/v1/user/portfolio", { token }),
    apiFetch<{ orders: Order[] }>("/api/v1/orders?status=open,partially_filled", { token }),
    apiFetch<{ orders: Order[] }>("/api/v1/orders?limit=100", { token }),
    apiFetch<{ fills: Fill[] }>("/api/v1/user/fills?limit=100", { token }),
  ]);
  if (!portfolio.ok) return <ErrorNote>Your portfolio couldn&apos;t load: {portfolio.error}</ErrorNote>;

  const { balances, positions } = portfolio.data;
  return (
    <>
      <div className="grid gap-6 rounded-lg border bg-card p-6 sm:grid-cols-3">
        <Stat label="Available cash" value={formatMoney(balances.available)} />
        <Stat label="Held for open buy orders" value={formatMoney(balances.locked)} />
        <Stat label="Total cash" value={formatMoney(balances.total)} />
      </div>

      <Section id="positions" title="Positions" lead="Contracts you hold. Each pays $1.00 if its side wins.">
        {positions.length === 0 ? (
          <EmptyState action={<Link href="/markets" className={buttonVariants({ variant: "outline" })}>Browse markets</Link>}>
            You don&apos;t hold any contracts yet.
          </EmptyState>
        ) : (
          <DataTable
            caption="My positions"
            head={[
              { label: "Market" },
              { label: "Side" },
              { label: "Available", align: "right" },
              { label: "In sell orders", align: "right" },
              { label: "Last price", align: "right" },
              { label: "Payout", align: "right" },
            ]}
          >
            {positions.map((p) => {
              const lastPrice = p.last_yes_price == null ? null : p.side === "yes" ? p.last_yes_price : 100 - p.last_yes_price;
              return (
                <tr key={`${p.market_id}-${p.side}`}>
                  <Cell>
                    <Link href={`/markets/${p.market_id}`} className="link">
                      {p.market_title}
                    </Link>
                    <div className="text-[13px] text-muted-foreground">{statusLabel[p.market_status]}</div>
                  </Cell>
                  <Cell>
                    <SideTag side={p.side} />
                  </Cell>
                  <Cell align="right" mono>{p.available_qty}</Cell>
                  <Cell align="right" mono>{p.locked_qty}</Cell>
                  <Cell align="right" mono>{formatPrice(lastPrice)}</Cell>
                  <Cell align="right" mono>
                    {p.payout == null ? <span className="text-muted-foreground">Not resolved</span> : formatMoney(p.payout)}
                  </Cell>
                </tr>
              );
            })}
          </DataTable>
        )}
      </Section>

      <Section id="open-orders" title="Open orders" lead="Orders waiting in a book. Cancelling returns what they hold.">
        {!openOrders.ok ? (
          <ErrorNote>{openOrders.error}</ErrorNote>
        ) : openOrders.data.orders.length === 0 ? (
          <EmptyState>No open orders.</EmptyState>
        ) : (
          <DataTable
            caption="My open orders"
            head={[{ label: "Market" }, { label: "Order" }, { label: "Price", align: "right" }, { label: "Left", align: "right" }, { label: "Placed" }, { label: "", align: "right" }]}
          >
            {openOrders.data.orders.map((o) => (
              <tr key={o.id}>
                <Cell>
                  <Link href={`/markets/${o.market_id}`} className="link">
                    {o.market_title}
                  </Link>
                </Cell>
                <Cell>
                  {o.order_type === "buy" ? "Buy" : "Sell"} <SideTag side={o.side} />
                </Cell>
                <Cell align="right" mono>{formatPrice(o.price)}</Cell>
                <Cell align="right" mono>
                  {o.remaining_quantity} of {o.quantity}
                </Cell>
                <Cell className="text-muted-foreground">{formatDateTime(o.created_at)}</Cell>
                <Cell align="right">
                  <CancelButton orderId={o.id} label="Cancel" />
                </Cell>
              </tr>
            ))}
          </DataTable>
        )}
      </Section>

      <Section id="history" title="Order history" lead="Your last 100 orders, newest first.">
        {!history.ok ? (
          <ErrorNote>{history.error}</ErrorNote>
        ) : history.data.orders.length === 0 ? (
          <EmptyState>No orders yet.</EmptyState>
        ) : (
          <DataTable
            caption="My order history"
            head={[{ label: "Market" }, { label: "Order" }, { label: "Price", align: "right" }, { label: "Filled", align: "right" }, { label: "Status" }, { label: "Placed" }]}
          >
            {history.data.orders.map((o) => (
              <tr key={o.id}>
                <Cell>
                  <Link href={`/markets/${o.market_id}`} className="link">
                    {o.market_title}
                  </Link>
                </Cell>
                <Cell>
                  {o.order_type === "buy" ? "Buy" : "Sell"} <SideTag side={o.side} />
                </Cell>
                <Cell align="right" mono>{formatPrice(o.price)}</Cell>
                <Cell align="right" mono>
                  {o.quantity - o.remaining_quantity} of {o.quantity}
                </Cell>
                <Cell>{statusLabel[o.order_status]}</Cell>
                <Cell className="text-muted-foreground">{formatDateTime(o.created_at)}</Cell>
              </tr>
            ))}
          </DataTable>
        )}
      </Section>

      <Section id="fills" title="Fills" lead="Each trade you were part of, at the price you got.">
        {!fills.ok ? (
          <ErrorNote>{fills.error}</ErrorNote>
        ) : fills.data.fills.length === 0 ? (
          <EmptyState>No fills yet. They appear when one of your orders trades.</EmptyState>
        ) : (
          <DataTable
            caption="My fills"
            head={[{ label: "Market" }, { label: "Trade" }, { label: "Price", align: "right" }, { label: "Contracts", align: "right" }, { label: "Role" }, { label: "Time" }]}
          >
            {fills.data.fills.map((f) => (
              <tr key={`${f.fill_id}-${f.order_id}`}>
                <Cell>
                  <Link href={`/markets/${f.market_id}`} className="link">
                    {f.market_title}
                  </Link>
                </Cell>
                <Cell>
                  {f.order_type === "buy" ? "Bought" : "Sold"} <SideTag side={f.side} />
                </Cell>
                <Cell align="right" mono>{formatPrice(f.price)}</Cell>
                <Cell align="right" mono>{f.quantity}</Cell>
                <Cell className="text-muted-foreground">{f.role === "maker" ? "Resting order" : "Took the price"}</Cell>
                <Cell className="text-muted-foreground">{formatDateTime(f.created_at)}</Cell>
              </tr>
            ))}
          </DataTable>
        )}
      </Section>
    </>
  );
}

function PortfolioSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading your portfolio" className="grid gap-10">
      <Skeleton className="h-28 rounded-lg" />
      <Skeleton className="h-64 rounded-lg" />
      <Skeleton className="h-64 rounded-lg" />
    </div>
  );
}
