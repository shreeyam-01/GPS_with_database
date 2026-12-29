import { NOTE_LIMIT, type SuggestionBox } from "@aayo/transit";
import { useQuery } from "@tanstack/react-query";
import { CircleCheck, LockKeyhole, MailX, Send } from "lucide-react";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { type Back, BackAction, Page } from "../account/Page";
import { focusHeading, showFeedback } from "../focus";
import { useLanguage } from "../rider/language";
import { riderLink } from "../rider/navigation";
import { Loader, useNetwork } from "../rider/network";
import type { suggestionSearch, useVehicleCard } from "./links";
import { seal, validNote } from "./notes";
import { Vehicle } from "./Vehicle";

const Poster = lazy(() => import("./Poster"));
const path = (vehicle: string) => `/api/suggestions/${encodeURIComponent(vehicle)}`;
const anonymous = {
  cache: "no-store",
  credentials: "omit",
  mode: "same-origin",
  redirect: "error",
  referrerPolicy: "origin",
} as const;
const card = "account-card grid w-full max-w-lg gap-4 p-5 [overflow-wrap:anywhere] sm:gap-5 sm:p-8";

type Props = ReturnType<typeof suggestionSearch> & { source: ReturnType<typeof useVehicleCard> };

export default function Suggest({ vehicle, box, poster, source }: Props) {
  const { t } = useLanguage();
  const back = source?.back;
  const query = useQuery({
    queryKey: ["suggest", vehicle, box],
    queryFn: async ({ signal }) => {
      if (!vehicle || !box) return null;
      const response = await fetch(path(vehicle), {
        ...anonymous,
        signal: AbortSignal.any([signal, AbortSignal.timeout(12_000)]),
      });
      if (response.status === 404) return null;
      if (!response.ok) throw new Error("Could not check recipient.");
      const current = (await response.json()) as SuggestionBox;
      return current.id === box && current.vehicle.id === vehicle ? current : null;
    },
    networkMode: "always",
    retry: false,
    gcTime: 0,
    // Never change a recipient while a passenger is composing a note.
    refetchOnReconnect: false,
    refetchOnWindowFocus: false,
  });
  if (query.isPending) return <Loader back={back} />;
  if (!query.data || (source && source.routeId !== query.data.vehicle.routeId))
    return (
      <Page back={back}>
        <section className={card}>
          <MailX className="text-muted" />
          <h1 tabIndex={-1} ref={back ? focusHeading : undefined}>
            {t("Suggestion box unavailable", "सुझाव पेटिका उपलब्ध छैन")}
          </h1>
          {query.isError ? (
            <>
              <p role="alert">
                {t(
                  "Check your connection and try again.",
                  "इन्टरनेट जाँचेर फेरि प्रयास गर्नुहोस्।",
                )}
              </p>
              <button type="button" className="primary" onClick={() => void query.refetch()}>
                {t("Try again", "फेरि प्रयास गर्नुहोस्")}
              </button>
            </>
          ) : (
            <p>
              {t(
                "This link is incomplete or no longer active. Check the vehicle’s latest sign or open it on the map.",
                "यो लिङ्क अधुरो वा निष्क्रिय छ। सवारीमा राखिएको नयाँ सूचना हेर्नुहोस् वा नक्सामा सवारी छान्नुहोस्।",
              )}
            </p>
          )}
          <BackAction className="account-link" back={back ?? "/"}>
            {back
              ? t("Back to vehicle", "सवारीमा फर्कनुहोस्")
              : t("Open the map", "नक्सा खोल्नुहोस्")}
          </BackAction>
        </section>
      </Page>
    );
  if (poster)
    return (
      <Suspense fallback={<Loader />}>
        <Poster box={query.data} />
      </Suspense>
    );
  const map = riderLink("/", { line: query.data.vehicle.routeId, vehicle });
  return <Write box={query.data} back={back ?? map} />;
}

