import { Link } from "@tanstack/react-router";
import { CheckCircle2, Clock3, MapPin, Pencil, Route, Send } from "lucide-react";
import { type FormEvent, useState } from "react";
import { Page } from "../account/Page";
import { focusHeading, showBelow, showFeedback } from "../focus";
import { useAccount } from "../rider/account";
import { useRiderBack } from "../rider/GuideLink";
import { useLanguage } from "../rider/language";
import { useNetwork } from "../rider/network";
import { preview } from "../site";
import { type Field, type Kind, useLabels } from "./labels";
import { Review } from "./Review";
import "./community.css";

const kinds = { route: Route, stop: MapPin, change: Pencil, frequency: Clock3 };
const optional: Record<Kind, Field[]> = {
  route: ["via", "route"],
  stop: ["route"],
  change: [],
  frequency: ["period"],
};
const inputs: Record<Kind, Field[]> = {
  route: ["from", "to", "via", "route"],
  stop: ["stop", "location", "route"],
  change: ["route", "change"],
  frequency: ["route", "intervalMinutes", "period"],
};

export default function Community({ review = false }: { review?: boolean }) {
  const { t } = useLanguage();
  const { session, loading } = useAccount();
  const back = useRiderBack();
  const operator = session?.user?.role === "admin";
  return (
    <Page back={review && operator ? "/admin" : back}>
      <section className="account-card community">
        {!review ? (
          <Contribute />
        ) : loading ? (
          <p role="status">{t("Loading account…", "खाता लोड हुँदैछ…")}</p>
        ) : operator ? (
          <Review />
        ) : (
          <>
            <h1>{t("Operator access required", "सञ्चालकको अनुमति चाहिन्छ")}</h1>
            <a className="primary" href={session?.user ? "/account" : "/login?next=%2Fadmin"}>
              {session?.user
                ? t("Manage account", "खाता व्यवस्थापन")
                : t("Sign in", "साइन इन गर्नुहोस्")}
            </a>
          </>
        )}
      </section>
    </Page>
  );
}

