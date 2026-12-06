"use client";

import { useActionState, useEffect } from "react";
import { mergePairs, splitPairs } from "@/actions/trading";
import { CancelButton } from "@/components/cancel-button";
import { Field, FormStatus, SubmitButton } from "@/components/form-parts";
import { Pager, usePaged } from "@/components/pager";
import { SideTag } from "@/components/page-parts";
import { formatMoney, formatPrice, statusLabel } from "@/lib/format";
import type { MarketLive, MarketStatus } from "@/lib/types";

type Me = NonNullable<MarketLive["me"]>;

export function MyPosition({ me }: { me: Me }) {
  const rows = [
    { side: "yes" as const, ...me.holdings.yes },
    { side: "no" as const, ...me.holdings.no },
  ];
  return (
    <div className="grid gap-4">
      <dl className="grid grid-cols-2 gap-4">
        <div>
          <dt className="text-[13px] font-medium text-muted-foreground">Cash available</dt>
          <dd className="num mt-0.5 text-lg">{formatMoney(me.balances.available)}</dd>
        </div>
        <div>
          <dt className="text-[13px] font-medium text-muted-foreground">Held for orders</dt>
          <dd className="num mt-0.5 text-lg">{formatMoney(me.balances.locked)}</dd>
        </div>
      </dl>
      <table className="w-full text-sm">
        <caption className="sr-only">My contracts in this market</caption>
        <thead>
          <tr className="text-[13px] text-muted-foreground">
            <th scope="col" className="py-1.5 text-left font-medium">Side</th>
            <th scope="col" className="py-1.5 text-right font-medium">Available</th>
            <th scope="col" className="py-1.5 text-right font-medium">In sell orders</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.side} className="border-t">
              <td className="py-2">
                <SideTag side={r.side} />
              </td>
              <td className="num py-2 text-right">{r.available}</td>
              <td className="num py-2 text-right">{r.locked}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// Split: pay $1.00 per pair for 1 YES + 1 NO. Merge: the reverse.
export function SplitMerge({ marketId, status, onDone }: { marketId: number; status: MarketStatus; onDone: () => void }) {
  const [splitState, splitAction] = useActionState(splitPairs, undefined);
  const [mergeState, mergeAction] = useActionState(mergePairs, undefined);

  useEffect(() => {
    if (splitState?.ok) onDone();
  }, [splitState, onDone]);
  useEffect(() => {
    if (mergeState?.ok) onDone();
  }, [mergeState, onDone]);

  return (
    <div className="grid gap-6">
      {status === "open" && (
        <form action={splitAction} className="grid gap-3" noValidate>
          <input type="hidden" name="market_id" value={marketId} />
          <Field
            label="Pairs to split"
            name="quantity"
            inputMode="numeric"
            defaultValue="1"
            hint="Each pair costs $1.00 and gives you 1 YES and 1 NO."
            error={splitState?.fieldErrors?.quantity}
          />
          <SubmitButton variant="outline" pendingText="Splitting">
            Split into YES and NO
          </SubmitButton>
          <FormStatus state={splitState} />
        </form>
      )}
      <form action={mergeAction} className="grid gap-3" noValidate>
        <input type="hidden" name="market_id" value={marketId} />
        <Field
          id="merge-quantity"
          label="Pairs to merge"
          name="quantity"
          inputMode="numeric"
          defaultValue="1"
          hint="Give back 1 YES and 1 NO, get $1.00 for each pair."
          error={mergeState?.fieldErrors?.quantity}
        />
        <SubmitButton variant="outline" pendingText="Merging">
          Merge pairs for cash
        </SubmitButton>
        <FormStatus state={mergeState} />
      </form>
    </div>
  );
}

const ORDERS_PAGE_SIZE = 5;

export function MyOpenOrders({ orders, onChange }: { orders: Me["openOrders"]; onChange: () => void }) {
  const { rows, pager } = usePaged(orders, ORDERS_PAGE_SIZE);
  if (orders.length === 0) {
    return <p className="text-muted-foreground">No open orders in this market.</p>;
  }
  return (
    <div className="grid gap-4">
      <ul className="grid gap-3">
        {rows.map((o) => (
          <li key={o.id} className="flex items-center justify-between gap-3 rounded-md border bg-background p-3">
            <div className="min-w-0 text-sm">
              <div>
                {o.order_type === "buy" ? "Buy" : "Sell"} <SideTag side={o.side} /> at <span className="num">{formatPrice(o.price)}</span>
              </div>
              <div className="text-muted-foreground">
                <span className="num">{o.remaining_quantity}</span> of <span className="num">{o.quantity}</span> left · {statusLabel[o.order_status]}
              </div>
            </div>
            <CancelButton orderId={o.id} onDone={onChange} label="Cancel" />
          </li>
        ))}
      </ul>
      <Pager {...pager} label="My open orders" />
    </div>
  );
}
