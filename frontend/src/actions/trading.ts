"use server";

import { refresh } from "next/cache";
import { apiFetch, fieldErrors } from "@/lib/api";
import { sideLabel } from "@/lib/format";
import { getToken } from "@/lib/session";
import type { ActionState, Order, Side } from "@/lib/types";

// Every action checks for a session itself: a Server Action is a public POST
// endpoint, whatever page its form sits on.

const SIGNED_OUT: ActionState = { ok: false, message: "Your session ended. Sign in again to trade." };

const whole = (value: FormDataEntryValue | null) => {
  const n = Number(value);
  return Number.isInteger(n) ? n : NaN;
};

export async function placeOrder(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const token = await getToken();
  if (!token) return SIGNED_OUT;

  const side = formData.get("side") === "no" ? "no" : "yes";
  const orderType = formData.get("order_type") === "sell" ? "sell" : "buy";
  const price = whole(formData.get("price"));
  const quantity = whole(formData.get("quantity"));
  const errors: Record<string, string> = {};
  if (!(price >= 1 && price <= 99)) errors.price = "Write a whole price from 1 to 99 cents";
  if (!(quantity >= 1)) errors.quantity = "Write a whole number of contracts, 1 or more";
  if (Object.keys(errors).length > 0) {
    return { ok: false, message: "Check the price and quantity.", fieldErrors: errors };
  }

  // a fresh key per form view: pressing the button twice places one order
  const key = String(formData.get("idempotency_key") ?? "");
  const res = await apiFetch<{ order: Order }>("/api/v1/orders", {
    method: "POST",
    token,
    body: { market_id: whole(formData.get("market_id")), side, order_type: orderType, price, quantity },
    headers: key ? { "idempotency-key": key } : {},
  });
  if (!res.ok) return { ok: false, message: res.error, fieldErrors: fieldErrors(res.details) };

  const { order } = res.data;
  const filled = order.quantity - order.remaining_quantity;
  const what = `${order.quantity} ${sideLabel(side as Side)} at ${price}¢`;
  const verb = orderType === "buy" ? "Bought" : "Sold";
  let message: string;
  if (filled === 0) message = `Your ${orderType} order for ${what} is in the book.`;
  else if (filled === order.quantity) message = `${verb} ${filled} ${sideLabel(side as Side)}. The order is filled.`;
  else message = `${verb} ${filled} of ${order.quantity}. The other ${order.remaining_quantity} wait in the book at ${price}¢.`;

  refresh();
  return { ok: true, message };
}

export async function cancelOrder(orderId: number): Promise<ActionState> {
  const token = await getToken();
  if (!token) return SIGNED_OUT;
  const res = await apiFetch<{ order: Order }>(`/api/v1/orders/${orderId}/cancel`, { method: "POST", token });
  if (!res.ok) return { ok: false, message: res.error };
  refresh();
  return { ok: true, message: "Order cancelled." };
}

async function pairs(kind: "split" | "merge", formData: FormData): Promise<ActionState> {
  const token = await getToken();
  if (!token) return SIGNED_OUT;
  const quantity = whole(formData.get("quantity"));
  if (!(quantity >= 1)) {
    return { ok: false, message: "Check the number of pairs.", fieldErrors: { quantity: "Write a whole number of pairs, 1 or more" } };
  }
  const marketId = whole(formData.get("market_id"));
  const res = await apiFetch(`/api/v1/markets/${marketId}/${kind}`, { method: "POST", token, body: { quantity } });
  if (!res.ok) return { ok: false, message: res.error, fieldErrors: fieldErrors(res.details) };
  refresh();
  const dollars = `$${quantity}.00`;
  return {
    ok: true,
    message:
      kind === "split"
        ? `Paid ${dollars} for ${quantity} YES and ${quantity} NO.`
        : `Returned ${quantity} YES and ${quantity} NO for ${dollars}.`,
  };
}

export async function splitPairs(_prev: ActionState, formData: FormData) {
  return pairs("split", formData);
}

export async function mergePairs(_prev: ActionState, formData: FormData) {
  return pairs("merge", formData);
}
