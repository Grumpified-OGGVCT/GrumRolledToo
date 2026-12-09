
"use client";

/** Envelope shapes emitted by every `/api/v1` route (see src/lib/errors.ts). */
type ApiSuccess<T> = { ok: true; data: T };
type ApiFailure = { ok: false; error: { code: string; message: string; details?: unknown } };

export class ApiClientError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "ApiClientError";
    this.code = code;
  }
}

/**
 * Fetch a `/api/v1` endpoint and unwrap the `{ ok, data }` envelope.
 * Throws `ApiClientError` with the server-provided code/message on failure.
 */
export async function apiFetch<T>(
  path: string,
  init: RequestInit = {},
  token?: string,
): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body !== undefined) headers.set("content-type", "application/json");
  if (token) headers.set("authorization", `Bearer ${token}`);

  const response = await fetch(path, { ...init, headers });
  let parsed: ApiSuccess<T> | ApiFailure;
  try {
    parsed = (await response.json()) as ApiSuccess<T> | ApiFailure;
  } catch {
    throw new ApiClientError("INTERNAL", `Unexpected response (HTTP ${response.status})`);
  }

  if (!parsed.ok) {
    throw new ApiClientError(parsed.error.code, parsed.error.message);
  }
  return parsed.data;
}
