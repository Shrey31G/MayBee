"use server";

import { refresh } from "next/cache";
import { apiFetch, fieldErrors } from "@/lib/api";
import { formatMoney } from "@/lib/format";
import { getToken } from "@/lib/session";
import type { ActionState } from "@/lib/types";

// The API caps one top-up at 1,000,000 cents.
const MAX_CENTS = 1_000_000;

export async function addDemoFunds(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const token = await getToken();
  if (!token) return { ok: false, message: "Your session ended. Sign in again." };

  const raw = String(formData.get("amount") ?? "").trim().replace(/^\$/, "").replace(/,/g, "");
  const values = { amount: raw };
  if (!/^\d+(\.\d{1,2})?$/.test(raw)) {
    return { ok: false, message: "Check the amount.", fieldErrors: { amount: "Write an amount in dollars, like 250 or 99.50" }, values };
  }
  // dollars to whole cents without floating-point drift
  const [whole, fraction = ""] = raw.split(".");
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  if (cents < 1 || cents > MAX_CENTS) {
    return { ok: false, message: "Check the amount.", fieldErrors: { amount: "Add between $0.01 and $10,000 at a time" }, values };
  }

  const res = await apiFetch<{ available_balance: number }>("/api/v1/user/onramp", {
    method: "POST",
    token,
    body: { amount: cents },
  });
  if (!res.ok) return { ok: false, message: res.error, fieldErrors: fieldErrors(res.details), values };

  refresh();
  return { ok: true, message: `Added ${formatMoney(cents)} of demo money. Available now: ${formatMoney(res.data.available_balance)}.` };
}
