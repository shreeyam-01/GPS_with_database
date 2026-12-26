import { useQuery } from "@tanstack/react-query";
import { Download, RefreshCw } from "lucide-react";
import { useRef, useState } from "react";
import { focusHeading, reveal } from "../focus";
import { useAccount } from "../rider/account";
import { useLanguage } from "../rider/language";
import { type Field, type Kind, useLabels } from "./labels";

const queue = "/api/admin/contributions";
type Status = "pending" | "reviewed";
type Action = "review" | "dismiss";
type Batch = {
  items: {
    id: number;
    submittedAt: number;
    proposal: { kind: Kind } & Partial<Record<Field, string | number>>;
  }[];
  next: number | null;
};

async function request(path: string, signal?: AbortSignal, body?: object) {
  const timeout = AbortSignal.timeout(12_000);
  const res = await fetch(queue + path, {
    method: body ? "POST" : "GET",
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body && JSON.stringify(body),
    cache: "no-store",
    mode: "same-origin",
    redirect: "error",
    referrerPolicy: "origin",
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
  if (!res.ok) throw new Error(String(res.status));
  return res.json();
}

export function Review() {
  const { ne, t } = useLanguage();
  const { refresh } = useAccount();
  const { categories, fields } = useLabels();
  const [status, setStatus] = useState<Status>("pending");
  const [pages, setPages] = useState<number[]>([]);
  const after = pages.at(-1) ?? 0;
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<Action | "stale" | "failed">();
  const feedback = useRef<HTMLDivElement>(null);
  const query = useQuery<Batch>({
    queryKey: ["admin", "contributions", status, after],
    queryFn: ({ signal }) => request(`?status=${status}&after=${after}`, signal),
    retry: false,
    gcTime: 0,
    networkMode: "always",
  });
  const batch = query.isSuccess ? query.data : undefined;
  const date = new Intl.DateTimeFormat(ne ? "ne-NP" : "en-GB", {
    dateStyle: "medium",
    timeZone: "Asia/Kathmandu",
  });
  const pending = status === "pending";
  const busy = saving || query.isFetching;
  function show(state: Status, cursors: number[] = []) {
    setNotice(undefined);
    setPages(cursors);
    setStatus(state);
    feedback.current?.focus({ preventScroll: true });
    feedback.current?.scrollIntoView({ block: "start" });
  }
  async function decide(id: number, action: Action) {
    if (
      action === "dismiss" &&
      !window.confirm(
        t(
          "Dismiss this suggestion and erase its text?",
          "यो सुझाव अस्वीकार गरेर यसको विवरण मेटाउने हो?",
        ),
      )
    )
      return;
    setSaving(true);
    setNotice(undefined);
    try {
      await request(`/${id}`, undefined, { expected: status, action });
      setNotice(action);
    } catch (error) {
      setNotice(error instanceof Error && error.message === "409" ? "stale" : "failed");
      void refresh();
    } finally {
      await query.refetch();
      setSaving(false);
      reveal(feedback.current);
    }
  }
  return (
    <>
      <div>
        <h1 ref={focusHeading} tabIndex={-1}>
          {t("Route contributions", "मार्गसम्बन्धी सुझावहरू")}
        </h1>
        <p className="mt-2 text-muted">
          {t(
            "Verify each report with the operator. Reviewed suggestions are available for export for 30 days. Nothing is published automatically.",
            "हरेक सुझाव सञ्चालकसँग पुष्टि गर्नुहोस्। जाँचेका सुझाव ३० दिनसम्म डाउनलोड गर्न सकिन्छ। कुनै पनि सुझाव आफैँ प्रकाशित हुँदैन।",
          )}
        </p>
      </div>
      <div className="community-options">
        {(["pending", "reviewed"] as const).map((state) => (
          <button
            key={state}
            type="button"
            disabled={saving}
            aria-pressed={status === state}
            onClick={() => show(state)}
          >
            {state === "pending" ? t("Pending", "जाँच्न बाँकी") : t("Reviewed", "जाँचिएका")}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        <button
          className="account-link border border-line"
          type="button"
          disabled={busy}
          onClick={() => {
            setNotice(undefined);
            void query.refetch();
          }}
        >
          <RefreshCw />
          {t("Refresh", "फेरि हेर्नुहोस्")}
        </button>
        {!pending && batch && batch.items.length > 0 && (
          <a className="primary" href={`${queue}/export`} download>
            <Download />
            {t("Export all reviewed (JSON)", "जाँचिएका सबै डाउनलोड (JSON)")}
          </a>
        )}
      </div>
      <div tabIndex={-1} ref={feedback} aria-live="polite">
        {!!(pages.length || batch?.next) && (
          <p className="font-medium text-muted">
            {t(`Page ${pages.length + 1}`, `पृष्ठ ${pages.length + 1}`)}
          </p>
        )}
        {query.isError ? (
          <p role="alert">
            {t(
              "Couldn’t load reports. Check your sign-in and refresh.",
              "सुझाव लोड भएनन्। साइन इन जाँचेर फेरि हेर्नुहोस्।",
            )}
          </p>
        ) : busy ? (
          <p>{t("Updating…", "अद्यावधिक गर्दै…")}</p>
        ) : (
          <>
            {notice === "failed" && (
              <p role="alert">
                {t(
                  "Couldn’t confirm the decision. Check this list before retrying.",
                  "निर्णयको पुष्टि भएन। फेरि प्रयास गर्नुअघि सूची जाँच्नुहोस्।",
                )}
              </p>
            )}
            {notice === "stale" && (
              <p role="alert">
                {t(
                  "This suggestion changed. The list has been refreshed.",
                  "यो सुझाव परिवर्तन भयो। सूची अद्यावधिक भएको छ।",
                )}
              </p>
            )}
            {notice === "review" && <p>{t("Marked as reviewed.", "जाँचिएको सूचीमा राखियो।")}</p>}
            {notice === "dismiss" && <p>{t("Suggestion dismissed.", "सुझाव अस्वीकार गरियो।")}</p>}
            {batch && !batch.items.length && <p>{t("No suggestions here.", "यहाँ कुनै सुझाव छैन।")}</p>}
          </>
        )}
      </div>
      {batch?.items.map(({ id, submittedAt, proposal }) => (
        <article key={id} className="grid gap-3 border-t border-line pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2>{categories[proposal.kind]}</h2>
            <span className="text-muted">
              #{id} · {date.format(submittedAt)}
            </span>
          </div>
          <dl className="grid gap-2">
            {(Object.keys(fields) as Field[]).map(
              (field) =>
                proposal[field] !== undefined && (
                  <div key={field}>
                    <dt className="text-muted">{fields[field]}</dt>
                    <dd className="text-base font-medium" dir="auto">
                      {proposal[field]}
                    </dd>
                  </div>
                ),
            )}
          </dl>
          <div className="flex flex-wrap gap-2">
            {pending && (
              <button
                type="button"
                className="primary"
                disabled={busy}
                onClick={() => decide(id, "review")}
              >
                {t("Mark reviewed", "जाँचिएको सूचीमा राख्नुहोस्")}
              </button>
            )}
            <button
              type="button"
              className="account-link border border-line"
              disabled={busy}
              onClick={() => decide(id, "dismiss")}
            >
              {t("Dismiss", "अस्वीकार गर्नुहोस्")}
            </button>
          </div>
        </article>
      ))}
      <div className="flex flex-wrap gap-2">
        {pages.length > 1 && (
          <button
            type="button"
            className="account-link"
            disabled={busy}
            onClick={() => show(status)}
          >
            {t("First page", "पहिलो पृष्ठ")}
          </button>
        )}
        {after > 0 && (
          <button
            type="button"
            className="account-link"
            disabled={busy}
            onClick={() => show(status, pages.slice(0, -1))}
          >
            {t("Previous page", "अघिल्लो पृष्ठ")}
          </button>
        )}
        {batch?.next != null && (
          <button
            type="button"
            className="account-link"
            disabled={busy}
            onClick={() => show(status, [...pages, batch.next ?? 0])}
          >
            {t("Next page", "अर्को पृष्ठ")}
          </button>
        )}
      </div>
    </>
  );
}
