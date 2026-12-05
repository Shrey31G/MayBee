// Money is shown in dollars ($12.34) and prices in cents (45¢). Every amount
// from the API is integer cents, so formatting is the only place it changes.

const dollars = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

export const formatMoney = (cents: number) => dollars.format(cents / 100);

// "+$3.00" / "−$3.00" for ledger amounts
export const formatSignedMoney = (cents: number) =>
  `${cents > 0 ? "+" : cents < 0 ? "−" : ""}${dollars.format(Math.abs(cents) / 100)}`;

export const formatPrice = (price: number | null | undefined) => (price == null ? "–" : `${price}¢`);

export const formatQuantity = (n: number) => n.toLocaleString("en-US");

const dateTime = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});
const dateOnly = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" });

export const formatDateTime = (iso: string) => dateTime.format(new Date(iso));
export const formatDate = (iso: string) => dateOnly.format(new Date(iso));

// "2d 4h", "3h 12m", "45m", "under a minute"
export function formatTimeLeft(ms: number) {
  if (ms <= 0) return "closed";
  const minutes = Math.floor(ms / 60_000);
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const mins = minutes % 60;
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${mins}m`;
  if (mins > 0) return `${mins}m`;
  return "under a minute";
}

export const sideLabel = (side: "yes" | "no") => (side === "yes" ? "YES" : "NO");

export const statusLabel: Record<string, string> = {
  open: "Open",
  partially_filled: "Partly filled",
  filled: "Filled",
  cancelled: "Cancelled",
  expired: "Expired",
  resolved: "Resolved",
};

export const ledgerLabel: Record<string, string> = {
  onramp: "Demo funds added",
  split: "Split into pairs",
  merge: "Merged pairs",
  payout: "Payout",
  lock: "Held for an order",
  trade: "Trade",
  refund: "Price improvement",
  cancel: "Order cancelled",
};
