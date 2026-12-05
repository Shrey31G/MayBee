"use client";

import { useFormStatus } from "react-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import type { ActionState } from "@/lib/types";

// One form recipe everywhere: a visible label above each field, its error
// under it (named by aria-describedby), one status line under the button.

type FieldProps = React.ComponentProps<"input"> & {
  label: string;
  name: string;
  error?: string;
  hint?: string;
};

export function Field({ label, name, error, hint, className, id, ...input }: FieldProps) {
  const fieldId = id ?? `field-${name}`;
  const describedBy = [hint && `${fieldId}-hint`, error && `${fieldId}-error`].filter(Boolean).join(" ") || undefined;
  return (
    <div className={cn("grid gap-2", className)}>
      <Label htmlFor={fieldId}>{label}</Label>
      <Input id={fieldId} name={name} aria-invalid={error ? true : undefined} aria-describedby={describedBy} {...input} />
      {hint && !error && (
        <p id={`${fieldId}-hint`} className="text-sm text-muted-foreground">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${fieldId}-error`} className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

export function SubmitButton({ children, pendingText, className, ...props }: React.ComponentProps<typeof Button> & { pendingText: string }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" disabled={pending} className={className} {...props}>
      {pending ? pendingText : children}
    </Button>
  );
}

// Read out by screen readers as it changes. A success shows only after the
// API really answered.
export function FormStatus({ state, className }: { state: ActionState; className?: string }) {
  return (
    <p role="status" aria-live="polite" className={cn("min-h-6 text-sm", state?.ok ? "text-yes" : "text-destructive", className)}>
      {state?.message ?? ""}
    </p>
  );
}
