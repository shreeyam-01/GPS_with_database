import type { Session } from "@aayo/transit";
import {
  ArrowRight,
  Languages,
  LayoutDashboard,
  Map as MapIcon,
  MapPin,
  UserRound,
} from "lucide-react";
import { useState } from "react";
import { accountRequest, useAccount } from "../rider/account";
import { useLanguage } from "../rider/language";
import { Password, useAction } from "./fields";
import { Settings } from "./Settings";
import "./account.css";

type Destination = { next: string };

export default function AccountPage({ next }: Destination) {
  const { session, loading, error, refresh } = useAccount();
  const { ne, t, toggle } = useLanguage();
  const back = next === "/admin" ? "/" : next;
  return (
    <div className="account-page" lang={ne ? "ne" : "en"}>
      <header className="flex items-center gap-3 border-b border-line bg-white px-4 py-3 sm:gap-5 sm:px-6 sm:py-4">
        <a
          href="/"
          className="flex items-center gap-2 text-[27px] font-extrabold tracking-[-.058em]"
          lang="en"
        >
          <img src="/aayo.svg" width="36" height="36" alt="" />
          Aayo
        </a>
        <span className="hidden items-center gap-1.5 border-l border-line pl-5 text-[13px] font-medium text-muted sm:flex">
          <MapPin />
          {t("Kathmandu Valley", "काठमाडौं उपत्यका")}
        </span>
        <button
          type="button"
          onClick={toggle}
          className="account-link ml-auto"
          aria-label={ne ? "Switch to English" : "नेपालीमा हेर्नुहोस्"}
        >
          <Languages />
          {ne ? "EN" : "ने"}
        </button>
        <a href={back} className="account-link border border-line">
          <MapIcon />
          {back.startsWith("/plan")
            ? t("Back to trip", "योजनामा फर्कनुहोस्")
            : back === "/"
              ? t("Map", "नक्सा")
              : t("Back", "पछाडि")}
        </a>
      </header>
      <main className="flex flex-1 flex-col items-center justify-center px-3 py-4 sm:p-8">
        {loading && !session ? (
          <p role="status">{t("Loading account…", "खाता लोड हुँदैछ…")}</p>
        ) : !session && error ? (
          <div className="grid justify-items-center gap-4 text-center">
            <p role="alert">{t(error, "खाता लोड गर्न सकिएन।")}</p>
            <button
              type="button"
              className="primary"
              onClick={() => void refresh().catch(() => {})}
            >
              {t("Try again", "फेरि प्रयास गर्नुहोस्")}
            </button>
          </div>
        ) : session?.user ? (
          <Settings user={session.user} />
        ) : (
          <Login next={next} demo={!!session?.demoLogin} />
        )}
      </main>
    </div>
  );
}

function Login({ next, demo }: Destination & { demo: boolean }) {
  const { t } = useLanguage();
  const [register, setRegister] = useState(false);
  const { run, busy, feedback, reset } = useAction();
  const submit = register ? t("Create account", "खाता बनाउनुहोस्") : t("Sign in", "साइन इन गर्नुहोस्");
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
      });
      if (!user)
        throw new Error(t("Couldn’t sign in. Try again.", "साइन इन हुन सकेन। फेरि प्रयास गर्नुहोस्।"));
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
        <h1>
          {register
            ? t("Create a rider account", "यात्रु खाता बनाउनुहोस्")
            : t("Sign in to Aayo", "आयोमा साइन इन गर्नुहोस्")}
        </h1>
        <p className="mt-2 text-muted">
          {register
            ? t(
                "Keep your stops, lines and preferences across devices. No email needed.",
                "आफ्ना बिसौनी, मार्ग र रोजाइ सबै उपकरणमा पाउनुहोस्। इमेल चाहिँदैन।",
              )
            : t(
                "Access your saved stops and lines or open the operator dashboard.",
                "सुरक्षित बिसौनी र मार्ग हेर्नुहोस् वा सञ्चालक ड्यासबोर्ड खोल्नुहोस्।",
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
            authenticate(String(data.get("username")).trim(), String(data.get("password")));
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
                  aria-describedby={register || !demo ? "username-help" : undefined}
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
              {!register && !demo && (
                <p id="username-help" className="mt-1.5 text-xs text-muted">
                  {t("Operator username: ", "सञ्चालकको प्रयोगकर्ता नाम: ")}
                  <strong>admin</strong>
                </p>
              )}
            </div>
            <Password name="password" fresh={register} label={t("Password", "पासवर्ड")} />
            {feedback}
            <button type="submit" className="primary mt-1">
              {busy ? t("Please wait…", "पर्खनुहोस्…") : submit}
              <ArrowRight />
            </button>
            {demo && !register && (
              <button
                type="button"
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
          <a
            className="font-semibold text-accent hover:underline"
            href={next === "/admin" ? "/" : next}
          >
            {t("explore the map", "नक्सा हेर्नुहोस्")}
          </a>
        </p>
      </div>
    </section>
  );
}
