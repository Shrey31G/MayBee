"use client";

import Link from "next/link";
import { useActionState, useEffect, useMemo, useRef, useState } from "react";
import { placeOrder } from "@/actions/trading";
import { Field, FormStatus, SubmitButton } from "@/components/form-parts";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { buttonVariants } from "@/components/ui/button";
import { bestPrices, previewOrder, withoutMyOrders } from "@/lib/book";
import { formatMoney, formatPrice, sideLabel } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { MarketLive, OrderType, Side } from "@/lib/types";

type Props = {
  marketId: number;
  book: MarketLive["book"];
  me: MarketLive["me"];
  open: boolean;
  onPlaced: () => void;
};

export function OrderForm({ marketId, book, me, open, onPlaced }: Props) {
  // the book without my own resting orders: the engine never matches me with myself
  const myBook = useMemo(() => withoutMyOrders(book, me?.openOrders ?? []), [book, me]);
  const best = bestPrices(myBook);
  const defaultPrice = (s: Side, t: OrderType) =>
    (t === "buy" ? best[s === "yes" ? "buy_yes" : "buy_no"] : best[s === "yes" ? "sell_yes" : "sell_no"]) ?? 50;

  const [side, setSide] = useState<Side>("yes");
  const [type, setType] = useState<OrderType>("buy");
  const [price, setPrice] = useState(() => String(defaultPrice("yes", "buy")));
  const [quantity, setQuantity] = useState("1");
  const [state, formAction] = useActionState(placeOrder, undefined);

  // One Idempotency-Key per order the user means to place: kept if they press
  // twice, renewed once it succeeds or the order changes (a reused key with a
  // different order would be refused).
  const keyRef = useRef<string | null>(null);
  const renewKey = () => {
    keyRef.current = null;
  };
  const submit = (formData: FormData) => {
    keyRef.current ??= crypto.randomUUID();
    formData.set("idempotency_key", keyRef.current);
    formAction(formData);
  };

  useEffect(() => {
    if (state?.ok) {
      renewKey();
      onPlaced();
    }
  }, [state, onPlaced]);

  if (!open) {
    return <p className="text-muted-foreground">Trading has closed on this market. Open orders can still be cancelled.</p>;
  }

  if (!me) {
    return (
      <div className="grid gap-4">
        <p className="text-muted-foreground">Sign in to buy and sell YES and NO. New accounts add demo money from the wallet.</p>
        <Link href={`/login?next=/markets/${marketId}`} className={buttonVariants({ className: "w-full" })}>
          Sign in to trade
        </Link>
      </div>
    );
  }

  const p = Number(price);
  const q = Number(quantity);
  const valid = Number.isInteger(p) && p >= 1 && p <= 99 && Number.isInteger(q) && q >= 1;
  const preview = valid ? previewOrder(myBook, side, type, p, q) : null;
  const holding = me.holdings[side].available;
  const label = sideLabel(side);

  return (
    <form action={submit} className="grid gap-5" noValidate>
      <input type="hidden" name="market_id" value={marketId} />
      <input type="hidden" name="side" value={side} />
      <input type="hidden" name="order_type" value={type} />

      <fieldset className="grid gap-2">
        <legend className="mb-2 text-sm font-medium">Side</legend>
        <ToggleGroup
          variant="outline"
          spacing={0}
          className="grid w-full grid-cols-2"
          value={[side]}
          onValueChange={(v) => {
            const next = (v[0] as Side) ?? side;
            setSide(next);
            setPrice(String(defaultPrice(next, type)));
            renewKey();
          }}
        >
          <ToggleGroupItem value="yes" aria-label="YES" className="data-[pressed]:bg-yes data-[pressed]:text-background">
            YES
          </ToggleGroupItem>
          <ToggleGroupItem value="no" aria-label="NO" className="data-[pressed]:bg-no data-[pressed]:text-background">
            NO
          </ToggleGroupItem>
        </ToggleGroup>
      </fieldset>

      <fieldset className="grid gap-2">
        <legend className="mb-2 text-sm font-medium">Action</legend>
        <ToggleGroup
          variant="outline"
          spacing={0}
          className="grid w-full grid-cols-2"
          value={[type]}
          onValueChange={(v) => {
            const next = (v[0] as OrderType) ?? type;
            setType(next);
            setPrice(String(defaultPrice(side, next)));
            renewKey();
          }}
        >
          <ToggleGroupItem value="buy">Buy</ToggleGroupItem>
          <ToggleGroupItem value="sell">Sell</ToggleGroupItem>
        </ToggleGroup>
      </fieldset>

      <div className="grid grid-cols-2 gap-4">
        <Field
          label="Price in cents"
          name="price"
          inputMode="numeric"
          value={price}
          onChange={(e) => {
            setPrice(e.target.value.replace(/[^\d]/g, ""));
            renewKey();
          }}
          error={state?.fieldErrors?.price}
        />
        <Field
          label="Contracts"
          name="quantity"
          inputMode="numeric"
          value={quantity}
          onChange={(e) => {
            setQuantity(e.target.value.replace(/[^\d]/g, ""));
            renewKey();
          }}
          error={state?.fieldErrors?.quantity}
        />
      </div>

      <div className="rounded-md border bg-background p-4 text-sm leading-relaxed" aria-live="polite">
        {!preview ? (
          <p className="text-muted-foreground">Write a price from 1 to 99 and a whole number of contracts to see what happens.</p>
        ) : type === "buy" ? (
          <BuyPreview preview={preview} price={p} quantity={q} label={label} available={me.balances.available} />
        ) : (
          <SellPreview preview={preview} price={p} quantity={q} label={label} holding={holding} />
        )}
      </div>

      <SubmitButton pendingText="Placing order" className={cn("w-full", side === "no" && "bg-no hover:bg-[color-mix(in_oklch,var(--no),var(--foreground)_14%)]")}>
        {valid ? `${type === "buy" ? "Buy" : "Sell"} ${q} ${label} at ${p}¢` : `${type === "buy" ? "Buy" : "Sell"} ${label}`}
      </SubmitButton>
      <FormStatus state={state} />
    </form>
  );
}

