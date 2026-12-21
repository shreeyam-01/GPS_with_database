import type { FleetVehicle, SuggestionManager } from "@aayo/transit";
import { useQuery } from "@tanstack/react-query";
import { Building2, ExternalLink, Printer, UserRound } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useNetwork } from "../rider/network";
import { remoteSite, suggestionLink } from "../suggestions/links";
import { request, SessionExpired } from "./api";

type Props = {
  vehicle: FleetVehicle;
  close: () => void;
  refresh: () => void;
  onExpired: () => void;
};
type Response = { link: SuggestionManager | null };
const stamp = new Intl.DateTimeFormat("en-US", {
  timeZone: "Asia/Kathmandu",
  dateStyle: "medium",
  timeStyle: "short",
});

export function SuggestionSetup({ vehicle, close, refresh, onExpired }: Props) {
  const { network, index } = useNetwork();
  const [company, setCompany] = useState(false);
  const [office, setOffice] = useState("");
  const [username, setUsername] = useState("");
  const [review, setReview] = useState(false);
  const [remove, setRemove] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const path = `vehicles/${encodeURIComponent(vehicle.id)}/suggestions`;
  const query = useQuery({
    queryKey: ["admin", "suggestions", vehicle.id],
    queryFn: ({ signal }) => request<Response>(path, "GET", undefined, { signal }),
    refetchInterval: (q) => (q.state.data?.link?.expiresAt ? 4000 : 10_000),
    gcTime: 0,
    retry: false,
    networkMode: "always",
  });
  const link = query.data?.link;
  const current = link?.vehicle ?? vehicle;
  const name = company ? `Fleet office: ${office.trim()}` : "Vehicle driver";
  const line = index.lines.get(current.routeId);
  useLayoutEffect(() => {
    const node = dialog.current;
    node?.showModal();
    return () => node?.close();
  }, []);
  useEffect(() => {
    if (query.error instanceof SessionExpired) onExpired();
  }, [query.error, onExpired]);
  useEffect(() => {
    if (!link?.id && !review && !remove && !error) return;
    title.current?.focus();
    if (dialog.current) dialog.current.scrollTop = 0;
  }, [link?.id, review, remove, error]);
  async function submit() {
    if (pending) return;
    setError("");
    if (!link && !review) {
      setReview(true);
      return;
    }
    if (link && remove !== link.id) {
      setRemove(link.id);
      return;
    }
    setPending(true);
    try {
      if (link) {
        await request(path, "DELETE", undefined, { revision: link.id });
        close();
        return;
      }
      await request(
        path,
        "POST",
        { username: username.trim(), office: company ? office.trim() : null },
        { revision: vehicle.revision },
      );
      setReview(false);
      setOffice("");
      setUsername("");
      await query.refetch();
      refresh();
    } catch (err) {
      if (err instanceof SessionExpired) return onExpired();
      setError((err as Error).message);
      setRemove("");
      setReview(false);
      await query.refetch();
    } finally {
      setPending(false);
    }
  }
  const active = link && link.expiresAt === null;
  function cancel() {
    if (pending) return;
    if (!remove && !review) return close();
    setError("");
    setRemove("");
    setReview(false);
  }
  return (
    <dialog
      className="aa-card aa-dialog aa-suggestion"
      ref={dialog}
      aria-labelledby="aa-inbox-title"
      onCancel={(e) => {
        e.preventDefault();
        cancel();
      }}
    >
      <h2 id="aa-inbox-title" ref={title} tabIndex={-1}>
        Private suggestions
      </h2>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <fieldset disabled={pending}>
          <div>
            <strong>
              {current.name} · {line?.route.code ?? current.routeId}
            </strong>
            <small>
              {current.id}
              {vehicle.simulated ? " · Simulation resets on restart" : ""}
            </small>
          </div>
          {query.isPending ? (
            <p role="status">Checking recipient…</p>
          ) : query.isError ? (
            <div className="aa-retry">
              <p role="alert">Couldn’t check this vehicle.</p>
              <button type="button" onClick={() => void query.refetch()}>
                Retry
              </button>
            </div>
          ) : link ? (
            <>
              <div className="aa-guide">
                <strong>{link.office ? `${link.office} · Fleet office` : "Vehicle driver"}</strong>
                <span>@{link.username}</span>
                {active ? (
                  <p role="status">Ready for suggestions</p>
                ) : (
                  <p>
                    Waiting for acceptance. Ask the recipient to open{" "}
                    <strong>Account → Suggestion inbox</strong> by{" "}
                    {stamp.format(link.expiresAt ?? 0)} NPT.
                  </p>
                )}
              </div>
              {remove === link.id ? (
                <p>
                  {active
                    ? "Disconnect this recipient? Printed signs will stop working. Only this recipient keeps access to earlier notes."
                    : "Cancel this invitation? The recipient won’t be able to accept it."}
                </p>
              ) : active ? (
                <>
                  <p>
                    Only this inbox receives notes. Replace the sign when the recipient changes.
                  </p>
                  <div className="aa-sign-links">
                    <a href={suggestionLink(vehicle.id, link.id)} target="_blank" rel="noreferrer">
                      <ExternalLink />
                      Passenger form
                    </a>
                    <a
                      href={suggestionLink(vehicle.id, link.id, true)}
                      target="_blank"
                      rel="noreferrer"
                    >
                      <Printer />
                      {remoteSite(network.demo) ? "Print vehicle sign" : "Preview vehicle sign"}
                    </a>
                  </div>
                </>
              ) : (
                <p>
                  The recipient must accept on their own device. You can manage the link here
                  without seeing any notes.
                </p>
              )}
            </>
          ) : review ? (
            <>
              <div className="aa-guide">
                <strong>Invite @{username.trim()}</strong>
                <span>{name}</span>
              </div>
              <p>
                Confirm this person is authorized. Riders see{" "}
                {company ? "the office name" : "“This vehicle’s driver”"}. Only the recipient’s
                browser can open their suggestions.
              </p>
            </>
          ) : (
            <>
              <p>
                Choose one inbox. Riders see who receives their note. There are no public reviews or
                scores.
              </p>
              <div className="aa-switch">
                <button type="button" aria-pressed={!company} onClick={() => setCompany(false)}>
                  <UserRound />
                  Driver
                </button>
                <button type="button" aria-pressed={company} onClick={() => setCompany(true)}>
                  <Building2 />
                  Fleet office
                </button>
              </div>
              {company && (
                <label>
                  Public company name
                  <input
                    required
                    minLength={2}
                    maxLength={60}
                    value={office}
                    onChange={(e) => setOffice(e.target.value)}
                  />
                </label>
              )}
              <label>
                Recipient username
                <input
                  required
                  minLength={3}
                  maxLength={32}
                  autoComplete="off"
                  spellCheck={false}
                  autoCapitalize="none"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                />
              </label>
              <p>
                Use the {company ? "office’s" : "driver’s"} own Aayo account. They can sign up first
                at <strong>/inbox</strong>, then accept the invitation within 48 hours.
              </p>
            </>
          )}
          {error && <p role="alert">{error}</p>}
          <div className="aa-footer">
            <button type="button" onClick={cancel}>
              {review || remove ? "Back" : link ? "Done" : "Cancel"}
            </button>
            {query.isSuccess && (
              <button
                type="submit"
                className={link ? (remove === link.id ? "aa-delete" : "aa-danger") : "aa-primary"}
              >
                {pending
                  ? "Working…"
                  : link
                    ? remove === link.id
                      ? active
                        ? "Confirm disconnect"
                        : "Confirm cancellation"
                      : active
                        ? "Disconnect"
                        : "Cancel invite"
                    : review
                      ? "Send invitation"
                      : "Review invitation"}
              </button>
            )}
          </div>
        </fieldset>
      </form>
    </dialog>
  );
}
