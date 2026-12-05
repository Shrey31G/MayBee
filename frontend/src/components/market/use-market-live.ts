"use client";

import useSWR from "swr";
import { POLL_MS } from "@/lib/constants";
import type { MarketLive } from "@/lib/types";

async function fetchLive(url: string): Promise<MarketLive> {
  const res = await fetch(url, { cache: "no-store" });
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new Error(body?.error ?? "The market couldn't refresh");
  return body as MarketLive;
}

// Polls the Next.js server (never the API directly) every few seconds, starting
// from the data the server rendered. mutate() refreshes at once after an action.
export function useMarketLive(marketId: number, initial: MarketLive) {
  return useSWR(`/api/markets/${marketId}/live`, fetchLive, {
    fallbackData: initial,
    refreshInterval: POLL_MS,
    revalidateOnFocus: true,
    keepPreviousData: true,
  });
}
