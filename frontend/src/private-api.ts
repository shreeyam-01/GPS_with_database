/** Account and operator requests stay on this origin and out of HTTP caches. */
export function privateRequest(path: string, init: RequestInit) {
  const timeout = AbortSignal.timeout(12_000);
  return fetch(`/api/${path}`, {
    ...init,
    credentials: "same-origin",
    mode: "same-origin",
    redirect: "error",
    cache: "no-store",
    referrerPolicy: "origin",
    signal: init.signal ? AbortSignal.any([init.signal, timeout]) : timeout,
  });
}

export async function readResult<T>(response: Response, fallback: string): Promise<T> {
  const body: unknown = await response.json().catch(() => null);
  if (!body || typeof body !== "object") throw new Error(fallback);
  if (!response.ok) {
    const message = "message" in body && typeof body.message === "string" && body.message;
    throw new Error(message || fallback);
  }
  return body as T;
}
