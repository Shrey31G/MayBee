"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

type NavLink = { href: string; label: string };

const isCurrent = (pathname: string, href: string) => pathname === href || pathname.startsWith(`${href}/`);

// The nav words rest bare and draw a 1px underline on hover; the current page
// carries a 2px bar under its word (aria-current="page").
export function NavLinks({ links }: { links: NavLink[] }) {
  const pathname = usePathname();
  return (
    <ul className="flex items-center gap-2">
      {links.map(({ href, label }) => {
        const current = isCurrent(pathname, href);
        return (
          <li key={href}>
            <Link
              href={href}
              aria-current={current ? "page" : undefined}
              className={cn(
                "relative flex h-11 items-center px-3 text-[15px] font-medium text-muted-foreground transition-colors duration-[120ms] hover:text-foreground hover:duration-150",
                "after:absolute after:inset-x-3 after:bottom-1.5 after:h-px after:origin-right after:scale-x-0 after:bg-current after:transition-transform after:duration-[120ms] hover:after:origin-left hover:after:scale-x-100 hover:after:duration-150",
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

// On a phone the same links sit in a tab bar along the bottom of the screen,
// where a thumb reaches them, each an equal share of the width. The current
// page's tab carries a 2px bar along its top edge.
export function TabBarLinks({ links }: { links: NavLink[] }) {
  const pathname = usePathname();
  return (
    <ul className="flex">
      {links.map(({ href, label }) => {
        const current = isCurrent(pathname, href);
        return (
          <li key={href} className="flex-1">
            <Link
              href={href}
              aria-current={current ? "page" : undefined}
              className={cn(
                "relative flex h-14 items-center justify-center text-[15px] font-medium text-muted-foreground transition-colors duration-[120ms] active:text-foreground",
                "after:absolute after:inset-x-4 after:top-0 after:h-0.5 after:scale-x-0 after:bg-current after:transition-transform after:duration-150",
                current && "text-foreground after:scale-x-100"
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
