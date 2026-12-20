import type { Fleet, Network, Session } from "@aayo/transit";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, LogOut, Map as MapIcon, RefreshCw } from "lucide-react";
import { useEffect, useState } from "react";
import { request, SessionExpired } from "./api";
import { Dashboard } from "./Dashboard";
import "./admin.css";

const sessionKey = ["admin", "session"];
const fleetKey = ["admin", "fleet"];

export default function Admin({ network }: { network: Network }) {
  const client = useQueryClient();
  const session = useQuery({
    queryKey: sessionKey,
    queryFn: ({ signal }) => request<Session>("session", "GET", undefined, signal),
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: false,
  });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  function signedOut(expired: boolean) {
    client.removeQueries({ queryKey: fleetKey });
    client.setQueryData<Session>(sessionKey, {
      authenticated: false,
      demoLogin: session.data?.demoLogin ?? false,
    });
    setError(expired ? "Your session expired. Sign in again." : "");
  }

  async function authenticate(password?: string) {
    setBusy(true);
    setError("");
    try {
      if (password === undefined) {
        await request("session", "DELETE");
        signedOut(false);
      } else {
        await request("session", "POST", { password });
        await client.invalidateQueries({ queryKey: sessionKey });
      }
    } catch (e) {
      if (e instanceof SessionExpired) signedOut(false);
      else setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const { authenticated, demoLogin } = session.data ?? {};
  return (
    <div className="aayo-admin">
      <header>
        <div className="aa-width aa-bar">
          <div className="aa-brand">
            <img src="/aayo.svg" width="32" height="32" alt="" />
            Aayo
          </div>
          <span className="aa-label">Operator</span>
          <a href="/">
            <MapIcon />
            Rider map
          </a>
          {authenticated && (
            <button type="button" disabled={busy} onClick={() => authenticate()}>
              <LogOut />
              Sign out
            </button>
          )}
        </div>
      </header>
      <main className="aa-width">
        {session.isPending ? (
          <p role="status">Checking session…</p>
        ) : session.isError ? (
          <Retry message={session.error.message} retry={session.refetch} />
        ) : authenticated ? (
          <>
            {error && <p role="alert">{error}</p>}
            <Operator network={network} onExpired={() => signedOut(true)} />
          </>
        ) : (
          <section className="aa-login aa-card">
            <svg className="aa-lines" aria-hidden="true" viewBox="0 0 400 94" fill="none">
              <g strokeWidth="6">
                <path stroke="#c2d7ff" d="M-4 18H97Q111 18 121 28L157 64Q167 74 181 74H405" />
                <path stroke="#38b7a2" d="M280 -6V33Q280 46 270 56L226 100" />
                <path stroke="#155bea" d="M-4 74H90Q104 74 114 64L150 28Q160 18 174 18H405" />
              </g>
              <g stroke="#152439" strokeWidth="3" fill="white">
                <circle cx="49" cy="74" r="6" />
                <circle cx="135" cy="43" r="7" />
                <circle cx="206" cy="18" r="6" />
                <circle cx="280" cy="18" r="7" />
                <circle cx="252" cy="74" r="7" />
                <circle cx="351" cy="74" r="6" />
              </g>
            </svg>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const data = new FormData(e.currentTarget);
                void authenticate(String(data.get("password") ?? ""));
              }}
            >
              <h1>Operator sign in</h1>
              <p>Manage vehicles, GPS devices and live feeds.</p>
              {!demoLogin && (
                <label>
                  Password
                  <input type="password" name="password" autoComplete="current-password" required />
                </label>
              )}
              {error && <p role="alert">{error}</p>}
              <button type="submit" className="aa-primary" disabled={busy}>
                {busy ? "Signing in…" : demoLogin ? "Sign in to demo" : "Sign in"} <ArrowRight />
              </button>
            </form>
          </section>
        )}
      </main>
    </div>
  );
}

function Retry({ message, retry }: { message: string; retry: () => void }) {
  return (
    <div className="aa-retry">
      <p role="alert">{message}</p>
      <button type="button" onClick={retry}>
        <RefreshCw />
        Retry
      </button>
    </div>
  );
}

function Operator({ network, onExpired }: { network: Network; onExpired: () => void }) {
  const fleet = useQuery({
    queryKey: fleetKey,
    queryFn: ({ signal }) => request<Fleet>("fleet", "GET", undefined, signal),
    refetchInterval: 10_000,
    gcTime: 0,
    retry: false,
  });
  const expired = fleet.error instanceof SessionExpired;
  useEffect(() => {
    if (expired) onExpired();
  }, [expired, onExpired]);
  if (expired) return null;
  return (
    <>
      {fleet.isPending && <p role="status">Loading fleet…</p>}
      {fleet.isError && (
        <Retry
          message={`${fleet.data ? "Showing last update. " : ""}${fleet.error.message}`}
          retry={fleet.refetch}
        />
      )}
      {fleet.data && (
        <Dashboard
          network={network}
          fleet={fleet.data}
          refresh={fleet.refetch}
          onExpired={onExpired}
        />
      )}
    </>
  );
}
