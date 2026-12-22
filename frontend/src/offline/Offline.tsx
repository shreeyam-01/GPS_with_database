import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { CheckCircle2, Download, Map as MapIcon, RefreshCw, Trash2 } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useAccount } from "../rider/account";
import { nepalClock, useLanguage } from "../rider/language";
import { useNetwork } from "../rider/network";
import { focusHeading } from "../suggestions/links";
import { currentBuild, download, inspect, plan, remove, supported } from "./storage";
import "./offline.css";

function subscribe(update: () => void) {
  window.addEventListener("online", update);
  window.addEventListener("offline", update);
  return () => {
    window.removeEventListener("online", update);
    window.removeEventListener("offline", update);
  };
}

const clock = nepalClock("minute");

export default function Offline() {
  const { network } = useNetwork();
  const { session } = useAccount();
  const language = useLanguage();
  // An offline reload cannot confirm the account or change its preferences.
  const [temporary, setTemporary] = useState<boolean>();
  const ne = temporary ?? language.ne;
  const t = (english: string, nepali: string) => (ne ? nepali : english);
  const online = useSyncExternalStore(subscribe, () => navigator.onLine);
  const enabled = supported();
  const status = useQuery({
    queryKey: ["offline", "storage"],
    queryFn: inspect,
    networkMode: "always",
    enabled,
    staleTime: 0,
    retry: false,
  });
  const estimate = useQuery({
    queryKey: ["offline", "estimate", network.version],
    queryFn: async ({ signal }) => (await plan(network, signal)).bytes,
    enabled: enabled && online,
    retry: false,
  });
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  const [progress, setProgress] = useState<number>();
  const [confirm, setConfirm] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [notice, setNotice] = useState<
    "removed" | "space" | "failed" | "cancelled" | "removeError"
  >();
  const { saved, present, free } = status.data ?? {};
  const changed = saved && (saved.version !== network.version || !currentBuild(saved.paths));
  const busy = progress !== undefined || removing;
  const locale = ne ? "ne-NP" : "en-US";
  const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  const size = (bytes: number) => `${number.format(bytes / 1_000_000)} ${t("MB", "एमबी")}`;
  async function run(deleting: boolean) {
    setNotice(undefined);
    setConfirm(false);
    const request = new AbortController();
    controller.current = request;
    try {
      if (deleting) {
        setRemoving(true);
        await remove();
        setNotice("removed");
      } else {
        setProgress(0);
        await download(network, request.signal, setProgress);
      }
    } catch (error) {
      if (deleting) setNotice("removeError");
      else if (request.signal.aborted) setNotice("cancelled");
      else
        setNotice(
          error instanceof DOMException && error.name === "QuotaExceededError" ? "space" : "failed",
        );
    } finally {
      await status.refetch();
      controller.current = null;
      setProgress(undefined);
      setRemoving(false);
    }
  }

  return (
    <main className="offline-page" lang={ne ? "ne" : "en"}>
      <div className="offline-wrap">
        <header>
          <Link to="/">
            <img src={`${import.meta.env.BASE_URL}aayo.svg`} width="32" height="32" alt="Aayo" />
            {t("Map", "नक्सा")}
          </Link>
          <button
            type="button"
            lang={ne ? "en" : "ne"}
            aria-label={ne ? "Switch to English" : "नेपालीमा हेर्नुहोस्"}
            onClick={() => {
              if (online && session && temporary === undefined) language.toggle();
              else setTemporary(!ne);
            }}
          >
            {t("नेपाली", "English")}
          </button>
        </header>
        <h1 ref={focusHeading} tabIndex={-1}>
          {t("Offline routes and map", "अफलाइन मार्ग र नक्सा")}
        </h1>
        <p>
          {t(
            "Reopen Aayo in this browser to plan trips, find stops near you and see streets without internet.",
            "इन्टरनेट नभए पनि यात्रा योजना बनाउन, नजिकका बिसौनी खोज्न र सडक हेर्न यही ब्राउजरमा आयो फेरि खोल्नुहोस्।",
          )}
        </p>
        <section>
          <h2>
            <MapIcon />
            {t("Kathmandu Valley", "काठमाडौं उपत्यका")}
          </h2>
          <p>
            {t(
              `${network.routes.length} routes · ${network.stops.length} stops · All street detail`,
              `${number.format(network.routes.length)} मार्ग · ${number.format(network.stops.length)} बिसौनी · सबै सडकको विवरण`,
            )}
          </p>
          <div role="status">
            {!enabled || status.isError ? (
              <p>
                {t(
                  "Downloads need the built site on HTTPS or localhost and a browser that allows site storage.",
                  "डाउनलोड गर्न HTTPS वा localhost मा निर्मित साइट र डाटा राख्न दिने ब्राउजर चाहिन्छ।",
                )}
              </p>
            ) : saved ? (
              <>
                <strong>
                  <CheckCircle2 />
                  {t("Ready offline", "अफलाइन चलाउन तयार")}
                </strong>
                <p>
                  {size(saved.bytes)} ·{" "}
                  {new Date(saved.savedAt).toLocaleDateString(locale, {
                    timeZone: "Asia/Kathmandu",
                  })}{" "}
                  {clock[ne ? "ne" : "en"](saved.savedAt)}
                </p>
                <p>
                  {t("Route version", "मार्ग संस्करण")} <code>{saved.version}</code>
                </p>
                {changed && (
                  <p>
                    {t(
                      "A newer version is available. Update before travelling.",
                      "नयाँ संस्करण उपलब्ध छ। यात्रा अघि अद्यावधिक गर्नुहोस्।",
                    )}
                  </p>
                )}
              </>
            ) : present ? (
              <p>
                {t(
                  "Some files are missing. Download again.",
                  "केही फाइल छुटेका छन्। फेरि डाउनलोड गर्नुहोस्।",
                )}
              </p>
            ) : null}
            {notice === "removed" && <p>{t("Download removed.", "डाउनलोड हटाइयो।")}</p>}
            {notice === "cancelled" && <p>{t("Download cancelled.", "डाउनलोड रद्द भयो।")}</p>}
            {notice === "space" && (
              <p>
                {t(
                  "Storage full. Free some space and try again.",
                  "भण्डारण भरियो। ठाउँ खाली गरेर फेरि प्रयास गर्नुहोस्।",
                )}
              </p>
            )}
            {notice === "failed" && (
              <p>
                {t(
                  "Download failed. Check the connection and storage, then reload and try again.",
                  "डाउनलोड भएन। इन्टरनेट र खाली ठाउँ जाँचेर पृष्ठ फेरि खोल्नुहोस् र प्रयास गर्नुहोस्।",
                )}
              </p>
            )}
            {notice === "removeError" && (
              <p>
                {t(
                  "Couldn’t finish removing files. Check browser storage.",
                  "सबै फाइल हटाउन सकिएन। ब्राउजरको भण्डारण जाँच्नुहोस्।",
                )}
              </p>
            )}
          </div>
          {status.data && (
            <>
              {!online && (
                <p>
                  {t("Connect to download or update.", "डाउनलोड वा अद्यावधिक गर्न इन्टरनेट जोड्नुहोस्।")}
                </p>
              )}
              {online && estimate.data !== undefined && (
                <p>
                  {t("Space needed", "चाहिने ठाउँ")}: {size(estimate.data)}
                </p>
              )}
              {free !== undefined && (
                <p>
                  {t("Browser space available (approx.)", "ब्राउजरमा खाली ठाउँ (करिब)")}: {size(free)}
                </p>
              )}
              {progress !== undefined ? (
                <>
                  <progress
                    aria-label={t("Downloading", "डाउनलोड हुँदैछ")}
                    value={progress}
                    max={100}
                  />
                  <button type="button" onClick={() => controller.current?.abort()}>
                    {t("Cancel download", "डाउनलोड रद्द गर्नुहोस्")} · {number.format(progress)}%
                  </button>
                </>
              ) : confirm ? (
                <>
                  <p>
                    {t(
                      "Remove the routes and map from this browser?",
                      "यो ब्राउजरबाट मार्ग र नक्सा हटाउने हो?",
                    )}
                  </p>
                  <button type="button" className="offline-remove" onClick={() => run(true)}>
                    {t("Yes, remove", "हो, हटाउनुहोस्")}
                  </button>
                  <button type="button" onClick={() => setConfirm(false)}>
                    {t("Cancel", "रद्द गर्नुहोस्")}
                  </button>
                </>
              ) : (
                <>
                  <button
                    className="primary"
                    type="button"
                    disabled={!online || busy}
                    onClick={() => run(false)}
                  >
                    {saved ? <RefreshCw /> : <Download />}
                    {saved
                      ? t("Update download", "डाउनलोड अद्यावधिक गर्नुहोस्")
                      : t("Download routes and map", "मार्ग र नक्सा डाउनलोड गर्नुहोस्")}
                  </button>
                  {present && (
                    <button
                      type="button"
                      className="offline-remove"
                      disabled={busy}
                      onClick={() => setConfirm(true)}
                    >
                      <Trash2 />
                      {t("Remove download", "डाउनलोड हटाउनुहोस्")}
                    </button>
                  )}
                </>
              )}
            </>
          )}
        </section>
        <nav>
          <Link to="/plan">{t("Plan trip", "योजना")}</Link>
          <Link to="/routes">{t("Routes", "मार्ग")}</Link>
          <Link to="/">{t("Open map", "नक्सा खोल्नुहोस्")}</Link>
        </nav>
        <p>
          {t(
            "Live arrivals and accounts need internet. Your location stays on your device. Browsers may clear downloads when space runs low.",
            "आगमनको ताजा समय र खाताका लागि इन्टरनेट चाहिन्छ। तपाईंको स्थान आफ्नै यन्त्रमा रहन्छ। ठाउँ कम हुँदा ब्राउजरले डाउनलोड हटाउन सक्छ।",
          )}
        </p>
        <a href="https://www.openstreetmap.org/copyright" rel="noreferrer">
          © OpenStreetMap contributors
        </a>
      </div>
    </main>
  );
}
