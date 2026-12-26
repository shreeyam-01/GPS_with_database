import type { Account, SuggestionInvitation, SuggestionNote, SuggestionPage } from "@aayo/transit";
import { useQuery } from "@tanstack/react-query";
import { EyeOff, MailOpen, RefreshCw, Trash2, Inbox as Tray } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Page } from "../account/Page";
import { reveal, showFeedback } from "../focus";
import { useLanguage } from "../rider/language";
import { enrol, readingKey } from "./keys";
import { unseal } from "./notes";
import { Vehicle } from "./Vehicle";

async function inbox<T>(
  username: string,
  path: string,
  method = "GET",
  body?: object,
  signal?: AbortSignal,
): Promise<T> {
  const timeout = AbortSignal.timeout(12_000);
  const response = await fetch(`/api/inbox/${path}`, {
    method,
    credentials: "same-origin",
    mode: "same-origin",
    redirect: "error",
    cache: "no-store",
    referrerPolicy: "origin",
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    headers: { "X-Aayo-User": username, ...(body && { "Content-Type": "application/json" }) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (response.status === 401) window.location.replace("/login?next=%2Finbox");
  if (response.status === 403) window.location.replace("/inbox");
  if (!response.ok) throw new Error("Check account and connection.");
  return response.json();
}
const secondary = "account-link border border-line";

export default function Inbox({ user }: { user: Account }) {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const query = useQuery({
    queryKey: ["inbox", user.username, "links"],
    queryFn: ({ signal }) =>
      inbox<SuggestionInvitation[]>(user.username, "links", "GET", undefined, signal),
    enabled: user.role === "user" && !open,
    networkMode: "always",
    gcTime: 0,
    retry: false,
  });
  const links = query.data;
  const title = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    if (!open) return;
    const lock = () => setOpen(false);
    const hide = () => {
      if (document.visibilityState !== "visible") lock();
    };
    const timer = window.setTimeout(lock, 120_000);
    window.addEventListener("pagehide", lock);
    document.addEventListener("visibilitychange", hide);
    hide();
    return () => {
      clearTimeout(timer);
      window.removeEventListener("pagehide", lock);
      document.removeEventListener("visibilitychange", hide);
    };
  }, [open]);
  return (
    <Page>
      <section className="account-card grid w-full max-w-xl gap-4 p-5 [overflow-wrap:anywhere] sm:gap-5 sm:p-8">
        <div className="flex items-center gap-3">
          <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-blue-50 text-accent">
            <Tray />
          </span>
          <div>
            <h1 ref={title} tabIndex={-1}>
              {t("Suggestion inbox", "सुझाव पेटिका")}
            </h1>
            <a
              href="/account"
              className="inline-flex min-h-6 items-center text-sm font-medium text-accent underline underline-offset-2"
            >
              {user.username} · {t("Account", "खाता")}
            </a>
          </div>
        </div>
        {user.role === "admin" ? (
          <p>
            {t(
              "The fleet dashboard can invite a recipient. Use a separate driver or office account to read suggestions.",
              "सञ्चालकले निमन्त्रणा पठाउन सक्नुहुन्छ। पढ्नका लागि चालक वा कार्यालयको छुट्टै खाता प्रयोग गर्नुहोस्।",
            )}
          </p>
        ) : open ? (
          <>
            <button
              type="button"
              className={secondary}
              onClick={() => {
                setOpen(false);
                title.current?.focus();
              }}
            >
              <EyeOff />
              {t("Hide notes", "सुझाव लुकाउनुहोस्")}
            </button>
            <Reading username={user.username} />
          </>
        ) : (
          <>
            <div className="grid gap-3">
              <p className="text-muted">
                {t(
                  "Read only when parked. Notes stay in your inbox for 30 days. They hide after two minutes or when you leave this screen.",
                  "सवारी रोकेपछि मात्र पढ्नुहोस्। सुझाव ३० दिनसम्म रहन्छन्। दुई मिनेटमा वा स्क्रिन छोड्दा सुझाव लुक्छन्।",
                )}
              </p>
              <button
                type="button"
                className="primary"
                onClick={() => {
                  setNotice("");
                  setOpen(true);
                  title.current?.focus();
                }}
              >
                <MailOpen />
                {t("Read suggestions", "सुझाव पढ्नुहोस्")}
              </button>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
              <h2>{t("Vehicles", "सवारीहरू")}</h2>
              <button
                type="button"
                className="account-link"
                disabled={query.isFetching}
                onClick={() => void query.refetch()}
              >
                <RefreshCw />
                {t("Refresh", "ताजा गर्नुहोस्")}
              </button>
            </div>
            {notice && (
              <p role="status" tabIndex={-1} ref={reveal} className="font-medium text-emerald-800">
                {notice}
              </p>
            )}
            {query.isError ? (
              <p ref={showFeedback} role="alert">
                {t(
                  "Couldn’t load invitations. Check your connection and refresh.",
                  "निमन्त्रणा देखाउन सकिएन। इन्टरनेट जाँचेर ताजा गर्नुहोस्।",
                )}
              </p>
            ) : !links ? (
              <p role="status">{t("Loading…", "लोड हुँदैछ…")}</p>
            ) : links.length === 0 ? (
              <p className="text-muted">
                {t(
                  "No vehicles linked. To receive suggestions, give your username to the fleet operator and refresh here. Never share your password.",
                  "कुनै सवारी जोडिएको छैन। सुझाव पाउन सञ्चालकलाई आफ्नो प्रयोगकर्ता नाम मात्र दिनुहोस् र यहाँ ताजा गर्नुहोस्। पासवर्ड नदिनुहोस्।",
                )}
              </p>
            ) : (
              links.map((link) => (
                <Invitation
                  key={link.id}
                  username={user.username}
                  link={link}
                  done={async (message) => {
                    setNotice(message);
                    await query.refetch();
                  }}
                />
              ))
            )}
          </>
        )}
      </section>
    </Page>
  );
}

function Invitation({
  username,
  link,
  done,
}: {
  username: string;
  link: SuggestionInvitation;
  done: (message: string) => Promise<void>;
}) {
  const { t } = useLanguage();
  const [busy, setBusy] = useState(false);
  const [closing, setClosing] = useState(false);
  const disconnect = useRef<HTMLButtonElement>(null);
  const [error, setError] = useState("");
  const waiting = link.expiresAt !== null;
  async function change(accept: boolean) {
    if (busy) return;
    setError("");
    setBusy(true);
    try {
      const path = `links/${link.id}`;
      if (accept) {
        let publicKey: Awaited<ReturnType<typeof enrol>>;
        try {
          publicKey = await enrol(link.id);
        } catch {
          setError(
            t(
              "Can’t store the reading key here. Try your regular browser with site storage enabled.",
              "पढ्ने साँचो राख्न सकिएन। भण्डारण अनुमति भएको आफ्नै ब्राउजर प्रयोग गर्नुहोस्।",
            ),
          );
          return;
        }
        await inbox(username, path, "POST", { vehicle: link.vehicle, publicKey });
      } else await inbox(username, path, "DELETE");
      setClosing(false);
      await done(
        accept
          ? t("Ready to receive suggestions here.", "अब यहाँ सुझाव प्राप्त गर्न सकिन्छ।")
          : waiting
            ? t("Invitation declined.", "निमन्त्रणा अस्वीकार गरियो।")
            : t(
                "Disconnected. Earlier notes remain private.",
                "सम्बन्ध हटाइयो। पुराना सुझाव निजी नै रहन्छन्।",
              ),
      );
    } catch {
      setError(
        t(
          "Couldn’t confirm the change. Refresh and check this vehicle again.",
          "परिवर्तन पुष्टि भएन। ताजा गरेर सवारी फेरि जाँच्नुहोस्।",
        ),
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <fieldset disabled={busy} className="grid gap-3">
      <legend className="mb-2 font-semibold">
        {waiting ? t("Invitation", "निमन्त्रणा") : t("Receiving suggestions", "सुझाव प्राप्त हुँदैछ")}
      </legend>
      <Vehicle link={link} />
      {waiting ? (
        <p className="text-muted">
          {t(
            "Accept only if this is your vehicle or office. Only this browser can read these notes. Clearing site data or losing this device loses access. Use a private device and a regular browser window.",
            "आफ्नै सवारी वा कार्यालय भए मात्र स्वीकार गर्नुहोस्। सुझाव यही ब्राउजरमा मात्र पढ्न सकिन्छ। साइटका डाटा मेट्दा वा उपकरण हराउँदा पुराना सुझाव पढ्न सकिँदैन। आफ्नै उपकरणको सामान्य ब्राउजर प्रयोग गर्नुहोस्।",
          )}
        </p>
      ) : (
        <p className="text-muted">
          {t(
            "Use the browser that accepted this invitation. Disconnect when this vehicle is no longer yours.",
            "निमन्त्रणा स्वीकार गरेको ब्राउजर प्रयोग गर्नुहोस्। यो सवारीको जिम्मेवारी सकिएपछि सम्बन्ध हटाउनुहोस्।",
          )}
        </p>
      )}
      {error && (
        <p role="alert" ref={showFeedback} className="text-red-800">
          {error}
        </p>
      )}
      {closing ? (
        <div className="grid gap-2" ref={showFeedback}>
          <p>
            {t(
              "Stop new suggestions for this vehicle? Its printed link will stop working.",
              "यो सवारीका नयाँ सुझाव रोक्ने हो? छापिएको लिङ्कले काम गर्न छोड्नेछ।",
            )}
          </p>
          <button type="button" className="account-danger" onClick={() => void change(false)}>
            {t("Confirm disconnect", "सम्बन्ध हटाउने पुष्टि गर्नुहोस्")}
          </button>
          <button
            type="button"
            className="account-link"
            ref={reveal}
            onClick={() => {
              setClosing(false);
              requestAnimationFrame(() => reveal(disconnect.current));
            }}
          >
            {t("Cancel", "रद्द गर्नुहोस्")}
          </button>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          {waiting && (
            <button type="button" className="primary grow" onClick={() => void change(true)}>
              {busy
                ? t("Working…", "पर्खनुहोस्…")
                : t("Accept on this device", "यही उपकरणमा स्वीकार गर्नुहोस्")}
            </button>
          )}
          <button
            type="button"
            className="account-link"
            ref={disconnect}
            onClick={() => (waiting ? void change(false) : setClosing(true))}
          >
            {waiting
              ? t("Decline", "अस्वीकार गर्नुहोस्")
              : t("Disconnect vehicle", "सवारीसँगको सम्बन्ध हटाउनुहोस्")}
          </button>
        </div>
      )}
    </fieldset>
  );
}

type ReadNote = Pick<SuggestionNote, "vehicleId" | "routeId" | "day" | "id"> & {
  text?: string;
  missing?: boolean;
};
async function read(note: SuggestionNote): Promise<ReadNote> {
  const { vehicleId, routeId, day, id } = note;
  const summary = { vehicleId, routeId, day, id };
  try {
    const key = await readingKey(note.boxId);
    return key ? { ...summary, text: await unseal(note, key) } : { ...summary, missing: true };
  } catch {
    return summary;
  }
}

// Decrypt only after an explicit action. Keep clear text out of the query
// cache, URLs, storage and notifications. Unmount this view on hide.
function Reading({ username }: { username: string }) {
  const { t } = useLanguage();
  const [notes, setNotes] = useState<ReadNote[]>();
  const [next, setNext] = useState<string | null>(null);
  const [cursors, setCursors] = useState<string[]>([]);
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState(false);
  const [saving, setSaving] = useState(false);
  const first = useRef<HTMLDivElement>(null);
  const [deleted, setDeleted] = useState<number>();
  const nextNote = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    if (deleted !== undefined) reveal(nextNote.current ?? first.current);
  }, [deleted]);
  function turnPage(next: string[]) {
    setDeleted(undefined);
    setCursors(next);
    first.current?.focus({ preventScroll: true });
    first.current?.scrollIntoView({ block: "start" });
  }
  useEffect(() => {
    const controller = new AbortController();
    const before = cursors.at(-1);
    const url = before ? `notes?before=${encodeURIComponent(before)}` : "notes";
    setError(false);
    setNotes(undefined);
    setConfirm("");
    setNext(null);
    void inbox<SuggestionPage>(username, url, "GET", undefined, controller.signal)
      .then(async (page) => {
        const result = await Promise.all(page.notes.map(read));
        if (!controller.signal.aborted) {
          setNotes(result);
          setNext(page.next);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(true);
      });
    return () => controller.abort();
  }, [cursors, username]);
  async function remove(id: string, index: number) {
    setSaving(true);
    try {
      await inbox(username, `notes/${id}`, "DELETE");
      setDeleted(index);
      setNotes((list) => list?.filter((note) => note.id !== id));
      setConfirm("");
      setError(false);
    } catch {
      setError(true);
    } finally {
      setSaving(false);
    }
  }
  return (
    <>
      <div ref={first} tabIndex={-1} className="text-sm font-semibold text-muted">
        {t(`Suggestions · page ${cursors.length + 1}`, `सुझाव · पृष्ठ ${cursors.length + 1}`)}
        {deleted !== undefined && (
          <span role="status"> · {t("Note deleted.", "सुझाव मेटाइयो।")}</span>
        )}
      </div>
      {error ? (
        <p ref={showFeedback} role="alert">
          {t(
            "Couldn’t confirm the latest notes. Check your connection and refresh.",
            "पछिल्ला सुझाव पुष्टि भएनन्। इन्टरनेट जाँचेर ताजा गर्नुहोस्।",
          )}
        </p>
      ) : !notes ? (
        <p role="status">{t("Opening notes…", "सुझाव खोलिँदै छ…")}</p>
      ) : (
        notes.length === 0 && <p role="status">{t("No suggestions here.", "यहाँ कुनै सुझाव छैन।")}</p>
      )}
      {notes?.map((note, index) => (
        <article key={note.id} className="grid gap-3 rounded-2xl bg-soft p-4 print:hidden">
          <h2
            tabIndex={-1}
            ref={
              deleted !== undefined && index === Math.min(deleted, notes.length - 1)
                ? nextNote
                : undefined
            }
            className="flex flex-wrap justify-between gap-2"
          >
            <span>
              {note.vehicleId} · {note.routeId}
            </span>
            <time dateTime={note.day} className="text-sm font-medium text-muted">
              {note.day}
            </time>
          </h2>
          {note.text ? (
            <p className="whitespace-pre-wrap text-base" dir="auto">
              {note.text}
            </p>
          ) : (
            <p className="text-muted">
              {note.missing
                ? t(
                    "Open this note on the browser where you accepted the invitation.",
                    "यो सुझाव निमन्त्रणा स्वीकार गरेको ब्राउजरमा खोल्नुहोस्।",
                  )
                : t("This note couldn’t be opened.", "यो सुझाव खोल्न सकिएन।")}
            </p>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            <button
              type="button"
              className="account-link"
              disabled={saving}
              onClick={({ currentTarget }) => {
                setDeleted(undefined);
                setConfirm(confirm === note.id ? "" : note.id);
                currentTarget.focus({ preventScroll: true });
                requestAnimationFrame(() => showFeedback(currentTarget.parentElement));
              }}
            >
              {confirm === note.id ? (
                t("Cancel", "रद्द गर्नुहोस्")
              ) : (
                <>
                  <Trash2 />
                  {t("Delete note", "सुझाव मेटाउनुहोस्")}
                </>
              )}
            </button>
            {confirm === note.id && (
              <button
                type="button"
                className="account-danger"
                disabled={saving}
                onClick={() => void remove(note.id, index)}
              >
                {t("Delete permanently", "सधैँका लागि मेटाउनुहोस्")}
              </button>
            )}
          </div>
        </article>
      ))}
      <div className="flex flex-wrap justify-between gap-2">
        <button
          type="button"
          className="account-link"
          disabled={saving}
          onClick={() => turnPage([])}
        >
          <RefreshCw />
          {t("Refresh", "ताजा गर्नुहोस्")}
        </button>
        {cursors.length > 0 && (
          <button
            type="button"
            className={secondary}
            disabled={saving}
            onClick={() => turnPage(cursors.slice(0, -1))}
          >
            {t("Newer", "नयाँ")}
          </button>
        )}
        {next && (
          <button
            type="button"
            className={secondary}
            disabled={saving}
            onClick={() => turnPage([...cursors, next])}
          >
            {t("Older", "पुराना")}
          </button>
        )}
      </div>
    </>
  );
}
