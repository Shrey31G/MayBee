"use client";

import { useEffect, useState } from "react";
import { formatTimeLeft } from "@/lib/format";

// "Closes in 2d 4h", updated every 30 seconds. Rendered on the server with
// the server's clock, then kept current in the browser.
export function Countdown({ expiry, status }: { expiry: string; status: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  if (status === "resolved") return null; // the status badge already says it
  const left = new Date(expiry).getTime() - now;
  if (status === "expired" || left <= 0) return <span>Trading closed</span>;
  return (
    <span>
      Closes in{" "}
      <span className="num" suppressHydrationWarning>
        {formatTimeLeft(left)}
      </span>
    </span>
  );
}
