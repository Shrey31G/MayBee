"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";

export type PagerState = {
  page: number;
  pages: number;
  start: number;
  shown: number;
  total: number;
  onPage: (page: number) => void;
};

// A long list shows one page at a time, so its card or table keeps the same
// size however many rows there are. When the list shrinks under the page
// you're on (an order filled or was cancelled), it moves back to the last page.
export function usePaged<T>(items: T[], pageSize: number): { rows: T[]; pager: PagerState } {
  const [page, setPage] = useState(0);
  const pages = Math.max(1, Math.ceil(items.length / pageSize));
  const current = Math.min(page, pages - 1);
  const start = current * pageSize;
  const rows = items.slice(start, start + pageSize);
  return { rows, pager: { page: current, pages, start, shown: rows.length, total: items.length, onPage: setPage } };
}

// "11–20 of 47" with Previous and Next. Nothing shows when everything fits on one page.
export function Pager({ page, pages, start, shown, total, onPage, label }: PagerState & { label: string }) {
  if (pages <= 1) return null;
  return (
    <nav aria-label={`${label}: pages`} className="flex flex-wrap items-center justify-between gap-3">
      <p className="text-sm text-muted-foreground" aria-live="polite">
        <span className="num">
          {start + 1}–{start + shown}
        </span>{" "}
        of <span className="num">{total}</span>
      </p>
      <div className="flex gap-2">
        <Button variant="outline" size="sm" disabled={page === 0} onClick={() => onPage(page - 1)}>
          Previous
        </Button>
        <Button variant="outline" size="sm" disabled={page >= pages - 1} onClick={() => onPage(page + 1)}>
          Next
        </Button>
      </div>
    </nav>
  );
}
