import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { MarketView } from "@/components/market/market-view";
import { ErrorNote } from "@/components/page-parts";
import { Skeleton } from "@/components/ui/skeleton";
import { loadMarketLive } from "@/lib/market-live";

export const metadata: Metadata = { title: "Market" };

export default function MarketPage({ params }: PageProps<"/markets/[id]">) {
  return (
    <>
      <Link href="/markets" className="link mb-6 inline-block text-sm text-muted-foreground">
        All markets
      </Link>
      <Suspense fallback={<MarketSkeleton />}>
        <MarketLoader params={params} />
      </Suspense>
    </>
  );
}

async function MarketLoader({ params }: { params: PageProps<"/markets/[id]">["params"] }) {
  const { id } = await params;
  if (!/^[1-9]\d*$/.test(id)) notFound();

  const result = await loadMarketLive(Number(id));
  if (!result.ok) {
    if (result.status === 404) notFound();
    return <ErrorNote>This market couldn&apos;t load: {result.error}</ErrorNote>;
  }
  return <MarketView marketId={Number(id)} initial={result.data} />;
}

function MarketSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading the market">
      <Skeleton className="mb-4 h-7 w-48" />
      <Skeleton className="mb-8 h-14 w-full max-w-3xl" />
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="grid gap-6 lg:col-span-8">
          <Skeleton className="h-80 rounded-lg" />
          <Skeleton className="h-72 rounded-lg" />
        </div>
        <div className="grid gap-6 lg:col-span-4">
          <Skeleton className="h-[520px] rounded-lg" />
        </div>
      </div>
    </div>
  );
}
