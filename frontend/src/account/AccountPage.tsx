import type { Session } from "@aayo/transit";
import { ArrowRight, LayoutDashboard, UserRound } from "lucide-react";
import { useState } from "react";
import { focusHeading } from "../focus";
import { useOnline } from "../online";
import { accountRequest, useAccount } from "../rider/account";
import { useLanguage } from "../rider/language";
import { Password, useAction } from "./fields";
import { BackAction, Page } from "./Page";
import { Settings } from "./Settings";

type Destination = { next: string };

export default function AccountPage({ next }: Destination) {
  const { session, loading, error, refresh } = useAccount();
  const { t } = useLanguage();
  const online = useOnline();
  const back = next === "/admin" || next === "/inbox" ? "/" : next;
  return (
    <Page back={back}>
      {loading && !session ? (
        <p role="status">{t("Loading account…", "खाता लोड हुँदैछ…")}</p>
      ) : !session && error ? (
        <div className="grid justify-items-center gap-4 text-center">
          {online ? (
            <>
              <p role="alert">{t("Couldn’t load your account.", "खाता लोड गर्न सकिएन।")}</p>
              <button type="button" className="primary" onClick={() => void refresh()}>
                {t("Try again", "फेरि प्रयास गर्नुहोस्")}
              </button>
            </>
          ) : (
            <p role="status">
              {t("Reconnect to load your account.", "खाता हेर्न इन्टरनेट जोड्नुहोस्।")}
            </p>
          )}
        </div>
      ) : session?.user ? (
        <Settings key={session.user.username} user={session.user} />
      ) : (
        <Login next={next} back={back} demo={!!session?.demoLogin} />
      )}
    </Page>
  );
}

