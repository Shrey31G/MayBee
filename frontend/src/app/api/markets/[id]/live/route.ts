import { NextResponse, type NextRequest } from "next/server";
import { loadMarketLive } from "@/lib/market-live";

// Polled by the market page every few seconds. The browser talks only to this
// Next.js server; this handler reads the session cookie and calls the API.
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[1-9]\d*$/.test(id)) {
    return NextResponse.json({ error: "Market id must be a positive whole number" }, { status: 400 });
  }
  const result = await loadMarketLive(Number(id));
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }
  return NextResponse.json(result.data, { headers: { "cache-control": "no-store" } });
}
