import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { MarketCard } from "@/components/market-card";
import { EmptyState, ErrorNote, PageHeader } from "@/components/page-parts";
import { Skeleton } from "@/components/ui/skeleton";
import { apiFetch } from "@/lib/api";
import { categoryLabel } from "@/lib/categories";
import { cn } from "@/lib/utils";
import type { Category, Market } from "@/lib/types";

export const metadata: Metadata = { title: "Markets" };

const STATUSES = [
  { value: null, label: "All" },
  { value: "open", label: "Open" },
  { value: "expired", label: "Awaiting result" },
  { value: "resolved", label: "Resolved" },
] as const;

type Filters = { status: string | null; category: string | null; trending: boolean };

// One URL per view, so every filter is a plain link: /markets?category=crypto&status=open
function hrefFor({ status, category, trending }: Filters) {
  const params = new URLSearchParams();
  if (trending) params.set("sort", "trending");
  if (category) params.set("category", category);
  if (status) params.set("status", status);
  const qs = params.toString();
  return qs ? `/markets?${qs}` : "/markets";
}

export default function MarketsPage({ searchParams }: PageProps<"/markets">) {
  return (
    <>
      <PageHeader
        title="Markets"
        lead="Each contract pays $1.00 if its side wins and nothing if it loses, so a YES at 34¢ is the market's 34% chance."
      />
      <Suspense fallback={<MarketsSkeleton />}>
        <MarketsList searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function MarketsList({ searchParams }: { searchParams: PageProps<"/markets">["searchParams"] }) {
  const params = await searchParams;
  const one = (v: string | string[] | undefined) => (typeof v === "string" && v ? v : null);
  const filters: Filters = {
    status: STATUSES.some((s) => s.value === one(params.status)) ? one(params.status) : null,
    category: one(params.category),
    trending: one(params.sort) === "trending",
  };

  const query = new URLSearchParams();
  if (filters.status) query.set("status", filters.status);
  if (filters.category) query.set("category", filters.category);
  if (filters.trending) query.set("sort", "trending");
  const [res, cats] = await Promise.all([
    apiFetch<{ markets: Market[] }>(`/api/v1/markets${query.size ? `?${query}` : ""}`),
    apiFetch<{ categories: Category[] }>("/api/v1/markets/categories"),
  ]);

  const topics: { label: string; filters: Filters; count?: number }[] = [
    { label: "Trending", filters: { status: filters.status, category: null, trending: true } },
    { label: "All", filters: { status: filters.status, category: null, trending: false } },
    ...(cats.ok ? cats.data.categories : []).map((c) => ({
      label: c.label,
      count: c.open_markets,
      filters: { status: filters.status, category: c.slug, trending: false },
    })),
  ];
  const isCurrentTopic = (f: Filters) => f.category === filters.category && f.trending === filters.trending;

  return (
    <>
      <nav aria-label="Topics" className="-mx-6 mb-5 overflow-x-auto px-6 lg:mx-0 lg:px-0">
        <ul className="flex min-w-max gap-1 border-b">
          {topics.map((t) => {
            const current = isCurrentTopic(t.filters);
            return (
              <li key={t.label}>
                <Link
                  href={hrefFor(t.filters)}
                  aria-current={current ? "page" : undefined}
                  className={cn(
                    "relative flex h-11 items-center gap-1.5 px-3 text-[15px] font-medium whitespace-nowrap transition-colors duration-[120ms] hover:duration-150",
                    current ? "text-foreground after:absolute after:inset-x-3 after:-bottom-px after:h-0.5 after:bg-foreground" : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  {t.label}
                  {t.count !== undefined && t.count > 0 && <span className="num text-[13px] text-muted-foreground">{t.count}</span>}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      <nav aria-label="Filter by status" className="mb-8 flex flex-wrap gap-2">
        {STATUSES.map((s) => {
          const active = filters.status === s.value;
          return (
            <Link
              key={s.label}
              href={hrefFor({ ...filters, status: s.value })}
              aria-current={active ? "page" : undefined}
              className={cn(
                "inline-flex h-11 items-center rounded-md border px-4 text-[15px] font-medium transition-colors duration-[120ms] hover:duration-150",
                active ? "border-foreground bg-foreground text-background" : "border-foreground/15 text-muted-foreground hover:border-foreground/35 hover:text-foreground"
              )}
            >
              {s.label}
            </Link>
          );
        })}
      </nav>

      {filters.trending && <p className="-mt-4 mb-6 text-sm text-muted-foreground">Most contracts traded in the last 7 days first.</p>}

      {!res.ok ? (
        <ErrorNote>Markets couldn&apos;t load: {res.error}</ErrorNote>
      ) : res.data.markets.length === 0 ? (
        <EmptyState
          action={
            (filters.status || filters.category) && (
              <Link href="/markets" className="link text-foreground">
                See all markets
              </Link>
            )
          }
        >
          {filters.category
            ? `No ${filters.status === "expired" ? "markets awaiting a result" : filters.status ? `${filters.status} markets` : "markets"} in ${categoryLabel(filters.category)} right now.`
            : filters.status
              ? "No markets with this status right now."
              : "No markets yet. An admin opens them from the Admin page."}
        </EmptyState>
      ) : (
        <ul className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {res.data.markets.map((market) => (
            <li key={market.id}>
              <MarketCard market={market} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function MarketsSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading markets">
      <Skeleton className="mb-5 h-11 w-full" />
      <div className="mb-8 flex gap-2">
        {STATUSES.map((s) => (
          <Skeleton key={s.label} className="h-11 w-24" />
        ))}
      </div>
      <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 6 }, (_, i) => (
          <Skeleton key={i} className="h-72 rounded-lg" />
        ))}
      </div>
    </div>
  );
}
