import Link from "next/link";
import { Suspense } from "react";
import { signOut } from "@/actions/auth";
import { Brand } from "@/components/brand";
import { NavLinks, TabBarLinks } from "@/components/nav-links";
import { buttonVariants } from "@/components/ui/button";
import { formatMoney } from "@/lib/format";
import { getCurrentUser } from "@/lib/session";

// One fixed, opaque bar with a hairline under it, the same at every scroll depth.
export function SiteHeader() {
  return (
    <header className="fixed inset-x-0 top-0 z-10 h-(--nav) border-b bg-background">
      <div className="mx-auto flex h-full max-w-[1280px] items-center justify-between gap-4 px-6 lg:px-10">
        <a
          href="#main"
          className="absolute left-4 top-3 z-20 -translate-y-24 rounded-md bg-foreground px-4 py-2.5 text-background focus-visible:translate-y-0"
        >
          Skip to content
        </a>
        <Brand href="/markets" />
        <Suspense fallback={<HeaderFallback />}>
          <HeaderSession />
        </Suspense>
      </div>
    </header>
  );
}

// Shown while the session loads. It's prerendered, so it can't read the URL
// (usePathname is request data); the real nav replaces it in a moment.
function HeaderFallback() {
  return (
    <div className="hidden items-center gap-3 md:flex" aria-hidden="true">
      <span className="flex h-11 items-center px-3 text-[15px] font-medium text-muted-foreground">Markets</span>
    </div>
  );
}

async function HeaderSession() {
  const user = await getCurrentUser();
  const links = [{ href: "/markets", label: "Markets" }];
  if (user) {
    links.push({ href: "/portfolio", label: "Portfolio" }, { href: "/wallet", label: "Wallet" });
    if (user.role === "admin") links.push({ href: "/admin", label: "Admin" });
  }

  return (
    <div className="flex min-w-0 items-center gap-2 sm:gap-4">
      {/* wide screens: the links in the top bar */}
      <nav aria-label="Main" className="hidden md:block">
        <NavLinks links={links} />
      </nav>
      {/* phones: a tab bar along the bottom (the top bar keeps the logo and the account
          buttons). Signed out there is only Markets, which the logo already opens. */}
      {user && (
        <nav
          aria-label="Main"
          className="fixed inset-x-0 bottom-0 z-10 border-t bg-background pb-[env(safe-area-inset-bottom)] md:hidden"
        >
          <TabBarLinks links={links} />
        </nav>
      )}
      {user ? (
        <div className="flex items-center gap-3">
          <Link
            href="/wallet"
            className="hidden text-right leading-tight md:block"
            title="Cash you can use for orders and splits"
          >
            <span className="block text-[13px] font-medium text-muted-foreground">Available</span>
            <span className="num text-[15px] text-foreground">{formatMoney(user.available_balance)}</span>
          </Link>
          <form action={signOut}>
            <button type="submit" className={buttonVariants({ variant: "outline", size: "sm" })}>
              Sign out
            </button>
          </form>
        </div>
      ) : (
        <div className="flex items-center gap-2">
          <Link href="/login" className={buttonVariants({ variant: "ghost", size: "sm" })}>
            Sign in
          </Link>
          <Link href="/signup" className={buttonVariants({ size: "sm" })}>
            Create account
          </Link>
        </div>
      )}
    </div>
  );
}
