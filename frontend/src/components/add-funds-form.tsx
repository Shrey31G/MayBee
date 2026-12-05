"use client";

import { useActionState } from "react";
import { addDemoFunds } from "@/actions/wallet";
import { Field, FormStatus, SubmitButton } from "@/components/form-parts";

export function AddFundsForm() {
  const [state, action] = useActionState(addDemoFunds, undefined);
  return (
    <form action={action} className="grid gap-4" noValidate>
      <Field
        label="Amount in dollars"
        name="amount"
        inputMode="decimal"
        defaultValue={state?.values?.amount ?? "500"}
        hint="Up to $10,000 at a time."
        error={state?.fieldErrors?.amount}
      />
      <SubmitButton pendingText="Adding funds">Add demo funds</SubmitButton>
      <FormStatus state={state} />
    </form>
  );
}
