"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { apiFetch, fieldErrors } from "@/lib/api";
import { SESSION_COOKIE, SESSION_MAX_AGE } from "@/lib/constants";
import { clientIpHeaders, safeNext } from "@/lib/session";
import type { ActionState } from "@/lib/types";

// The JWT goes into an httpOnly cookie: the browser keeps it and sends it back
// to this server, but no script on the page can read it.
async function startSession(token: string) {
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_MAX_AGE,
  });
}

const text = (formData: FormData, name: string) => String(formData.get(name) ?? "").trim();

async function requestToken(email: string, password: string) {
  return apiFetch<{ token: string }>("/api/v1/auth/signin", {
    method: "POST",
    body: { email, password },
    headers: await clientIpHeaders(),
  });
}

export async function signIn(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const email = text(formData, "email");
  const password = String(formData.get("password") ?? "");
  const errors: Record<string, string> = {};
  if (!email) errors.email = "Write the email you signed up with";
  if (!password) errors.password = "Write your password";
  if (Object.keys(errors).length > 0) {
    return { ok: false, message: "Fill in both fields to sign in.", fieldErrors: errors, values: { email } };
  }

  const res = await requestToken(email, password);
  if (!res.ok) {
    return { ok: false, message: res.error, fieldErrors: fieldErrors(res.details), values: { email } };
  }
  await startSession(res.data.token);
  redirect(safeNext(formData.get("next")));
}

export async function signUp(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const name = text(formData, "name");
  const email = text(formData, "email");
  const password = String(formData.get("password") ?? "");
  const values = { name, email };
  const errors: Record<string, string> = {};
  if (name.length < 3) errors.name = "Write your name, at least 3 characters";
  if (!email.includes("@")) errors.email = "Write an email address with an @";
  if (password.length < 8) errors.password = "Choose a password of at least 8 characters";
  if (Object.keys(errors).length > 0) {
    return { ok: false, message: "A few fields need fixing.", fieldErrors: errors, values };
  }

  const created = await apiFetch("/api/v1/auth/signup", {
    method: "POST",
    body: { name, email, password },
    headers: await clientIpHeaders(),
  });
  if (!created.ok) {
    return { ok: false, message: created.error, fieldErrors: fieldErrors(created.details), values };
  }

  // sign the new account in straight away
  const res = await requestToken(email, password);
  if (!res.ok) {
    return { ok: false, message: "Your account is ready. Sign in to continue.", values };
  }
  await startSession(res.data.token);
  redirect("/markets");
}

export async function signOut() {
  (await cookies()).delete(SESSION_COOKIE);
  redirect("/markets");
}
