import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { runReconcile } from "@/actions/admin";
import { CreateMarketForm, ResolveMarketRow } from "@/components/admin-forms";
import { Cell, DataTable } from "@/components/data-table";
import { EmptyState, ErrorNote, PageHeader, Section } from "@/components/page-parts";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { apiFetch } from "@/lib/api";
import { formatDateTime, formatQuantity } from "@/lib/format";
import { getToken, requireAdmin } from "@/lib/session";
import { cn } from "@/lib/utils";
import type { Market, Reconcile } from "@/lib/types";

export const metadata: Metadata = { title: "Admin" };

export default function AdminPage() {
  return (
    <>
      <PageHeader title="Admin" lead="Open markets, settle them, and check that every cent and contract adds up." />
      <Suspense fallback={<AdminSkeleton />}>
        <AdminContent />
      </Suspense>
    </>
  );
}

async function AdminContent() {
  await requireAdmin();
  const token = await getToken();
  const [markets, reconcile] = await Promise.all([
    apiFetch<{ markets: Market[] }>("/api/v1/markets"),
    apiFetch<Reconcile>("/api/v1/admin/reconcile", { token }),
  ]);
  const unresolved = markets.ok ? markets.data.markets.filter((m) => m.status !== "resolved") : [];

  return (
    <>
      <div className="grid gap-6 lg:grid-cols-12">
        <section aria-labelledby="create-title" className="rounded-lg border bg-card p-6 lg:col-span-5">
          <h2 id="create-title" className="text-xl tracking-[-0.02em]">
            Create a market
          </h2>
          <p className="mt-1 mb-5 text-sm text-muted-foreground">It opens for trading at once and closes at the time you pick.</p>
          <CreateMarketForm />
        </section>

        <section aria-labelledby="reconcile-title" className="rounded-lg border bg-card p-6 lg:col-span-7">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h2 id="reconcile-title" className="text-xl tracking-[-0.02em]">
                Reconcile
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">
                {reconcile.ok
                  ? `${reconcile.data.ok ? "Every check passes" : "Some checks fail"}. Checked ${formatDateTime(reconcile.data.checked_at)}.`
                  : "The checks couldn't run."}
              </p>
            </div>
            <form action={runReconcile}>
              <Button type="submit" variant="outline" size="sm">
                Run the checks again
              </Button>
            </form>
          </div>
          {!reconcile.ok ? (
            <div className="mt-5">
              <ErrorNote>{reconcile.error}</ErrorNote>
            </div>
          ) : (
            <ul className="mt-5 grid gap-3">
              {/* numbered by position: invariant 5 has two checks (money, and contracts) */}
              {reconcile.data.checks.map((check, i) => (
                <li key={check.name} className="rounded-md border bg-background p-4">
                  <div className="flex items-start justify-between gap-4">
                    <p className="text-sm">
                      <span className="num text-muted-foreground">{i + 1}.</span> {check.description}
                    </p>
                    <span className={cn("shrink-0 text-sm font-medium", check.ok ? "text-yes" : "text-destructive")}>
                      {check.ok ? "Passes" : `Fails (${check.violations.length})`}
                    </span>
                  </div>
                  {!check.ok && (
                    <pre className="num mt-3 max-h-48 overflow-auto rounded-sm bg-card p-3 text-[13px] text-muted-foreground">
                      {JSON.stringify(check.violations, null, 2)}
                    </pre>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <Section id="resolve" title="Resolve markets" lead="Resolving cancels every open order in the market, then pays $1.00 per winning contract. It can't be undone.">
        {!markets.ok ? (
          <ErrorNote>{markets.error}</ErrorNote>
        ) : unresolved.length === 0 ? (
          <EmptyState>Every market is resolved.</EmptyState>
        ) : (
          <DataTable caption="Markets waiting for a result" head={[{ label: "Market" }, { label: "Status" }, { label: "Pairs in issue", align: "right" }, { label: "Outcome" }]}>
            {unresolved.map((m) => (
              <tr key={m.id}>
                <Cell>
                  <Link href={`/markets/${m.id}`} className="link">
                    {m.title}
                  </Link>
                  <div className="text-[13px] text-muted-foreground">Closes {formatDateTime(m.expiry)}</div>
                </Cell>
                <Cell>
                  <StatusBadge status={m.status} />
                </Cell>
                <Cell align="right" mono>
                  {formatQuantity(m.total_issued)}
                </Cell>
                <Cell>
                  <ResolveMarketRow market={m} />
                </Cell>
              </tr>
            ))}
          </DataTable>
        )}
      </Section>
    </>
  );
}

function AdminSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading admin tools" className="grid gap-10">
      <div className="grid gap-6 lg:grid-cols-12">
        <Skeleton className="h-96 rounded-lg lg:col-span-5" />
        <Skeleton className="h-96 rounded-lg lg:col-span-7" />
      </div>
      <Skeleton className="h-64 rounded-lg" />
    </div>
  );
}
