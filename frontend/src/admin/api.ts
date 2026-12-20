export class SessionExpired extends Error {}
export class RecordChanged extends Error {}

export async function request<T = unknown>(
  path: string,
  method: "GET" | "POST" | "PUT" | "DELETE",
  body?: object,
  { signal, revision }: { signal?: AbortSignal; revision?: string } = {},
): Promise<T> {
  const response = await fetch(`/api/admin/${path}`, {
    method,
    credentials: "same-origin",
    cache: "no-store",
    signal: signal
      ? AbortSignal.any([signal, AbortSignal.timeout(12_000)])
      : AbortSignal.timeout(12_000),
    headers: {
      ...(body && { "Content-Type": "application/json" }),
      ...(revision && { "If-Match": `"${revision}"` }),
    },
    body: body && JSON.stringify(body),
  });
  if (response.status === 401) {
    throw new SessionExpired();
  }
  const result = await response.json().catch(() => null);
  if (response.status === 412 || (revision && response.status === 404))
    throw new RecordChanged("This record changed or was removed. Refresh to see the latest fleet.");
  if (!response.ok || !result) {
    throw new Error(
      result?.message || "Couldn’t load the response. Check your connection and retry.",
    );
  }
  return result;
}
