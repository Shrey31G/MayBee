"use client";

import { Button } from "@/components/ui/button";

// Anything a page didn't handle itself lands here, inside the app's header.
export default function AppError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div role="alert" className="max-w-xl">
      <h1 className="text-4xl">This page hit a problem</h1>
      <p className="mt-3 mb-8 text-muted-foreground">
        Nothing you did was lost. It may be the API being unreachable for a moment.
      </p>
      <Button onClick={reset}>Load the page again</Button>
    </div>
  );
}
