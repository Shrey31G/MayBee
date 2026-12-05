import { cn } from "@/lib/utils";
import type { MarketStatus, Side } from "@/lib/types";

// Status as a quiet label; only a resolved market's outcome takes the side colour.
export function StatusBadge({ status, resolution }: { status: MarketStatus; resolution?: Side | null }) {
  const label =
    status === "resolved" ? `Resolved ${resolution === "yes" ? "YES" : "NO"}` : status === "expired" ? "Awaiting result" : "Open";
  return (
    <span
      className={cn(
        "inline-flex h-7 items-center gap-1.5 rounded-sm border px-2.5 text-[13px] font-medium",
        status === "open" && "border-foreground/15 text-foreground",
        status === "expired" && "border-foreground/15 text-muted-foreground",
        status === "resolved" && (resolution === "yes" ? "border-yes/40 text-yes" : "border-no/40 text-no")
      )}
    >
      {status === "open" && <span aria-hidden="true" className="size-1.5 rounded-full bg-yes" />}
      {label}
    </span>
  );
}
