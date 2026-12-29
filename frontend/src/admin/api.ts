import { privateRequest, readResult } from "../private-api";

export class SessionExpired extends Error {}
export class RecordChanged extends Error {}

export async function request<T = unknown>(
  path: string,
  method: "GET" | "POST" | "PUT" | "DELETE",
  body?: object,
  { signal, revision }: { signal?: AbortSignal; revision?: string } = {},
): Promise<T> {
  const response = await privateRequest(`admin/${path}`, {
    method,
    signal,
    headers: {
      ...(body && { "Content-Type": "application/json" }),
      ...(revision && { "If-Match": `"${revision}"` }),
    },
    body: body && JSON.stringify(body),
  });
  if (response.status === 401) {
    throw new SessionExpired();
  }
  if (response.status === 412 || (revision && response.status === 404))
    throw new RecordChanged("This record changed or was removed. Refresh to see the latest fleet.");
  return readResult<T>(response, "Couldn’t load the response. Check your connection and retry.");
}
