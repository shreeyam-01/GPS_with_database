import type { Account, Preferences, Session } from "@aayo/transit";
import { useMutation, useMutationState, useQuery, useQueryClient } from "@tanstack/react-query";
import { createContext, type ReactNode, useContext, useEffect, useState } from "react";
import { useOnline } from "../online";
import { privateRequest, readResult } from "../private-api";
import { sessionQuery } from "../queries";
import {
  applyEdit,
  capacityMessage,
  type Edit,
  exceedsCapacity,
  savePreferences,
} from "./preferences";

const sessionKey = sessionQuery.queryKey;
const saveKey = ["preferences"];
const fallback = "Check your connection and try again.";
type Change = Edit & { username: string };

export async function accountRequest<T>(
  path: string,
  method: "POST" | "PUT" | "DELETE",
  body?: object,
) {
  const result = await privateRequest(path, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body && JSON.stringify(body),
  });
  return readResult<T>(result, fallback);
}

async function putPreferences(username: string, preferences: Preferences, revision: string) {
  const header = "X-Aayo-Preference-Revision";
  const response = await privateRequest("preferences", {
    method: "PUT",
    headers: { "Content-Type": "application/json", "X-Aayo-User": username, [header]: revision },
    body: JSON.stringify(preferences),
  });
  if (response.status === 409) {
    const conflict = (await response.json().catch(() => null)) as {
      current?: Account;
      message?: unknown;
    } | null;
    if (conflict?.current) return { current: conflict.current };
    throw new Error(typeof conflict?.message === "string" ? conflict.message : fallback);
  }
  const preferencesSaved = await readResult<Preferences>(response, fallback);
  const preferenceRevision = response.headers.get(header);
  if (!preferenceRevision) throw new Error(fallback);
  return { preferences: preferencesSaved, preferenceRevision };
}

const guideKey = "aayo:guide-language";

function guestSettings(guideLanguage?: Preferences["language"]): Preferences {
  let language = guideLanguage ?? "en";
  let saved: string[] = [];
  try {
    saved = [...new Set((localStorage.getItem("aayo:saved") ?? "").split(",").filter(Boolean))];
    const choice =
      localStorage.getItem("aayo:language") ?? guideLanguage ?? sessionStorage.getItem(guideKey);
    language = choice === "ne" ? "ne" : "en";
  } catch {
    // Private browsers may block storage. The map and in-memory favorites still work.
  }
  return { saved, language, recent: [], homeStop: null, mode: "all" };
}

function useSession(guideLanguage?: Preferences["language"]) {
  const client = useQueryClient();
  const [guest, setGuest] = useState(() => guestSettings(guideLanguage));
  // Carry the guide's default across full-page links in this tab. Only an
  // explicit language toggle changes a saved guest or account preference.
  useEffect(() => {
    if (!guideLanguage) return;
    try {
      sessionStorage.setItem(guideKey, guideLanguage);
    } catch {
      // The current page can still use the guide's language without storage.
    }
  }, [guideLanguage]);
  const [saveError, setSaveError] = useState<string | null>(null);
  const query = useQuery({
    ...sessionQuery,
    refetchOnWindowFocus: "always",
    refetchInterval: (q) => (q.state.data?.authenticated ? 60_000 : false),
  });
  const session = query.data;
  const user = session?.user;
  const online = useOnline();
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
    mutationFn: async ({ username, ...edit }: Change) => {
      await client.cancelQueries({ queryKey: sessionKey });
      const current = client.getQueryData<Session>(sessionKey)?.user;
      if (!current || current.username !== username) throw new Error("Sign in again to save.");
      const saved = await savePreferences(current, edit, (preferences, revision) =>
        putPreferences(username, preferences, revision),
      );
      await client.cancelQueries({ queryKey: sessionKey });
      client.setQueryData<Session>(sessionKey, (prev) =>
        prev?.user?.username === username ? { ...prev, user: { ...prev.user, ...saved } } : prev,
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
  let preferences = user?.preferences ?? guest;
  for (const edit of pending) {
    if (edit.username === user?.username) preferences = applyEdit(preferences, edit);
  }
  async function update(changes: Partial<Preferences>) {
    setSaveError(null);
    if (changes.saved && exceedsCapacity(preferences.saved, changes.saved)) {
      setSaveError(capacityMessage);
      throw new Error(capacityMessage);
    }
    if (user) return save.mutateAsync({ username: user.username, before: preferences, changes });
    if (!session && !(query.isError && !online)) {
      setSaveError("Couldn’t confirm your account. Try again.");
      throw new Error(fallback);
    }
    setGuest((previous) => ({ ...previous, ...changes }));
    try {
      if (changes.saved) localStorage.setItem("aayo:saved", changes.saved.join(","));
      if (changes.language) localStorage.setItem("aayo:language", changes.language);
    } catch {
      setSaveError(
        (changes.language ?? preferences.language) === "ne"
          ? "ब्राउजरमा राख्न सकिएन। पृष्ठ फेरि लोड गरेपछि परिवर्तन हराउनेछ।"
          : "Storage is disabled. Changes will last until you reload.",
      );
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
    offlineAccount: !!user && !online,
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
export function AccountProvider({
  children,
  guideLanguage,
}: {
  children: ReactNode;
  guideLanguage?: Preferences["language"];
}) {
  const state = useSession(guideLanguage);
  return <Accounts.Provider value={state}>{children}</Accounts.Provider>;
}

export function useAccount() {
  const value = useContext(Accounts);
  if (!value) throw new Error("Missing account provider");
  return value;
}