type Preview = ReturnType<typeof previewOrder>;

function BuyPreview({ preview, price, quantity, available }: { preview: Preview; price: number; quantity: number; label: string; available: number }) {
  const { fillNow, rest, averagePrice, locked, refund } = preview;
  return (
    <div className="grid gap-1.5">
      <p>
        You set aside <span className="num">{formatMoney(locked)}</span> now, {price}¢ for each contract.
      </p>
      {fillNow === 0 && <p className="text-muted-foreground">Nothing sells at {price}¢ or less right now, so the whole order waits in the book.</p>}
      {fillNow > 0 && (
        <p>
          {quantity === 1 ? "It fills now at " : `${fillNow === quantity ? `All ${fillNow}` : fillNow} fill now at an average of `}
          <span className="num">{formatPrice(Math.round((averagePrice ?? 0) * 10) / 10)}</span>
          {rest > 0 && <>; the other {rest} wait in the book at {price}¢</>}.
        </p>
      )}
      {refund > 0 && (
        <p className="text-muted-foreground">
          <span className="num">{formatMoney(refund)}</span> comes straight back: you pay the resting order&apos;s price, not yours.
        </p>
      )}
      {locked > available && (
        <p className="text-destructive">
          That&apos;s more than your available <span className="num">{formatMoney(available)}</span>. Add demo funds from the wallet.
        </p>
      )}
    </div>
  );
}

function SellPreview({ preview, price, quantity, label, holding }: { preview: Preview; price: number; quantity: number; label: string; holding: number }) {
  const { fillNow, rest, matchedValue } = preview;
  return (
    <div className="grid gap-1.5">
      <p>
        You hold <span className="num">{holding}</span> {label} you can sell.
      </p>
      {fillNow === 0 && <p className="text-muted-foreground">No one is buying at {price}¢ or more right now, so the order waits in the book.</p>}
      {fillNow > 0 && (
        <p>
          {quantity === 1 ? "It sells now for " : `${fillNow === quantity ? `All ${fillNow}` : fillNow} sell now for `}
          <span className="num">{formatMoney(matchedValue)}</span>
          {rest > 0 && <>; the other {rest} wait in the book at {price}¢</>}.
        </p>
      )}
      {quantity > holding && (
        <p className="text-destructive">You need {quantity} {label} to sell; split pairs below to get some.</p>
      )}
    </div>
  );
}
