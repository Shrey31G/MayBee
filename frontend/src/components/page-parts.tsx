import { cn } from "@/lib/utils";

// The page scaffold, repeated so it's learned once: the h1 on the left line,
// one line under it, then the content.
export function PageHeader({ title, lead, children }: { title: string; lead?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="mb-10 flex flex-wrap items-end justify-between gap-6">
      <div className="max-w-2xl">
        <h1 className="text-4xl sm:text-5xl">{title}</h1>
        {lead && <p className="mt-3 text-muted-foreground">{lead}</p>}
      </div>
      {children}
    </div>
  );
}

export function Section({ title, lead, children, className, id }: { title: string; lead?: React.ReactNode; children: React.ReactNode; className?: string; id?: string }) {
  return (
    <section id={id} aria-labelledby={id ? `${id}-title` : undefined} className={cn("mt-14 first:mt-0", className)}>
      <div className="mb-5">
        <h2 id={id ? `${id}-title` : undefined} className="text-2xl sm:text-3xl">
          {title}
        </h2>
        {lead && <p className="mt-2 text-muted-foreground">{lead}</p>}
      </div>
      {children}
    </section>
  );
}

// Empty states say what's missing and what to do about it.
export function EmptyState({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-dashed p-8 text-muted-foreground">
      <p>{children}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ErrorNote({ children }: { children: React.ReactNode }) {
  return (
    <div role="alert" className="rounded-lg border border-destructive/40 bg-destructive/5 p-5 text-destructive">
      {children}
    </div>
  );
}

// A labelled figure: 13px label, the number in the mono face.
export function Stat({ label, value, className }: { label: string; value: React.ReactNode; className?: string }) {
  return (
    <div className={cn("min-w-0", className)}>
      <div className="text-[13px] font-medium text-muted-foreground">{label}</div>
      <div className="num mt-1 truncate text-2xl text-foreground">{value}</div>
    </div>
  );
}

export function SideTag({ side }: { side: "yes" | "no" }) {
  return (
    <span className={cn("num inline-block text-sm font-medium", side === "yes" ? "text-yes" : "text-no")}>
      {side === "yes" ? "YES" : "NO"}
    </span>
  );
}