function Login({ next, back, demo }: Destination & { back: string; demo: boolean }) {
  const { ne, t } = useLanguage();
  const [register, setRegister] = useState(false);
  const operator = next === "/admin";
  const { run, busy, online, feedback, reset } = useAction();
  const submit = register
    ? t("Create account", "खाता बनाउनुहोस्")
    : t("Sign in", "साइन इन गर्नुहोस्");
  const usernameHint = t(
    "Use 3–32 letters (A–Z), numbers, underscores or hyphens. Start with a letter or number.",
    "३–३२ वटा अङ्ग्रेजी अक्षर, अङ्क, _ वा - राख्नुहोस्। अक्षर वा अङ्कबाट सुरु गर्नुहोस्।",
  );
  function authenticate(username: string, password: string) {
    void run(async () => {
      if (register && !/^[a-zA-Z0-9][a-zA-Z0-9_-]{2,31}$/.test(username))
        throw new Error(usernameHint);
      if (register && username.toLowerCase() === "admin")
        throw new Error(t("That username is reserved.", "यो प्रयोगकर्ता नाम आरक्षित छ।"));
      const { user } = await accountRequest<Session>(register ? "register" : "session", "POST", {
        username,
        password,
        ...(register && { language: ne ? "ne" : "en" }),
      });
      if (!user)
        throw new Error(
          t("Couldn’t sign in. Try again.", "साइन इन हुन सकेन। फेरि प्रयास गर्नुहोस्।"),
        );
      window.location.replace(
        user.role === "admin" ? "/admin" : next === "/admin" ? "/saved" : next,
      );
    });
  }
  return (
    <section className="account-card account-login">
      <div className="relative bg-blue-100">
        <img src="/valley-ride.svg" className="absolute inset-0 size-full object-cover" alt="" />
      </div>
      <div className="p-5 sm:p-9 lg:p-12">
        <h1 ref={focusHeading} tabIndex={-1}>
          {register
            ? t("Create a rider account", "यात्रु खाता बनाउनुहोस्")
            : t("Sign in to Aayo", "आयोमा साइन इन गर्नुहोस्")}
        </h1>
        <p className="mt-2 text-muted">
          {register
            ? t(
                "Save your usual stops or accept an invitation to receive suggestions. No email needed.",
                "बिसौनी सुरक्षित गर्नुहोस् वा सुझाव पाउने निमन्त्रणा स्वीकार गर्नुहोस्। इमेल चाहिँदैन।",
              )
            : operator
              ? t("Sign in to manage the fleet.", "सवारी व्यवस्थापन गर्न साइन इन गर्नुहोस्।")
              : t(
                  "Sync your saved stops, routes and preferences across devices.",
                  "आफ्ना सुरक्षित बिसौनी, मार्ग र सेटिङ अरू उपकरणमा पनि प्रयोग गर्नुहोस्।",
                )}
        </p>
        <div className="my-5 grid grid-cols-2 rounded-xl bg-soft p-1">
          {[false, true].map((signup) => (
            <button
              type="button"
              key={String(signup)}
              disabled={busy}
              aria-pressed={register === signup}
              aria-label={
                signup
                  ? undefined
                  : t("Sign in with an existing account", "पुरानो खातामा साइन इन गर्नुहोस्")
              }
              className="min-h-10 rounded-[9px] px-2 font-semibold text-muted hover:text-accent aria-pressed:bg-white aria-pressed:text-accent aria-pressed:shadow-sm"
              onClick={() => {
                setRegister(signup);
                reset();
              }}
            >
              {signup ? t("Sign up", "खाता बनाउनुहोस्") : t("Sign in", "साइन इन")}
            </button>
          ))}
        </div>
        <form
          key={String(register)}
          onSubmit={(event) => {
            event.preventDefault();
            const data = new FormData(event.currentTarget);
            const username = data.get("username");
            const password = data.get("password");
            if (typeof username === "string" && typeof password === "string")
              authenticate(username.trim(), password);
          }}
        >
          <fieldset className="grid gap-4" disabled={busy}>
            <div>
              <label htmlFor="username">{t("Username", "प्रयोगकर्ता नाम")}</label>
              <div className="account-field">
                <UserRound />
                <input
                  id="username"
                  name="username"
                  autoCapitalize="none"
                  spellCheck={false}
                  autoComplete="username"
                  required
                  maxLength={32}
                  aria-describedby={register || (operator && !demo) ? "username-help" : undefined}
                  placeholder={
                    register
                      ? t("Choose a username", "प्रयोगकर्ता नाम छान्नुहोस्")
                      : t("Enter your username", "प्रयोगकर्ता नाम लेख्नुहोस्")
                  }
                />
              </div>
              {register && (
                <p id="username-help" className="mt-1.5 text-xs text-muted">
                  {usernameHint}
                </p>
              )}
              {!register && operator && !demo && (
                <p id="username-help" className="mt-1.5 text-xs text-muted">
                  {t("Operator username: ", "सञ्चालकको प्रयोगकर्ता नाम: ")}
                  <strong>admin</strong>
                </p>
              )}
            </div>
            <Password name="password" fresh={register} label={t("Password", "पासवर्ड")} />
            {feedback}
            <button type="submit" className="primary mt-1" disabled={!online}>
              {busy ? t("Please wait…", "पर्खनुहोस्…") : submit}
              <ArrowRight />
            </button>
            {demo && !register && (
              <button
                type="button"
                disabled={!online}
                onClick={() => authenticate("admin", "")}
                className="account-link border border-line"
              >
                <LayoutDashboard />
                {t("Try demo operator", "डेमो सञ्चालक खाता चलाउनुहोस्")}
              </button>
            )}
          </fieldset>
        </form>
        <p className="mt-5 text-center text-[13px] text-muted">
          {t("No account needed to", "खाता बिना पनि")}{" "}
          <BackAction className="font-semibold text-accent hover:underline" back={back}>
            {t("explore the map", "नक्सा हेर्नुहोस्")}
          </BackAction>
        </p>
      </div>
    </section>
  );
}
