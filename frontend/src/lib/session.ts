import "server-only";

import { cookies, headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { apiFetch } from "@/lib/api";
import { SESSION_COOKIE } from "@/lib/constants";
import type { User } from "@/lib/types";

// The data access layer for auth. proxy.ts only does a quick cookie check;
// the real check is here, and every page, Server Action and Route Handler
// that needs a user goes through it.

export async function getToken() {
  return (await cookies()).get(SESSION_COOKIE)?.value ?? null;
}

// One profile lookup per request, however many components ask for the user.
// An expired or invalid token simply means "signed out".
export const getCurrentUser = cache(async (): Promise<User | null> => {
  const token = await getToken();
  if (!token) return null;
  const res = await apiFetch<{ user: User }>("/api/v1/user/profile", { token });
  return res.ok ? res.data.user : null;
});

export async function requireUser(next?: string) {
  const user = await getCurrentUser();
  if (!user) redirect(next ? `/login?next=${encodeURIComponent(next)}` : "/login");
  return user;
}

// Someone who isn't an admin gets the same "not found" as a missing page.
export async function requireAdmin() {
  const user = await requireUser("/admin");
  if (user.role !== "admin") notFound();
  return user;
}

// The visitor's IP, passed on to the API so its per-IP sign-in rate limit sees
// the real visitor instead of this server. The API only trusts it when
// TRUST_PROXY is set there.
export async function clientIpHeaders(): Promise<Record<string, string>> {
  const h = await headers();
  const ip = h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip");
  return ip ? { "x-forwarded-for": ip } : {};
}

// Only same-site paths are allowed after sign-in, never another origin.
export function safeNext(value: FormDataEntryValue | string | null | undefined) {
  const path = typeof value === "string" ? value : "";
  return path.startsWith("/") && !path.startsWith("//") ? path : "/markets";
}
