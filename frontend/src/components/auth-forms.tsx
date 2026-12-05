"use client";

import { useActionState } from "react";
import { signIn, signUp } from "@/actions/auth";
import { Field, FormStatus, SubmitButton } from "@/components/form-parts";

export function SignInForm({ next }: { next?: string }) {
  const [state, action] = useActionState(signIn, undefined);
  return (
    <form action={action} className="grid gap-5" noValidate>
      <input type="hidden" name="next" value={next ?? ""} />
      <Field label="Email" name="email" type="email" autoComplete="email" defaultValue={state?.values?.email} error={state?.fieldErrors?.email} />
      <Field label="Password" name="password" type="password" autoComplete="current-password" error={state?.fieldErrors?.password} />
      <SubmitButton pendingText="Signing in" className="w-full">
        Sign in
      </SubmitButton>
      <FormStatus state={state} />
    </form>
  );
}

export function SignUpForm() {
  const [state, action] = useActionState(signUp, undefined);
  return (
    <form action={action} className="grid gap-5" noValidate>
      <Field label="Name" name="name" autoComplete="name" defaultValue={state?.values?.name} error={state?.fieldErrors?.name} />
      <Field label="Email" name="email" type="email" autoComplete="email" defaultValue={state?.values?.email} error={state?.fieldErrors?.email} />
      <Field
        label="Password"
        name="password"
        type="password"
        autoComplete="new-password"
        hint="At least 8 characters."
        error={state?.fieldErrors?.password}
      />
      <SubmitButton pendingText="Creating account" className="w-full">
        Create account
      </SubmitButton>
      <FormStatus state={state} />
    </form>
  );
}
