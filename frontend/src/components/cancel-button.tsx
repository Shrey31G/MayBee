"use client";

import { useState, useTransition } from "react";
import { cancelOrder } from "@/actions/trading";
import { Button } from "@/components/ui/button";

// Cancels one order. The API returns what it locked; the list refreshes via
// onDone (the market page's poll) or the Server Action's refresh().
export function CancelButton({ orderId, onDone, label = "Cancel order" }: { orderId: number; onDone?: () => void; label?: string }) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  return (
    <div className="flex flex-col items-end gap-1">
      <Button
        variant="outline"
        size="sm"
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            const result = await cancelOrder(orderId);
            setError(result?.ok ? null : (result?.message ?? "The order couldn't be cancelled"));
            onDone?.();
          })
        }
      >
        {pending ? "Cancelling" : label}
      </Button>
      {error && (
        <span role="status" className="max-w-48 text-right text-sm text-destructive">
          {error}
        </span>
      )}
    </div>
  );
}
