import { cn } from "@/lib/utils";

// One table look for every list: 13px column heads, 1px rules between rows,
// figures right-aligned in the mono face. Wide tables scroll inside their box
// on a phone, never the page.
export function DataTable({ caption, head, children }: { caption: string; head: { label: string; align?: "right" }[]; children: React.ReactNode }) {
  return (
    <div className="overflow-x-auto rounded-lg border bg-card">
      <table className="w-full min-w-[640px] text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-b text-[13px] text-muted-foreground">
            {head.map((h) => (
              <th key={h.label} scope="col" className={cn("px-4 py-3 font-medium", h.align === "right" ? "text-right" : "text-left")}>
                {h.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="[&>tr+tr]:border-t">{children}</tbody>
      </table>
    </div>
  );
}

export function Cell({ children, align, className, mono }: { children: React.ReactNode; align?: "right"; className?: string; mono?: boolean }) {
  return <td className={cn("px-4 py-3 align-middle", align === "right" && "text-right", mono && "num", className)}>{children}</td>;
}
