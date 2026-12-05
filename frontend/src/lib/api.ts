import "server-only";

// The only way this app reaches the MayBee API: always from the Next.js
// server (Server Components, Server Actions, Route Handlers), never from the
// browser, so the JWT never leaves the server and no CORS is needed.

const API_URL = (process.env.API_URL ?? "http://localhost:4000").replace(/\/$/, "");

export type ApiOk<T> = { ok: true; status: number; data: T };
export type ApiError = {
  ok: false;
  status: number;
  error: string;
  details?: { field: string; error: string }[];
};
export type ApiResult<T> = ApiOk<T> | ApiError;

type Options = {
  method?: "GET" | "POST";
  body?: unknown;
  token?: string | null;
  headers?: Record<string, string>;
};

export async function apiFetch<T>(path: string, { method = "GET", body, token, headers = {} }: Options = {}): Promise<ApiResult<T>> {
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method,
      headers: {
        ...(body !== undefined ? { "content-type": "application/json" } : {}),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...headers,
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      cache: "no-store",
    });
  } catch {
    // in development, say where we looked: the usual cause is the API not
    // running, or running on another port than API_URL says
    const where = process.env.NODE_ENV === "production" ? "" : ` (tried ${API_URL}; is the API running there?)`;
    return { ok: false, status: 503, error: `The MayBee API can't be reached right now${where}. Try again in a moment.` };
  }

  const data = await res.json().catch(() => null);
  if (!res.ok) {
    return {
      ok: false,
      status: res.status,
      error: typeof data?.error === "string" ? data.error : `The API answered ${res.status}`,
      details: Array.isArray(data?.details) ? data.details : undefined,
    };
  }
  return { ok: true, status: res.status, data: data as T };
}

// Turns the API's validation details into one message per form field.
export function fieldErrors(details?: { field: string; error: string }[]) {
  if (!details) return undefined;
  const errors: Record<string, string> = {};
  for (const { field, error } of details) {
    if (field && !errors[field]) errors[field] = error;
  }
  return errors;
}
