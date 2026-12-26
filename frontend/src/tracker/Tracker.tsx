import {
  ArrowLeftRight,
  Clock3,
  KeyRound,
  Languages,
  Radio,
  Satellite,
  ShieldCheck,
  Square,
} from "lucide-react";
import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { showFeedback } from "../focus";
import { nepalClock, useLanguage } from "../rider/language";
import { useNetwork } from "../rider/network";
import { type Access, type Assignment, connect, release } from "./pairing";
import { createSender, messages, type Status } from "./sender";
import "./tracker.css";

const clock = nepalClock("second");

function Vehicle({ assignment }: { assignment: Assignment }) {
  const { t, mode, name, time } = useLanguage();
  const { network } = useNetwork();
  const { vehicle, route, deviceId, expiresAt, demo } = assignment;
  return (
    <div className="space-y-3 wrap-anywhere">
      <div>
        <h2 className="text-xl font-bold">{vehicle.name}</h2>
        <p className="mt-1 text-muted">
          {t("Vehicle", "गाडी")} {vehicle.id} · {t("Device", "उपकरण")} {deviceId}
        </p>
      </div>
      <div className="flex items-center gap-3 rounded-xl bg-soft p-3">
        <span className="max-w-24 rounded-lg bg-ink px-3 py-2 text-center text-base font-bold text-white">
          {route.code}
        </span>
        <div>
          <span className="text-sm text-muted">
            {mode(route.mode)} ·{" "}
            {network.simulation
              ? t("Local practice", "स्थानीय अभ्यास")
              : demo
                ? t("Local demo", "स्थानीय डेमो")
                : t("Live service", "प्रत्यक्ष सेवा")}
          </span>
          <strong className="flex flex-wrap items-center gap-x-2 text-base">
            {name(route.from)} <ArrowLeftRight aria-label={t("both directions", "दुवै दिशा")} />{" "}
            {name(route.to)}
          </strong>
        </div>
      </div>
      {expiresAt && (
        <p className="text-sm text-muted">
          {t("Paired until", "पहुँचको अन्तिम समय")} {time(expiresAt)} NPT
        </p>
      )}
    </div>
  );
}

