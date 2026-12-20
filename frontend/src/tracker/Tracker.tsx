import { Clock3, Languages, Radio, Satellite, ShieldCheck, Square } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { useLanguage } from "../rider/language";
import { createSender, messages, type Status } from "./sender";

export default function Tracker() {
  const { t, toggle } = useLanguage();
  const id = useRef<HTMLInputElement>(null);
  const key = useRef<HTMLInputElement>(null);
  const session = useRef<ReturnType<typeof createSender> | null>(null);
  const [active, setActive] = useState("");
  const [status, setStatus] = useState<Status>("ready");
  const [last, setLast] = useState<number>();
  const supported = window.isSecureContext && Boolean(navigator.geolocation);

  useLayoutEffect(() => {
    function hide() {
      if (key.current) key.current.value = "";
      session.current?.stop("hidden");
    }
    function visibility() {
      if (document.visibilityState !== "visible") hide();
    }
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("pagehide", hide);
    return () => {
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("pagehide", hide);
      hide();
    };
  }, []);

  function start() {
    if (!supported || session.current || !key.current || document.visibilityState !== "visible")
      return;
    const deviceId = id.current?.value.trim() ?? "";
    const token = key.current.value.trim();
    if (!/^[A-Za-z0-9][A-Za-z0-9_-]{1,31}$/.test(deviceId) || !/^[A-Za-z0-9_-]{43}$/.test(token)) {
      setStatus("invalid");
      return;
    }
    key.current.value = "";
    setActive(deviceId);
    setLast(undefined);
    session.current = createSender(deviceId, token, setStatus, setLast, () => {
      session.current = null;
      setActive("");
    });
    session.current.start();
  }

  const [english, nepali] = messages[supported ? status : "unsupported"];
  const input =
    "mt-2 block w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-base font-normal";
  return (
    <main className="flex h-full flex-col bg-soft">
      <div className="min-h-0 flex-1 overflow-y-auto">
        <header className="border-b border-line bg-white">
          <div className="mx-auto flex max-w-4xl items-center justify-between gap-3 px-5 py-3">
            <div className="flex items-center gap-3">
              <a
                href="/"
                className="flex items-center gap-2 text-2xl font-extrabold tracking-tight"
              >
                <img src="/aayo.svg" width="32" height="32" alt="" />
                Aayo
              </a>
              <span className="border-l border-line pl-3 font-medium text-muted">
                {t("Fleet tools", "सवारी व्यवस्थापन")}
              </span>
            </div>
            <button
              type="button"
              onClick={toggle}
              className="flex min-h-11 items-center gap-2 rounded-xl px-3 font-semibold hover:bg-soft"
            >
              <Languages aria-hidden />
              {t("नेपाली", "English")}
            </button>
          </div>
        </header>
        <section className="mx-auto max-w-lg px-4 py-6 sm:py-10">
          <div className="flex items-center gap-3">
            <span className="rounded-2xl bg-blue-100 p-3 text-accent">
              <Satellite aria-hidden />
            </span>
            <h1 className="text-2xl font-bold tracking-tight">
              {t("Vehicle GPS sender", "गाडीको GPS प्रेषक")}
            </h1>
          </div>
          <p className="mt-4 text-base leading-relaxed">
            {t(
              "For authorized fleet phones only. Start sends this phone’s coordinates, time, speed and direction to Aayo. Anyone can see the assigned vehicle’s location on the public map.",
              "अधिकृत गाडीको फोनका लागि मात्र। सुरु गरेपछि यस फोनको स्थान, समय, गति र दिशा Aayo मा पठाइन्छ। तोकिएको गाडीको स्थान सार्वजनिक नक्सामा सबैले देख्न सक्छन्।",
            )}
          </p>
          <p className="mt-2 leading-relaxed text-muted">
            {t(
              "Keep this screen open and unlocked. Hiding it stops sharing. The last position can remain public for five minutes.",
              "यो पृष्ठ खुला राख्नुहोस् र स्क्रिन लक नगर्नुहोस्। पृष्ठ लुक्दा पठाउन रोकिन्छ। अन्तिम स्थान पाँच मिनेटसम्म सार्वजनिक रहन सक्छ।",
            )}
          </p>
          <div className="mt-5 space-y-5 rounded-2xl border border-line bg-white p-5 shadow-sm sm:p-6">
            <div className="space-y-2">
              <div role="status" className="flex items-center gap-2 font-semibold">
                <span
                  className={`size-2.5 shrink-0 rounded-full ${active ? "bg-emerald-600" : "bg-slate-400"}`}
                />
                {t(english, nepali)}
              </div>
              {active && <p className="break-all font-mono">{active}</p>}
              {(active || last) && (
                <div className="flex items-center gap-2 text-muted">
                  <Clock3 aria-hidden />
                  {t("Last accepted", "अन्तिम स्वीकृति")}:{" "}
                  {last
                    ? `${new Date(last).toLocaleTimeString(t("en-US", "ne-NP"), {
                        timeZone: "Asia/Kathmandu",
                      })} NPT`
                    : "—"}
                </div>
              )}
            </div>
            {!active && supported && (
              <>
                <label className="block font-semibold">
                  {t("Device ID", "उपकरणको आईडी")}
                  <input
                    ref={id}
                    className={input}
                    autoComplete="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    dir="ltr"
                  />
                </label>
                <label className="block font-semibold">
                  {t("Device token", "उपकरणको टोकन")}
                  <input
                    ref={key}
                    className={input}
                    type="password"
                    autoComplete="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    dir="ltr"
                  />
                </label>
                <p className="flex gap-2 text-muted">
                  <ShieldCheck aria-hidden />
                  {t(
                    "Use the token from your operator. It’s cleared when sharing stops.",
                    "सञ्चालकले दिएको टोकन प्रयोग गर्नुहोस्। पठाउन रोकिँदा टोकन हटाइन्छ।",
                  )}
                </p>
                <button type="button" onClick={start} className="primary w-full text-base">
                  <Radio aria-hidden />
                  {t("Start sharing", "पठाउन सुरु गर्नुहोस्")}
                </button>
              </>
            )}
          </div>
        </section>
      </div>
      {active && (
        <div className="border-t border-line bg-white px-4 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
          <button
            type="button"
            onClick={() => session.current?.stop("stopped")}
            className="mx-auto flex min-h-14 w-full max-w-lg items-center justify-center gap-2 rounded-xl bg-red-700 px-4 py-3 text-lg font-bold text-white hover:bg-red-800"
          >
            <Square fill="currentColor" aria-hidden />
            {t("Stop sharing", "पठाउन रोक्नुहोस्")}
          </button>
        </div>
      )}
    </main>
  );
}
