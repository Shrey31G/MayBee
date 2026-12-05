import type { Metadata } from "next";
import Link from "next/link";
import { SignUpForm } from "@/components/auth-forms";

export const metadata: Metadata = { title: "Create an account" };

export default function SignUpPage() {
  return (
    <>
      <h1 className="text-4xl">Create a MayBee account</h1>
      <p className="mt-3 mb-8 text-muted-foreground">Free, with demo money only. You add play funds from the wallet once you&apos;re in.</p>
      <SignUpForm />
      <p className="mt-6 text-muted-foreground">
        Already have an account?{" "}
        <Link href="/login" className="link text-foreground">
          Sign in
        </Link>
      </p>
    </>
  );
}
