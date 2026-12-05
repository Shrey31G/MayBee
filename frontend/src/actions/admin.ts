"use server";

import { refresh } from "next/cache";
import { apiFetch, fieldErrors } from "@/lib/api";
import { formatMoney } from "@/lib/format";
import { getCurrentUser, getToken } from "@/lib/session";
import type { ActionState, Market } from "@/lib/types";

// The API checks the admin role on every call; checking here too gives a
// clear message instead of a bare 403.
async function adminToken() {
  const user = await getCurrentUser();
  if (!user || user.role !== "admin") return null;
  return getToken();
}

export async function createMarket(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const token = await adminToken();
  if (!token) return { ok: false, message: "Only an admin can create markets." };

  const title = String(formData.get("title") ?? "").trim();
  // the browser converts the local date and time to an ISO instant, so the
  // server's own time zone never shifts it
  const expiry = String(formData.get("expiry_iso") ?? "");
  const categories = formData.getAll("categories").map(String);
  const values = { title, expiry: String(formData.get("expiry") ?? "") };
  const errors: Record<string, string> = {};
  if (title.length < 8) errors.title = "Write the question, at least 8 characters";
  if (!expiry || Number.isNaN(Date.parse(expiry))) errors.expiry = "Pick the date and time trading closes";
  else if (Date.parse(expiry) <= Date.now()) errors.expiry = "Pick a time in the future";
  if (categories.length < 1 || categories.length > 3) errors.categories = "Pick one to three categories";
  if (Object.keys(errors).length > 0) return { ok: false, message: "A few fields need fixing.", fieldErrors: errors, values };

  const res = await apiFetch<{ market: Market }>("/api/v1/markets", { method: "POST", token, body: { title, expiry, categories } });
  if (!res.ok) return { ok: false, message: res.error, fieldErrors: fieldErrors(res.details), values };

  refresh();
  return { ok: true, message: `Market ${res.data.market.id} is open for trading.` };
}

export async function resolveMarket(marketId: number, outcome: "yes" | "no"): Promise<ActionState> {
  const token = await adminToken();
  if (!token) return { ok: false, message: "Only an admin can resolve markets." };

  const res = await apiFetch<{ total_paid: number; cancelled_orders: number; payouts: unknown[] }>(
    `/api/v1/markets/${marketId}/resolve`,
    { method: "POST", token, body: { outcome } }
  );
  if (!res.ok) return { ok: false, message: res.error };

  refresh();
  const { total_paid, payouts, cancelled_orders } = res.data;
  return {
    ok: true,
    message: `Resolved ${outcome.toUpperCase()}. Paid ${formatMoney(total_paid)} to ${payouts.length} ${payouts.length === 1 ? "holder" : "holders"}; ${cancelled_orders} open ${cancelled_orders === 1 ? "order was" : "orders were"} cancelled first.`,
  };
}

export async function runReconcile() {
  refresh();
}