function Write({ box, back }: { box: SuggestionBox; back: Back }) {
  const { t } = useLanguage();
  const { network } = useNetwork();
  const { office, vehicle } = box;
  const [text, setText] = useState("");
  const [state, setState] = useState<
    "ready" | "invalid" | "sending" | "sent" | "changed" | "limited" | "failed" | "unsupported"
  >("ready");
  const previous = useRef<Awaited<ReturnType<typeof seal>> | null>(null);
  const busy = state === "sending";
  const disabled = busy || state === "changed" || state === "unsupported";
  const result = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    function clear() {
      setText("");
      previous.current = null;
    }
    window.addEventListener("pagehide", clear);
    return () => window.removeEventListener("pagehide", clear);
  }, []);
  useEffect(() => {
    if (state === "sent" || state === "changed") result.current?.focus();
  }, [state]);

  async function submit() {
    if (disabled) return;
    if (!validNote(text)) return setState("invalid");
    setState("sending");
    try {
      // Retry a lost acknowledgement with the same encrypted message ID.
      previous.current ??= await seal(box, text);
    } catch {
      setState("unsupported");
      return;
    }
    try {
      const response = await fetch(path(vehicle.id), {
        ...anonymous,
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(previous.current),
        signal: AbortSignal.timeout(12_000),
      });
      if (response.status === 429) return setState("limited");
      const changed = response.status === 409 || response.status === 404;
      if (!changed && response.status !== 202) return setState("failed");
      previous.current = null;
      setText("");
      setState(changed ? "changed" : "sent");
    } catch {
      setState("failed");
    }
  }
  return (
    <Page back={back}>
      {state === "sent" || state === "changed" ? (
        <section className={card}>
          <div
            className={`grid size-12 place-items-center rounded-2xl ${state === "sent" ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-800"}`}
          >
            {state === "sent" ? <CircleCheck /> : <MailX />}
          </div>
          <h1 ref={result} tabIndex={-1}>
            {state === "sent"
              ? t("Sent privately", "निजी रूपमा पठाइयो")
              : t("Vehicle or recipient changed", "सवारी वा पाउने व्यक्ति फेरियो")}
          </h1>
          <p>
            {state === "changed"
              ? t(
                  "No note was sent to a new recipient. Check the current sign inside the vehicle.",
                  "नयाँ व्यक्तिलाई सुझाव पठाइएन। सवारीभित्रको नयाँ सूचना हेर्नुहोस्।",
                )
              : office
                ? t(
                    `Thank you. Your note is in the inbox for ${office}.`,
                    `धन्यवाद। तपाईंको सुझाव ${office} को कार्यालयमा पुग्यो।`,
                  )
                : t(
                    "Thank you. The driver can read your note when parked.",
                    "धन्यवाद। सवारी रोकेपछि चालकले तपाईंको सुझाव पढ्न सक्नुहुन्छ।",
                  )}
          </p>
          <BackAction back={back} className="primary">
            {t("Back to vehicle", "सवारीमा फर्कनुहोस्")}
          </BackAction>
        </section>
      ) : (
        <form
          className={`${card} print:hidden`}
          autoComplete="off"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <div>
            <h1 tabIndex={-1} ref={typeof back === "function" ? focusHeading : undefined}>
              {t("Leave a suggestion", "सुझाव दिनुहोस्")}
            </h1>
            <p className="mt-1 text-muted">
              {t(
                "Check the vehicle and who will receive your note.",
                "सवारी र सुझाव पाउने व्यक्ति जाँच्नुहोस्।",
              )}
            </p>
          </div>
          <Vehicle link={box} />
          {network.demo && (
            <p className="text-sm font-medium text-amber-900">
              {t(
                "Demo only. Use a test message.",
                "डेमो मात्र। परीक्षणका लागि मात्र सुझाव लेख्नुहोस्।",
              )}
            </p>
          )}
          <div>
            <div className="flex items-baseline justify-between gap-2">
              <label className="text-base" htmlFor="suggestion">
                {t("Your note", "तपाईंको सुझाव")}
              </label>
              <span className="text-xs text-muted">
                {text.length} / {NOTE_LIMIT}
              </span>
            </div>
            <textarea
              id="suggestion"
              value={text}
              spellCheck={false}
              autoComplete="off"
              autoCorrect="off"
              rows={4}
              maxLength={NOTE_LIMIT}
              required
              readOnly={busy}
              aria-describedby="note-hint"
              className="block w-full resize-y rounded-xl border border-slate-300 p-3 text-base placeholder:text-slate-500"
              placeholder={t(
                "A destination sign on the side would help…",
                "छेउमा पनि गन्तव्य लेखिदिए सजिलो हुन्थ्यो…",
              )}
              onChange={(event) => {
                previous.current = null;
                setText(event.target.value);
                if (!disabled) setState("ready");
              }}
            />
            <p id="note-hint" className="mt-2 text-sm text-muted">
              {t(
                "Keep it kind. Leave out contact details. For emergencies, contact local emergency services.",
                "सम्मानपूर्वक लेख्नुहोस्। सम्पर्क विवरण नदिनुहोस्। आपत् पर्दा स्थानीय आपत्कालीन सेवामा सम्पर्क गर्नुहोस्।",
              )}
            </p>
          </div>
          <p className="flex items-start gap-2 text-sm text-muted">
            <LockKeyhole />
            {t(
              "Encrypted for this recipient only. Your account and location stay out of the note.",
              "यो सुझाव पाउनेले मात्र पढ्न सक्नुहुन्छ। तपाईंको खाता र स्थान पठाइँदैन।",
            )}
          </p>
          {state !== "ready" && !busy && (
            <p ref={showFeedback} role="alert" className="font-medium text-red-800">
              {state === "invalid"
                ? t("Write a short note in plain text.", "छोटो र सरल सुझाव लेख्नुहोस्।")
                : state === "unsupported"
                  ? t(
                      "This browser couldn’t encrypt your note. Nothing was sent.",
                      "यो ब्राउजरले सुझाव सुरक्षित बनाउन सकेन। केही पठाइएन।",
                    )
                  : state === "limited"
                    ? t(
                        "This inbox is busy. Try again later.",
                        "पेटिका अहिले व्यस्त छ। पछि फेरि प्रयास गर्नुहोस्।",
                      )
                    : t(
                        "Delivery unconfirmed. Check your connection and retry the same note.",
                        "पठाएको पुष्टि भएन। इन्टरनेट जाँचेर उही सुझाव फेरि पठाउनुहोस्।",
                      )}
            </p>
          )}
          <button type="submit" className="primary" disabled={disabled}>
            <Send />
            {busy
              ? t("Sending…", "पठाउँदै…")
              : state === "failed"
                ? t("Retry delivery", "फेरि पठाउनुहोस्")
                : office
                  ? t("Send to fleet office", "कार्यालयमा पठाउनुहोस्")
                  : t("Send to driver", "चालकलाई पठाउनुहोस्")}
          </button>
        </form>
      )}
    </Page>
  );
}
