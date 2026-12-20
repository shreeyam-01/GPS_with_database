export class SessionExpired extends Error {}

export async function request<T = unknown>(
  path: string,
  method: "GET" | "POST" | "PUT" | "DELETE",
  body?: object,
  signal?: AbortSignal,
): Promise<T> {
  const response = await fetch(`/api/admin/${path}`, {
    method,
    credentials: "same-origin",
    cache: "no-store",
    signal,
    ...(body && {
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  });
  if (response.status === 401 && !(path === "session" && method === "POST")) {
    throw new SessionExpired();
  }
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) {
    throw new Error(
      result?.message || "Couldn’t load the response. Check your connection and retry.",
    );
  }
  return result;
}
