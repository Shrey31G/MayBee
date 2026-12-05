import Link from "next/link";

// The dealt mark: the name's first letter on a small sage tile, then the name.
export function Brand({ href = "/" }: { href?: string }) {
  return (
    <Link href={href} className="flex items-center gap-2.5 text-xl tracking-tight text-foreground" aria-label="MayBee home">
      <span
        aria-hidden="true"
        className="grid size-7 place-items-center rounded-[4px] bg-primary text-[15px] font-semibold text-primary-foreground"
      >
        M
      </span>
      <span className="font-heading">MayBee</span>
    </Link>
  );
}
