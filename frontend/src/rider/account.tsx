import type { Preferences, Session } from "@aayo/transit";
import { useMutation, useMutationState, useQuery, useQueryClient } from "@tanstack/react-query";
import { createContext, type ReactNode, useContext, useEffect, useState } from "react";

const sessionKey = ["session"];
const saveKey = ["preferences"];
const fallback = "Check your connection and try again.";
type Change = { username: string; changes: Partial<Preferences> };

async function read<T>(path: string, init: RequestInit): Promise<T> {
  const result = await fetch(`/api/${path}`, {
    cache: "no-store",
    credentials: "same-origin",
    ...init,
    signal: init.signal
      ? AbortSignal.any([init.signal, AbortSignal.timeout(12_000)])
      : AbortSignal.timeout(12_000),
  });
  const body = await result.json().catch(() => null);
  if (!result.ok || !body) throw new Error(body?.message || fallback);
  return body;
}

export function accountRequest<T>(
  path: string,
  method: "POST" | "PUT" | "DELETE",
  body?: object,
  owner?: string,
) {
  return read<T>(path, {
    method,
    headers: { "Content-Type": "application/json", ...(owner && { "X-Aayo-User": owner }) },
    body: body && JSON.stringify(body),
  });
}

function guestSettings(): Preferences {
  let language: Preferences["language"] = "en";
  let saved: string[] = [];
  try {
    language = localStorage.getItem("aayo:language") === "ne" ? "ne" : "en";
    saved = (localStorage.getItem("aayo:saved") ?? "").split(",").filter(Boolean);
  } catch {
    // Private browsers may block storage. The map and in-memory favorites still work.
  }
  return { saved, language, recent: [], homeStop: null, mode: "all" };
}

function useSession() {
  const client = useQueryClient();
  const [guest, setGuest] = useState(guestSettings);
  const [saveError, setSaveError] = useState<string | null>(null);
  const query = useQuery({
    queryKey: sessionKey,
    queryFn: ({ signal }) => read<Session>("session", { signal }),
    retry: false,
    refetchOnWindowFocus: "always",
    refetchInterval: (q) => (q.state.data?.authenticated ? 60_000 : false),
    networkMode: "always",
  });
  const session = query.data;
  const user = session?.user;
  const refresh = async () => {
    await client.invalidateQueries({ queryKey: sessionKey });
  };
  useEffect(() => {
    // Reload a restored tab before showing a previous operator's cached dashboard.
    const restored = (event: PageTransitionEvent) => {
      if (event.persisted) window.location.reload();
    };
    window.addEventListener("pageshow", restored);
    return () => window.removeEventListener("pageshow", restored);
  }, []);
  const save = useMutation({
    mutationKey: saveKey,
    scope: { id: "account-preferences" },
    networkMode: "always",
    gcTime: 0,
    mutationFn: async ({ username, changes }: Change) => {
      await client.cancelQueries({ queryKey: sessionKey });
      const current = client.getQueryData<Session>(sessionKey)?.user;
      if (!current || current.username !== username) throw new Error("Sign in again to save.");
      const preferences = await accountRequest<Preferences>(
        "preferences",
        "PUT",
        {
          ...current.preferences,
          ...changes,
        },
        username,
      );
      await client.cancelQueries({ queryKey: sessionKey });
      client.setQueryData<Session>(sessionKey, (prev) =>
        prev?.user?.username === username ? { ...prev, user: { ...prev.user, preferences } } : prev,
      );
    },
    onError: async (err) => {
      setSaveError(err.message || fallback);
      await refresh();
    },
  });
  // Render optimistic changes immediately, but send each write against the last confirmed
  // version. A failed update falls out of this list without discarding the next edit.
  const pending = useMutationState({
    filters: { mutationKey: saveKey, status: "pending" },
    select: (m) => m.state.variables as Change,
  });
  const preferences = { ...(user?.preferences ?? guest) };
  for (const { username, changes } of pending) {
    if (username === user?.username) Object.assign(preferences, changes);
  }
  async function update(changes: Partial<Preferences>) {
    setSaveError(null);
    if (user) return save.mutateAsync({ username: user.username, changes });
    if (!session) {
      setSaveError("Couldn’t confirm your account. Try again.");
      throw new Error(fallback);
    }
    setGuest((previous) => ({ ...previous, ...changes }));
    try {
      if (changes.saved) localStorage.setItem("aayo:saved", changes.saved.join(","));
      if (changes.language) localStorage.setItem("aayo:language", changes.language);
    } catch {
      setSaveError("Storage is disabled. Changes will last until you reload.");
    }
  }
  async function logout() {
    const data = await accountRequest<Session>("session", "DELETE");
    await client.cancelQueries({ queryKey: sessionKey });
    client.setQueryData(sessionKey, data);
    client.removeQueries({ queryKey: ["admin"] });
    setSaveError(null);
  }
  return {
    session,
    loading: query.isPending,
    error: query.error?.message ?? null,
    preferences,
    guestSaved: guest.saved,
    update,
    refresh,
    logout,
    saveError,
    dismissError: () => setSaveError(null),
  };
}

const Accounts = createContext<ReturnType<typeof useSession> | null>(null);
export function AccountProvider({ children }: { children: ReactNode }) {
  const state = useSession();
  return <Accounts.Provider value={state}>{children}</Accounts.Provider>;
}

export function useAccount() {
  const value = useContext(Accounts);
  if (!value) throw new Error("Missing account provider");
  return value;
}
