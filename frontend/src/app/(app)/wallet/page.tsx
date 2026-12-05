import type { Metadata } from "next";
import { Suspense } from "react";
import { AddFundsForm } from "@/components/add-funds-form";
import { Cell, DataTable } from "@/components/data-table";
import { EmptyState, ErrorNote, PageHeader, Section, Stat } from "@/components/page-parts";
import { Skeleton } from "@/components/ui/skeleton";
import { apiFetch } from "@/lib/api";
import { formatDateTime, formatMoney, formatSignedMoney, ledgerLabel } from "@/lib/format";
import { cn } from "@/lib/utils";
import { getToken, requireUser } from "@/lib/session";
import type { LedgerRow } from "@/lib/types";

export const metadata: Metadata = { title: "Wallet" };

export default function WalletPage() {
  return (
    <>
      <PageHeader title="Wallet" lead="Demo money only. Nothing here is real currency, and nothing can be withdrawn." />
      <Suspense fallback={<WalletSkeleton />}>
        <WalletContent />
      </Suspense>
    </>
  );
}

async function WalletContent() {
  const user = await requireUser("/wallet");
  const token = await getToken();
  const ledger = await apiFetch<{ transactions: LedgerRow[] }>("/api/v1/user/transactions", { token });

  return (
    <>
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="grid content-start gap-6 rounded-lg border bg-card p-6 sm:grid-cols-3 lg:col-span-8">
          <Stat label="Available" value={formatMoney(user.available_balance)} />
          <Stat label="Held for open buy orders" value={formatMoney(user.locked_balance)} />
          <Stat label="Total" value={formatMoney(user.available_balance + user.locked_balance)} />
        </div>
        <section aria-labelledby="add-funds-title" className="rounded-lg border bg-card p-6 lg:col-span-4">
          <h2 id="add-funds-title" className="text-xl tracking-[-0.02em]">
            Add demo funds
          </h2>
          <p className="mt-1 mb-5 text-sm text-muted-foreground">Play money for trying the markets. It goes straight to your available cash.</p>
          <AddFundsForm />
        </section>
      </div>

      <Section
        id="ledger"
        title="Ledger"
        lead="Every movement of your cash, newest first. A move between available and held is a pair of rows that sums to zero."
      >
        {!ledger.ok ? (
          <ErrorNote>Your ledger couldn&apos;t load: {ledger.error}</ErrorNote>
        ) : ledger.data.transactions.length === 0 ? (
          <EmptyState>No movements yet. Add demo funds to start.</EmptyState>
        ) : (
          <DataTable
            caption="My ledger"
            head={[{ label: "Time" }, { label: "What happened" }, { label: "Account" }, { label: "Market", align: "right" }, { label: "Amount", align: "right" }]}
          >
            {ledger.data.transactions.map((row) => (
              <tr key={row.id}>
                <Cell className="text-muted-foreground">{formatDateTime(row.created_at)}</Cell>
                <Cell>{ledgerLabel[row.trxn_type] ?? row.trxn_type}</Cell>
                <Cell className="text-muted-foreground">{row.account === "available" ? "Available" : "Held"}</Cell>
                <Cell align="right" mono className="text-muted-foreground">
                  {row.market_id ?? "–"}
                </Cell>
                <Cell align="right" mono className={cn(row.amount > 0 ? "text-yes" : "text-foreground")}>
                  {formatSignedMoney(row.amount)}
                </Cell>
              </tr>
            ))}
          </DataTable>
        )}
      </Section>
    </>
  );
}

function WalletSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading your wallet" className="grid gap-10">
      <div className="grid gap-6 lg:grid-cols-12">
        <Skeleton className="h-28 rounded-lg lg:col-span-8" />
        <Skeleton className="h-72 rounded-lg lg:col-span-4" />
      </div>
      <Skeleton className="h-96 rounded-lg" />
    </div>
  );
}
