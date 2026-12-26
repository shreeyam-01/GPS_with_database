import type { Account, Preferences, Session } from "@aayo/transit";
import { Link } from "@tanstack/react-router";
import {
  Bookmark,
  BusFront,
  History,
  House,
  Inbox,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Trash2,
  UserRound,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { focusHeading } from "../focus";
import { accountRequest, useAccount } from "../rider/account";
import { useLanguage } from "../rider/language";
import { useNetwork } from "../rider/network";
import { Password, useAction } from "./fields";

type Action = "saved" | "recent" | "password" | "delete";

export function Settings({ user }: { user: Account }) {
  const { network } = useNetwork();
  const { preferences, update, logout } = useAccount();
  const { ne, t, mode, name } = useLanguage();
  const { run, feedback, busy, online, reset } = useAction();
  const readOnly = busy || !online;
  const dialog = useRef<HTMLDialogElement>(null);
  const [action, setAction] = useState<Action | null>(null);
  const operator = user.role === "admin";
  const stops = [...network.stops].sort((a, b) => name(a).localeCompare(name(b), ne ? "ne" : "en"));
  const actions = {
    saved: t("Clear saved stops and lines", "सुरक्षित बिसौनी र मार्ग हटाउनुहोस्"),
    recent: t("Clear recent stops", "हालै हेरेका बिसौनी हटाउनुहोस्"),
    password: t("Change password", "पासवर्ड फेर्नुहोस्"),
    delete: t("Delete account", "खाता मेटाउनुहोस्"),
  };
  useEffect(() => {
    if (action) dialog.current?.showModal();
  }, [action]);
  function open(value: Action) {
    reset();
    setAction(value);
  }
  function save(changes: Partial<Preferences>) {
    void run(() => update(changes), t("Preferences saved.", "रोजाइ सुरक्षित भयो।"));
  }
  async function confirm(data: FormData) {
    if (action === "delete") {
      await accountRequest<Session>("account", "DELETE", { password: data.get("password") });
      window.location.replace("/");
      return;
    }
    if (action === "password") {
      if (data.get("newPassword") !== data.get("repeatPassword"))
        throw new Error(t("The new passwords don’t match.", "नयाँ पासवर्डहरू मिलेनन्।"));
      await accountRequest<Session>("password", "PUT", {
        currentPassword: data.get("password"),
        newPassword: data.get("newPassword"),
      });
    } else if (action === "saved" || action === "recent") {
      await update({ [action]: [] });
    }
    dialog.current?.close();
  }
  return (
    <section className="account-card w-full max-w-2xl p-5 sm:p-8">
      <div className="flex flex-wrap items-center gap-3">
        <span className="grid size-12 place-items-center rounded-2xl bg-blue-50 text-accent">
          <UserRound />
        </span>
        <div className="min-w-0 flex-[1_1_130px]">
          <p className="text-sm font-medium text-muted">
            {operator ? t("Operator", "सञ्चालक") : t("Rider", "यात्रु")}
          </p>
          <h1 ref={focusHeading} tabIndex={-1}>
            {user.username}
          </h1>
        </div>
        <button
          type="button"
          className="account-link"
          disabled={readOnly}
          onClick={() =>
            void run(async () => {
              await logout();
              window.location.replace("/");
            })
          }
        >
          <LogOut />
          {t("Sign out", "साइन आउट")}
        </button>
      </div>
      <nav className="mt-5 flex flex-wrap gap-3">
        <Link className="primary" to="/saved">
          <Bookmark />
          {t("Saved", "सुरक्षित")}
        </Link>
        {operator && online && (
          <a className="account-link border border-line" href="/admin">
            <LayoutDashboard />
            {t("Operator dashboard", "सञ्चालक ड्यासबोर्ड")}
          </a>
        )}
      </nav>
      {!action && !online && feedback}
      <fieldset disabled={readOnly} className="my-6 grid gap-4 border-y border-line py-6">
        <h2>{t("Travel preferences", "यात्राका रोजाइ")}</h2>
        <div>
          <label htmlFor="home-stop">{t("Home stop", "घर नजिकको बिसौनी")}</label>
          <div className="account-field">
            <House />
            <select
              id="home-stop"
              value={preferences.homeStop ?? ""}
              onChange={(event) => save({ homeStop: event.target.value || null })}
            >
              <option value="">{t("No home stop", "छानिएको छैन")}</option>
              {stops.map((stop) => (
                <option key={stop.id} value={stop.id}>
                  {name(stop)} · {t(stop.nameNe, stop.name)}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div>
          <label htmlFor="default-mode">
            {t("Default vehicle type", "पूर्वनिर्धारित सवारीको प्रकार")}
          </label>
          <div className="account-field">
            <BusFront />
            <select
              id="default-mode"
              value={preferences.mode}
              onChange={(event) => save({ mode: event.target.value as Preferences["mode"] })}
            >
              <option value="all">{t("All vehicles", "सबै सवारी")}</option>
              {(["bus", "micro", "tempo", "minibus"] as const)
                .filter((id) => network.routes.some((r) => r.mode === id))
                .map((id) => (
                  <option key={id} value={id}>
                    {mode(id)}
                  </option>
                ))}
            </select>
          </div>
        </div>
      </fieldset>
      {!action && online && feedback}
      <h2 className="my-3">{t("Manage account", "खाता व्यवस्थापन")}</h2>
      <div className="grid gap-1">
        {(["saved", "recent"] as const).map((key) => (
          <button
            type="button"
            key={key}
            className="account-row"
            disabled={readOnly || !preferences[key].length}
            onClick={() => open(key)}
          >
            {key === "saved" ? <Bookmark /> : <History />}
            {actions[key]} <span className="ml-auto">{preferences[key].length}</span>
          </button>
        ))}
        {!operator && (
          <>
            {online && (
              <a href="/inbox" className="account-row">
                <Inbox />
                {t("Suggestion inbox", "सुझाव पेटिका")}
              </a>
            )}
            <button
              type="button"
              disabled={readOnly}
              className="account-row"
              onClick={() => open("password")}
            >
              <KeyRound />
              {actions.password}
            </button>
            <button
              type="button"
              disabled={readOnly}
              className="account-row text-red-700"
              onClick={() => open("delete")}
            >
              <Trash2 />
              {actions.delete}
            </button>
          </>
        )}
      </div>
      <dialog
        ref={dialog}
        aria-labelledby="account-confirm"
        className="m-auto w-[min(92%,420px)] rounded-2xl p-6 text-ink shadow-xl backdrop:bg-slate-950/40"
        onCancel={(event) => {
          if (busy) event.preventDefault();
        }}
        onClose={() => setAction(null)}
      >
        {action && (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              const data = new FormData(event.currentTarget);
              void run(
                () => confirm(data),
                action === "password"
                  ? t("Password changed.", "पासवर्ड फेरियो।")
                  : t("Cleared.", "हटाइयो।"),
              );
            }}
          >
            <fieldset disabled={busy} className="grid gap-4">
              <h2 id="account-confirm">{actions[action]}</h2>
              {action === "delete" && (
                <p>
                  {t(
                    "This permanently deletes your account, saved stops, lines, preferences and any suggestion inboxes and notes you received.",
                    "तपाईंको खाता, सुरक्षित बिसौनी, मार्ग, रोजाइ, सुझाव पेटिका र आएका सुझावहरू सधैँका लागि मेटिनेछन्।",
                  )}
                </p>
              )}
              {action === "password" || action === "delete" ? (
                <>
                  <input
                    type="hidden"
                    autoComplete="username"
                    name="username"
                    value={user.username}
                  />
                  <Password name="password" label={t("Current password", "हालको पासवर्ड")} />
                </>
              ) : (
                <p>
                  {t(
                    "This removes these items from your account on all devices. You can’t undo this.",
                    "सबै उपकरणमा तपाईंको खाताबाट यी विवरण हट्नेछन्। यो कार्य उल्टाउन सकिँदैन।",
                  )}
                </p>
              )}
              {action === "password" && (
                <>
                  <Password fresh name="newPassword" label={t("New password", "नयाँ पासवर्ड")} />
                  <Password
                    fresh
                    name="repeatPassword"
                    label={t("Confirm new password", "नयाँ पासवर्ड पुष्टि गर्नुहोस्")}
                  />
                </>
              )}
              {feedback}
              <div className="flex flex-wrap justify-end gap-2">
                <button
                  type="button"
                  className="account-link"
                  onClick={() => dialog.current?.close()}
                >
                  {t("Cancel", "रद्द गर्नुहोस्")}
                </button>
                <button
                  type="submit"
                  disabled={!online}
                  className={action === "password" ? "primary" : "account-danger"}
                >
                  {busy
                    ? t("Please wait…", "पर्खनुहोस्…")
                    : action === "saved" || action === "recent"
                      ? t("Clear", "हटाउनुहोस्")
                      : actions[action]}
                </button>
              </div>
            </fieldset>
          </form>
        )}
      </dialog>
    </section>
  );
}
