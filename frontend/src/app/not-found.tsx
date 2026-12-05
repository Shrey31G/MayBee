import Link from "next/link";
import { Brand } from "@/components/brand";
import { buttonVariants } from "@/components/ui/button";

export default function NotFound() {
  return (
    <main id="main" className="mx-auto flex min-h-dvh w-full max-w-xl flex-col justify-center px-6 py-16">
      <div className="mb-10">
        <Brand />
      </div>
      <h1 className="text-4xl">This page isn&apos;t here</h1>
      <p className="mt-3 mb-8 text-muted-foreground">The market or page may have moved, or the link has a typo.</p>
      <Link href="/markets" className={buttonVariants({ className: "w-fit" })}>
        See all markets
      </Link>
    </main>
  );
}
