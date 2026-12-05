import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { SignInForm } from "@/components/auth-forms";

export const metadata: Metadata = { title: "Sign in" };

export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <>
      <h1 className="text-4xl">Sign in to MayBee</h1>
      <p className="mt-3 mb-8 text-muted-foreground">Trade YES and NO on open markets with your demo money.</p>
      <Suspense fallback={<SignInForm />}>
        <SignInWithNext searchParams={searchParams} />
      </Suspense>
      <p className="mt-6 text-muted-foreground">
        New here?{" "}
        <Link href="/signup" className="link text-foreground">
          Create an account
        </Link>
      </p>
    </>
  );
}

async function SignInWithNext({ searchParams }: { searchParams: PageProps<"/login">["searchParams"] }) {
  const { next } = await searchParams;
  return <SignInForm next={typeof next === "string" ? next : undefined} />;
}
