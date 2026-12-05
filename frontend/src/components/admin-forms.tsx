"use client";

import { useActionState, useState, useTransition } from "react";
import { createMarket, resolveMarket } from "@/actions/admin";
import { Field, FormStatus, SubmitButton } from "@/components/form-parts";
import { Button } from "@/components/ui/button";
import { CATEGORY_LABELS, MAX_CATEGORIES } from "@/lib/categories";
import { cn } from "@/lib/utils";
import type { ActionState, Market } from "@/lib/types";

export function CreateMarketForm() {
  const [state, action] = useActionState(createMarket, undefined);
  const [local, setLocal] = useState("");
  const [picked, setPicked] = useState<string[]>([]);

  // the browser knows the admin's time zone; send the instant, not the wall time
  let iso = "";
  if (local) {
    const d = new Date(local);
    if (!Number.isNaN(d.getTime())) iso = d.toISOString();
  }

  return (
    <form action={action} className="grid gap-4" noValidate>
      <Field
        label="Question"
        name="title"
        defaultValue={state?.values?.title}
        hint="A yes-or-no question with a date, 8 to 100 characters."
        error={state?.fieldErrors?.title}
        maxLength={100}
      />
      <Field
        label="Trading closes"
        name="expiry"
        type="datetime-local"
        value={local}
        onChange={(e) => setLocal(e.target.value)}
        hint="In your local time."
        error={state?.fieldErrors?.expiry}
      />
      <input type="hidden" name="expiry_iso" value={iso} />
      <fieldset className="grid gap-3" aria-describedby="categories-hint">
        <legend className="text-sm font-medium">Categories</legend>
        <p id="categories-hint" className="-mt-1 text-sm text-muted-foreground">
          Pick one to three. Picked {picked.length} of {MAX_CATEGORIES}.
        </p>
        <div className="flex flex-wrap gap-2">
          {Object.entries(CATEGORY_LABELS).map(([slug, label]) => {
            const checked = picked.includes(slug);
            const full = !checked && picked.length >= MAX_CATEGORIES;
            return (
              <label
                key={slug}
                className={cn(
                  "inline-flex h-11 cursor-pointer items-center gap-2 rounded-md border px-3.5 text-[15px] transition-colors duration-[120ms] has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ring",
                  checked ? "border-foreground bg-foreground text-background" : "border-foreground/20 hover:border-foreground/45",
                  full && "cursor-not-allowed opacity-50"
                )}
              >
                <input
                  type="checkbox"
                  name="categories"
                  value={slug}
                  checked={checked}
                  disabled={full}
                  onChange={() => setPicked((p) => (checked ? p.filter((s) => s !== slug) : [...p, slug]))}
                  className="sr-only"
                />
                {label}
              </label>
            );
          })}
        </div>
        {state?.fieldErrors?.categories && <p className="text-sm text-destructive">{state.fieldErrors.categories}</p>}
      </fieldset>
      <SubmitButton pendingText="Creating market">Create market</SubmitButton>
      <FormStatus state={state} />
    </form>
  );
}

// Resolving pays every winning contract and can't be undone, so it takes two
// clicks: pick the outcome, then confirm it.
export function ResolveMarketRow({ market }: { market: Market }) {
  const [choice, setChoice] = useState<"yes" | "no" | null>(null);
  const [state, setState] = useState<ActionState>(undefined);
  const [pending, startTransition] = useTransition();

  if (state?.ok) {
    return (
      <p role="status" className="text-sm text-yes">
        {state.message}
      </p>
    );
  }

  return (
    <div className="grid gap-2">
      {choice === null ? (
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={() => setChoice("yes")}>
            Resolve YES
          </Button>
          <Button variant="outline" size="sm" onClick={() => setChoice("no")}>
            Resolve NO
          </Button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm">
            Pay every {choice.toUpperCase()} holder ${(market.total_issued).toLocaleString("en-US")}.00 in total?
          </span>
          <Button
            size="sm"
            disabled={pending}
            onClick={() =>
              startTransition(async () => {
                setState(await resolveMarket(market.id, choice));
              })
            }
          >
            {pending ? "Resolving" : `Confirm ${choice.toUpperCase()}`}
          </Button>
          <Button variant="ghost" size="sm" disabled={pending} onClick={() => setChoice(null)}>
            Back
          </Button>
        </div>
      )}
      {state && !state.ok && (
        <p role="status" className="text-sm text-destructive">
          {state.message}
        </p>
      )}
    </div>
  );
}
