"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

// The nav words rest bare and draw a 1px underline on hover; the current page
// carries a 2px bar under its word (aria-current="page").
export function NavLinks({ links }: { links: { href: string; label: string }[] }) {
  const pathname = usePathname();
  return (
    <ul className="flex items-center gap-1 sm:gap-2">
      {links.map(({ href, label }) => {
        const current = pathname === href || pathname.startsWith(`${href}/`);
        return (
          <li key={href}>
            <Link
              href={href}
              aria-current={current ? "page" : undefined}
              className={cn(
                "relative flex h-11 items-center px-2 text-[15px] font-medium text-muted-foreground transition-colors duration-[120ms] hover:text-foreground hover:duration-150 sm:px-3",
                "after:absolute after:inset-x-2 after:bottom-1.5 after:h-px after:origin-right after:scale-x-0 after:bg-current after:transition-transform after:duration-[120ms] hover:after:origin-left hover:after:scale-x-100 hover:after:duration-150 sm:after:inset-x-3",
                current && "text-foreground after:h-0.5 after:scale-x-100"
              )}
            >
              {label}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