function Contribute() {
  const { t } = useLanguage();
  const { network } = useNetwork();
  const { categories, fields } = useLabels();
  const [kind, setKind] = useState<Kind>("route");
  const [invalid, setInvalid] = useState<Field>();
  const [status, setStatus] = useState<"idle" | "sending" | "sent" | "limit" | "error" | "invalid">(
    "idle",
  );
  const sending = status === "sending";
  const examples = {
    from: t("Ratna Park", "रत्नपार्क"),
    to: t("Banepa", "बनेपा"),
    via: t("Koteshwor, Bhaktapur", "कोटेश्वर, भक्तपुर"),
    route: t("B1 or Ratna Park – Bhaktapur", "B1 वा रत्नपार्क – भक्तपुर"),
    stop: t("New Baneshwor", "नयाँ बानेश्वर"),
    location: t(
      "East bay by the shelter, towards Tinkune",
      "तीनकुनेतर्फ, प्रतीक्षालय छेउको पूर्वी बिसौनी",
    ),
    change: t("Now stops at Buddhanagar", "अब बुद्धनगरमा पनि रोकिन्छ"),
    intervalMinutes: t("15", "१५"),
    period: t("Weekday mornings", "कार्यालय खुल्ने दिन बिहान"),
  };

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending) return;
    const form = event.currentTarget;
    const values = new FormData(form);
    const body: Record<string, string | number> = { kind };
    for (const field of inputs[kind]) {
      const input = values.get(field);
      const raw = typeof input === "string" ? input.trim() : "";
      if (!raw && optional[kind].includes(field)) continue;
      if (field === "intervalMinutes") {
        const minutes = raw.replace(/[०-९]/g, (n) => String(n.charCodeAt(0) - 0x966));
        if (/^\d{1,3}$/.test(minutes) && Number(minutes) >= 1 && Number(minutes) <= 360) {
          body[field] = Number(minutes);
          continue;
        }
      } else if (/[\p{L}\p{N}]/u.test(raw) && /^(?:[^\p{Cc}\p{Cf}]|[\u200C\u200D])+$/u.test(raw)) {
        body[field] = raw;
        continue;
      }
      setInvalid(field);
      setStatus("idle");
      form.querySelector<HTMLInputElement>(`#${field}`)?.focus();
      return;
    }
    setInvalid(undefined);
    if (preview) {
      const link = document.createElement("a");
      link.href = URL.createObjectURL(
        new Blob([JSON.stringify(body, null, 2)], { type: "application/json" }),
      );
      link.download = "aayo-route-update.json";
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 10000);
      return;
    }
    setStatus("sending");
    try {
      const result = await fetch("/api/contributions", {
        method: "POST",
        mode: "same-origin",
        credentials: "omit",
        referrerPolicy: "origin",
        redirect: "error",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(12_000),
      });
      if (
        result.status === 202 &&
        ((await result.json()) as { received?: boolean }).received === true
      )
        setStatus("sent");
      else if (result.status === 429) setStatus("limit");
      else setStatus(result.status === 422 ? "invalid" : "error");
    } catch {
      setStatus("error");
    }
  }

  if (status === "sent")
    return (
      <>
        <CheckCircle2 className="text-accent" />
        <h1 tabIndex={-1} ref={(element) => element?.focus()}>
          {t("Suggestion received", "सुझाव प्राप्त भयो")}
        </h1>
        <p role="status">
          {t(
            "Thank you. Operators review suggestions before updating the map. You only need to send the same information once.",
            "धन्यवाद। नक्सा अद्यावधिक गर्नुअघि सञ्चालकले सुझाव जाँच्नुहुन्छ। एउटै जानकारी एक पटक पठाए पुग्छ।",
          )}
        </p>
        <Link className="primary" to="/">
          {t("Back to map", "नक्सामा फर्कनुहोस्")}
        </Link>
        <button type="button" className="account-link" onClick={() => setStatus("idle")}>
          {t("Send another suggestion", "अर्को सुझाव पठाउनुहोस्")}
        </button>
      </>
    );

  return (
    <>
      <div>
        <h1 tabIndex={-1} ref={focusHeading}>
          {t("Suggest a route update", "मार्गबारे सुझाव दिनुहोस्")}
        </h1>
        <p className="mt-2 text-muted">
          {preview
            ? t(
                "Save a draft on this device. This site cannot deliver reports to an operator.",
                "मस्यौदा यही उपकरणमा राख्नुहोस्। यस साइटबाट सञ्चालकलाई विवरण पठाउन मिल्दैन।",
              )
            : t(
                "No sign-in needed. Only operators see your suggestion. It won’t change the map automatically.",
                "साइन इन गर्नुपर्दैन। सञ्चालकले मात्र सुझाव देख्नुहुन्छ। नक्सा आफैँ परिवर्तन हुँदैन।",
              )}
        </p>
        {!preview && network.demo && (
          <p className="mt-2 font-medium text-muted">
            {t(
              "Demo: use examples only. Other people may have operator access.",
              "डेमोमा उदाहरण मात्र लेख्नुहोस्। अरूले पनि सञ्चालकको खाता चलाउन सक्नुहुन्छ।",
            )}
          </p>
        )}
      </div>
      <form noValidate onSubmit={submit} autoComplete="off">
        <fieldset className="grid gap-4" disabled={sending}>
          <legend className="sr-only">{t("Suggestion type", "सुझावको प्रकार")}</legend>
          <div className="community-options">
            {(Object.keys(kinds) as Kind[]).map((item) => {
              const Icon = kinds[item];
              return (
                <button
                  type="button"
                  key={item}
                  aria-pressed={kind === item}
                  onClick={({ currentTarget }) => {
                    setKind(item);
                    setInvalid(undefined);
                    setStatus("idle");
                    showBelow(currentTarget);
                  }}
                >
                  <Icon />
                  {categories[item]}
                </button>
              );
            })}
          </div>
          {inputs[kind].map((field) => {
            const required = !optional[kind].includes(field);
            const minutes = field === "intervalMinutes";
            return (
              <div key={field}>
                <label htmlFor={field}>
                  {fields[field]}
                  {!required && (
                    <span className="font-normal text-muted"> {t("(optional)", "(ऐच्छिक)")}</span>
                  )}
                </label>
                <input
                  id={field}
                  name={field}
                  required={required}
                  inputMode={minutes ? "numeric" : "text"}
                  maxLength={minutes ? 3 : ["via", "change", "location"].includes(field) ? 240 : 80}
                  placeholder={examples[field]}
                  aria-invalid={invalid === field}
                  aria-describedby={invalid === field ? "field-error" : undefined}
                  onChange={() => {
                    if (invalid === field) setInvalid(undefined);
                  }}
                />
                {invalid === field && (
                  <p ref={showFeedback} id="field-error" role="alert">
                    {minutes
                      ? t(
                          "Enter a whole number from 1 to 360.",
                          "१ देखि ३६० सम्मको पूर्ण अङ्क लेख्नुहोस्।",
                        )
                      : t("Use words or numbers here.", "यहाँ शब्द वा अङ्क लेख्नुहोस्।")}
                  </p>
                )}
              </div>
            );
          })}
          <p className="text-muted">
            {t(
              "Leave out personal details and driver feedback.",
              "व्यक्तिगत विवरण र चालकबारे प्रतिक्रिया नलेख्नुहोस्।",
            )}
          </p>
          {status === "limit" && (
            <p role="alert" ref={showFeedback}>
              {t(
                "The queue is busy. Please try again later.",
                "अहिले धेरै सुझाव आएका छन्। पछि प्रयास गर्नुहोस्।",
              )}
            </p>
          )}
          {status === "invalid" && (
            <p role="alert" ref={showFeedback}>
              {t("Check the fields and try again.", "विवरण जाँचेर फेरि प्रयास गर्नुहोस्।")}
            </p>
          )}
          {status === "error" && (
            <p role="alert" ref={showFeedback}>
              {t(
                "Couldn’t confirm delivery. Check your connection and try again.",
                "पठाएको पुष्टि हुन सकेन। इन्टरनेट जाँचेर फेरि प्रयास गर्नुहोस्।",
              )}
            </p>
          )}
          <button type="submit" className="primary">
            <Send />
            {preview
              ? t("Download draft", "मस्यौदा डाउनलोड गर्नुहोस्")
              : sending
                ? t("Sending…", "पठाउँदै…")
                : t("Send suggestion", "सुझाव पठाउनुहोस्")}
          </button>
        </fieldset>
      </form>
    </>
  );
}