export default function Tracker() {
  const { t, toggle, ne } = useLanguage();
  const { network } = useNetwork();
  const time = ne ? clock.ne : clock.en;
  const id = useRef<HTMLInputElement>(null);
  const key = useRef<HTMLInputElement>(null);
  const access = useRef<Access | null>(null);
  const attempt = useRef<symbol | null>(null);
  const sending = useRef<ReturnType<typeof createSender> | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const feedback = useRef<HTMLDivElement>(null);
  const switching = useRef(false);
  const [assignment, setAssignment] = useState<Assignment>();
  const [active, setActive] = useState(false);
  const [useToken, setUseToken] = useState(false);
  const hardware = useToken && !network.pairingOnly;
  const [status, setStatus] = useState<Status>("ready");
  const [last, setLast] = useState<number>();
  const supported = window.isSecureContext && Boolean(navigator.geolocation);
  const checking = status === "checking";
  const problem =
    !assignment && supported && !checking && !["ready", "cancelled", "stopped"].includes(status);

  // Keep the error and the field being corrected together on short screens.
  // Subsequent GPS fixes must leave the driver's scroll position alone.
  const prompt = active ? "sharing" : !assignment && status !== "ready" ? status : undefined;
  const invalidId = prompt === "invalidId";
  const invalidKey = prompt === "invalidToken" || prompt === "invalidCode" || prompt === "used";
  useLayoutEffect(() => {
    if (document.visibilityState !== "visible" || (!switching.current && !prompt)) return;
    const useId = invalidId || (switching.current && hardware);
    const field = useId ? id.current : switching.current || invalidKey ? key.current : null;
    switching.current = false;
    if (prompt !== "checking") (field ?? feedback.current)?.focus({ preventScroll: true });
    showFeedback(feedback.current);
    if (field) showFeedback(field.closest("label"));
  }, [prompt, hardware, invalidId, invalidKey]);

  const clear = useCallback(() => {
    if (key.current) key.current.value = "";
    if (id.current) id.current.value = "";
    if (access.current) release(access.current);
    access.current = null;
    sending.current = null;
    setActive(false);
    setAssignment(undefined);
  }, []);
  const disconnect = useCallback(
    (reason: Status) => {
      attempt.current = null;
      if (sending.current) sending.current.stop(reason);
      else {
        setStatus(reason);
        clear();
      }
    },
    [clear],
  );
  useLayoutEffect(() => {
    function hide() {
      if (access.current || key.current?.value || attempt.current || id.current?.value)
        disconnect("hidden");
    }
    function visibility() {
      if (document.visibilityState !== "visible") hide();
    }
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("pagehide", hide);
    return () => {
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("pagehide", hide);
      attempt.current = null;
      if (sending.current) sending.current.stop("hidden");
      else if (access.current) release(access.current);
    };
  }, [disconnect]);
  useLayoutEffect(() => {
    if (!assignment) return;
    heading.current?.focus();
    if (!assignment.expiresAt) return;
    const timer = window.setTimeout(
      () => disconnect("expired"),
      Math.max(0, assignment.expiresAt - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [assignment, disconnect]);

  async function verify() {
    if (
      attempt.current ||
      !supported ||
      !key.current ||
      access.current ||
      document.visibilityState !== "visible"
    )
      return;
    const request = Symbol();
    attempt.current = request;
    const result = connect(
      key.current.value.trim(),
      hardware ? (id.current?.value.trim() ?? "") : undefined,
    );
    key.current.value = "";
    setLast(undefined);
    setStatus("checking");
    const response = await result;
    if (request !== attempt.current || document.visibilityState !== "visible") {
      if ("token" in response) release(response);
      if (request === attempt.current) disconnect("hidden");
      return;
    }
    attempt.current = null;
    if ("error" in response) {
      setStatus(response.error);
      return;
    }
    access.current = response;
    setAssignment(response.assignment);
    setStatus("verified");
  }

  function start() {
    if (!supported || !access.current || sending.current || document.visibilityState !== "visible")
      return;
    const { assignment, token } = access.current;
    if (assignment.expiresAt && Date.now() >= assignment.expiresAt) return disconnect("expired");
    setActive(true);
    sending.current = createSender(
      assignment.deviceId,
      token,
      assignment.revision,
      setStatus,
      setLast,
      clear,
    );
    sending.current.start();
  }

  const [english, nepali] = messages[supported ? status : "unsupported"];
  const input =
    "mt-2 block min-h-12 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-base font-normal";
  const secondary =
    "flex min-h-11 w-full items-center justify-center gap-2 rounded-xl px-2 font-semibold text-accent hover:bg-soft";
  return (
    <main className="flex h-full flex-col bg-soft [overflow-wrap:anywhere]">
      <div className="min-h-0 flex-1 overflow-y-auto">
        <header className="border-b border-line bg-white">
          <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-3 px-4 py-2">
            <a href="/" className="flex items-center gap-2 text-2xl font-extrabold tracking-tight">
              <img src="/aayo.svg" width="32" height="32" alt="" />
              Aayo
            </a>
            <button
              type="button"
              onClick={toggle}
              lang={t("ne", "en")}
              className="flex min-h-11 items-center gap-2 rounded-xl px-2 font-semibold hover:bg-soft"
            >
              <Languages aria-hidden />
              {t("नेपाली", "English")}
            </button>
          </div>
        </header>
        <section className="sender-panel mx-auto max-w-lg px-4 pt-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:pt-10">
          <div className="sender-title flex items-center gap-3">
            <span className="rounded-2xl bg-blue-100 p-3 text-accent">
              <Satellite aria-hidden />
            </span>
            <h1
              ref={heading}
              tabIndex={-1}
              className="text-2xl font-bold tracking-tight outline-none"
            >
              {t("Vehicle GPS sender", "गाडीको GPS प्रेषक")}
            </h1>
          </div>
          <p className="mt-3 text-base leading-relaxed">
            {assignment
              ? t(
                  "Check the vehicle and route while parked. Anyone can see this vehicle’s location on the public map.",
                  "गाडी रोकिएको बेला गाडी र मार्ग जाँच्नुहोस्। सार्वजनिक नक्सामा गाडीको स्थान सबैले देख्न सक्छन्।",
                )
              : t(
                  "For authorized fleet devices. Ask your operator for a private code. No sign-in needed.",
                  "अधिकृत सवारी उपकरणका लागि। सञ्चालकसँग निजी कोड माग्नुहोस्। साइन इन गर्नु पर्दैन।",
                )}
          </p>
          <div className="sender-card mt-4 space-y-4 rounded-2xl border border-line bg-white p-4 shadow-sm sm:p-6">
            <div
              ref={feedback}
              id="sender-status"
              tabIndex={-1}
              role="status"
              className={`flex scroll-mt-4 items-center gap-2 font-semibold ${problem ? "text-red-800" : ""}`}
            >
              <span
                className={`size-2.5 shrink-0 rounded-full ${status === "accepted" ? "bg-emerald-600" : active ? "bg-amber-600" : problem ? "bg-red-700" : "bg-slate-400"}`}
              />
              {t(english, nepali)}
            </div>
            {assignment && <Vehicle assignment={assignment} />}
            {(active || last) && (
              <div className="flex flex-wrap items-center gap-2 text-muted">
                <Clock3 aria-hidden />
                {t("Last accepted", "अन्तिम स्वीकृति")}: {last ? `${time(last)} NPT` : "—"}
              </div>
            )}
            {!assignment && supported && (
              <div
                className="sender-fields space-y-3"
                onInput={() => {
                  if (invalidId || invalidKey) setStatus("ready");
                }}
              >
                {hardware ? (
                  <>
                    <label className="block font-semibold">
                      {t("Device ID", "उपकरणको आईडी")}
                      <input
                        ref={id}
                        aria-describedby="sender-status"
                        aria-invalid={invalidId}
                        enterKeyHint="next"
                        onKeyDown={(event) => {
                          if (event.key === "Enter" && !event.nativeEvent.isComposing)
                            key.current?.focus();
                        }}
                        disabled={checking}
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
                        key="token"
                        ref={key}
                        aria-describedby="sender-status"
                        aria-invalid={invalidKey}
                        enterKeyHint="go"
                        onKeyDown={(event) => {
                          if (event.key === "Enter" && !event.nativeEvent.isComposing)
                            void verify();
                        }}
                        disabled={checking}
                        type="password"
                        className={input}
                        autoComplete="off"
                        autoCapitalize="none"
                        spellCheck={false}
                        dir="ltr"
                      />
                    </label>
                  </>
                ) : (
                  <>
                    <label className="block font-semibold">
                      {t("Pairing code", "जोड्ने कोड")}
                      <input
                        key="code"
                        ref={key}
                        disabled={checking}
                        aria-describedby="sender-status sender-hint"
                        aria-invalid={invalidKey}
                        enterKeyHint="go"
                        onKeyDown={(event) => {
                          if (event.key === "Enter" && !event.nativeEvent.isComposing)
                            void verify();
                        }}
                        className={`${input} text-center font-mono !text-xl tracking-widest`}
                        inputMode="numeric"
                        maxLength={20}
                        autoComplete="off"
                        spellCheck={false}
                        placeholder="00000 00000"
                        dir="ltr"
                      />
                    </label>
                    <p className="text-sm text-muted" id="sender-hint">
                      {t(
                        "10 digits · valid once for 5 minutes. Pairing replaces the previous sender.",
                        "१० अङ्क · ५ मिनेटभित्र एक पटक प्रयोग गर्नुहोस्। जोड्दा पुरानो प्रेषक हट्छ।",
                      )}
                    </p>
                  </>
                )}
                <button
                  type="button"
                  disabled={checking}
                  onClick={verify}
                  className="primary min-h-12 w-full text-base"
                >
                  <ShieldCheck aria-hidden />
                  {hardware
                    ? t("Check assignment", "गाडी जाँच्नुहोस्")
                    : t("Pair device", "उपकरण जोड्नुहोस्")}
                </button>
                {(checking || !network.pairingOnly) && (
                  <button
                    type="button"
                    className={secondary}
                    onClick={() => {
                      if (checking) return disconnect("cancelled");
                      clear();
                      switching.current = true;
                      setUseToken(!hardware);
                      setStatus("ready");
                    }}
                  >
                    <KeyRound aria-hidden />
                    {checking
                      ? t("Cancel", "रद्द गर्नुहोस्")
                      : hardware
                        ? t("Use a pairing code", "कोड प्रयोग गर्नुहोस्")
                        : t("Use a device token", "उपकरणको टोकन प्रयोग गर्नुहोस्")}
                  </button>
                )}
              </div>
            )}
            {assignment && (
              <>
                <p className="text-sm leading-relaxed text-muted">
                  {t(
                    "Sharing sends coordinates, time, speed and direction to Aayo. Keep this screen visible and unlocked. Hiding it ends sharing. The last position can remain public for five minutes.",
                    "सुरु गरेपछि स्थान, समय, गति र दिशा Aayo मा पठाइन्छ। यो पृष्ठ खुला राख्नुहोस् र स्क्रिन लक नगर्नुहोस्। पृष्ठ लुक्दा पठाउन रोकिन्छ। अन्तिम स्थान पाँच मिनेटसम्म सार्वजनिक रहन सक्छ।",
                  )}
                </p>
                {!active && (
                  <div className="space-y-1">
                    <button
                      type="button"
                      onClick={start}
                      className="primary min-h-12 w-full text-base"
                    >
                      <Radio aria-hidden />
                      {t("Start sharing", "पठाउन सुरु गर्नुहोस्")}
                    </button>
                    <button
                      type="button"
                      className={secondary}
                      onClick={() => disconnect("cancelled")}
                    >
                      {t("Cancel and disconnect", "रद्द गरेर छुट्याउनुहोस्")}
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
          {!assignment && (
            <p className="mt-4 leading-relaxed text-muted">
              {last
                ? t(
                    "The last location can stay public for five minutes.",
                    "अन्तिम स्थान पाँच मिनेटसम्म सार्वजनिक रहन सक्छ।",
                  )
                : t(
                    "You’ll see the assigned vehicle and route before sharing any location.",
                    "स्थान पठाउनुअघि तोकिएको गाडी र मार्ग हेर्न सक्नुहुन्छ।",
                  )}
            </p>
          )}
        </section>
      </div>
      {active && (
        <div className="border-t border-line bg-white px-4 pt-3 pb-[max(.75rem,env(safe-area-inset-bottom))]">
          <button
            type="button"
            className="mx-auto flex min-h-14 w-full max-w-lg items-center justify-center gap-2 rounded-xl bg-red-700 px-4 py-3 text-lg font-bold text-white hover:bg-red-800"
            onClick={() => disconnect("stopped")}
          >
            <Square aria-hidden fill="currentColor" />
            {t("Stop sharing", "पठाउन रोक्नुहोस्")}
          </button>
        </div>
      )}
    </main>
  );
}
