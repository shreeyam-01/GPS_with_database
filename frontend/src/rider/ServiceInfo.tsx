import { scheduledUnit } from "@aayo/transit";
import { Compass, Info, WifiOff, X } from "lucide-react";
import { asset, pageLink, preview } from "../site";
import { GuideLink } from "./GuideLink";
import { useLanguage } from "./language";
import { type Feed, useNetwork } from "./network";
import { Modal } from "./Search";

type Props = {
  feed: Feed;
  outage: string;
  animate: boolean;
  allowMotion: boolean;
  setAnimate: (value: boolean) => void;
  close: () => void;
  retry: () => void;
  coverage: () => void;
};

export function ServiceInfo({
  feed,
  outage,
  animate,
  allowMotion,
  setAnimate,
  close,
  retry,
  coverage,
}: Props) {
  const { t, ne } = useLanguage();
  const { network } = useNetwork();
  const { online } = feed;
  const simulation = network.demo || network.simulation;
  const pilot = network.source === "pilot";
  const title = t("Service information", "सेवा विवरण");
  return (
    <Modal label={title} close={close}>
      <div className="modal-head">
        <Info />
        <h2 className="flex-1 font-semibold">{title}</h2>
        <button
          type="button"
          className="icon-button"
          aria-label={t("Close", "बन्द")}
          onClick={close}
        >
          <X />
        </button>
      </div>
      <div className="info-body modal-scroll">
        <div className="guide-links">
          {online && <a href={pageLink(ne ? "/ne" : "/about")}>{t("About Aayo", "आयोबारे")}</a>}
          <GuideLink to="/fares">{t("Fares & discounts", "भाडा र छुट")}</GuideLink>
          <GuideLink to="/offline">{t("Offline map", "अफलाइन नक्सा")}</GuideLink>
          {online && (
            <GuideLink to="/contribute">
              {t("Report a route or stop", "मार्ग वा बिसौनीबारे जानकारी दिनुहोस्")}
            </GuideLink>
          )}
        </div>
        {feed.unavailable && (
          <>
            <p>{outage}</p>
            {online ? (
              <button type="button" className="quiet" onClick={retry}>
                <WifiOff /> {t("Retry vehicle updates", "सवारीको विवरण फेरि खोज्नुहोस्")}
              </button>
            ) : (
              <p>
                {t(
                  "Vehicle updates resume when you reconnect.",
                  "इन्टरनेट फेरि जोडिएपछि सवारीको विवरण आफैँ अद्यावधिक हुन्छ।",
                )}
              </p>
            )}
          </>
        )}
        <h2>
          {simulation ? t("Simulated service", "सिमुलेसन सेवा") : t("GPS service", "जीपीएस सेवा")}
        </h2>
        {simulation && (
          <p>
            {t(
              "These vehicles are simulated. No transit operator is providing this feed.",
              "यहाँ देखाइएका सवारी सिमुलेसन हुन्। यी विवरण यातायात सञ्चालकबाट आएका होइनन्।",
            )}
          </p>
        )}
        <p>
          {pilot
            ? t(
                "Routes, stops and fares are illustrative. Confirm service with the operator before travelling.",
                "मार्ग, बिसौनी र भाडा उदाहरण हुन्। यात्रा अघि सञ्चालकसँग समय पक्का गर्नुहोस्।",
              )
            : t(
                "The operator supplied the routes, stops and fares. Check boarding points with your operator.",
                "मार्ग, बिसौनी र भाडा सञ्चालकले उपलब्ध गराएका हुन्। चढ्ने ठाउँ पक्का गर्नुहोस्।",
              )}
        </p>
        <button type="button" className="quiet" aria-haspopup="dialog" onClick={coverage}>
          <Compass /> {t("Route coverage", "मार्गको पहुँच")}
        </button>
        <h2>{t("Departure times", "छुट्ने समय")}</h2>
        <p>
          {t(
            "Times are in Nepal time (NPT). Estimates use speed, distance, typical stops and recent traffic where available. A registered vehicle may be off duty.",
            "समय नेपालको स्थानीय समय हो। अनुमान गति, दूरी, बिसौनीको समय र उपलब्ध भएमा हालको ट्राफिकमा आधारित छ। दर्ता भएका सबै सवारी सेवामा नहुन सक्छन्।",
          )}
        </p>
        <p>
          {t(
            "“Due” means less than 35 seconds by the latest estimate. The vehicle may already have left. Check the route sign and wait for the vehicle to stop before boarding.",
            "“आउँदै” भनेको पछिल्लो अनुमानअनुसार ३५ सेकेन्डभन्दा कम समय बाँकी छ। सवारी छुटिसकेको पनि हुन सक्छ। रुटको बोर्ड हेर्नुहोस् र सवारी रोकिएपछि मात्र चढ्नुहोस्।",
          )}
        </p>
        <p>
          {t(
            "Aayo checks for positions every five seconds. Predictions stop after 45 seconds without a report. The last position disappears after five minutes.",
            "हरेक पाँच सेकेन्डमा स्थान जाँचिन्छ। ४५ सेकेन्डसम्म विवरण नआए समयको अनुमान र पाँच मिनेटपछि पछिल्लो स्थान देखाइँदैन।",
          )}
        </p>
        <h2>{t("Map and location", "नक्सा र स्थान")}</h2>
        <p>
          {network.demo && feed.fresh.some(scheduledUnit)
            ? t(
                "Moving simulator markers follow the route between reports for up to 15 seconds. The age shown is the last report.",
                "सिमुलेसनका सवारी पछिल्लो विवरणपछि १५ सेकेन्डसम्म मार्गमा अघि बढ्छन्। समयले पछिल्लो विवरणको उमेर देखाउँछ।",
              )
            : t(
                "GPS markers move between reported positions. Zoom in to select more stops and vehicles.",
                "जीपीएस चिन्ह प्राप्त स्थानहरूबीच सर्छन्। थप बिसौनी र सवारी छान्न नक्सा ठूलो बनाउनुहोस्।",
              )}
        </p>
        <label className="motion-option">
          <input
            type="checkbox"
            checked={animate && allowMotion}
            disabled={!allowMotion}
            onChange={(e) => setAnimate(e.target.checked)}
          />
          {allowMotion
            ? t("Animate vehicle movement", "सवारीको चाल देखाउनुहोस्")
            : t("Motion reduced by device settings", "उपकरणको सेटिङले चाल घटाएको छ")}
        </label>
        <p>
          {t(
            "Your location and pins stay on this device. Aayo downloads streets and walking paths for the area you explore.",
            "तपाईंको स्थान र चिन्ह यही उपकरणमा रहन्छन्। आयोले तपाईंले हेरेको क्षेत्रका सडक र पैदल मार्ग डाउनलोड गर्छ।",
          )}
        </p>
        <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
          © OpenStreetMap contributors · ODbL
        </a>
        <p>
          {t("Download map data:", "नक्साको डेटा डाउनलोड गर्नुहोस्:")}{" "}
          <a href={asset("/valley.json")} download>
            {t("Valley", "उपत्यका")}
          </a>
          {" · "}
          <a href={asset("/streets.json")} download>
            {t("Streets", "सडक")}
          </a>
          {" · "}
          <a href={asset("/walking.json")} download>
            {t("Walking tiles", "पैदल मार्गको डेटा")}
          </a>
          {pilot && (
            <>
              {" · "}
              <a href={preview ? asset("/network.json") : "/api/network"} download="pilot.json">
                {t("Pilot routes", "नमुना मार्ग")}
              </a>
            </>
          )}
        </p>
        {import.meta.env.PROD && (
          <a href={asset("/licenses.txt")} target="_blank" rel="noreferrer">
            {t("Software and font licenses", "सफ्टवेयर र फन्टका अनुमतिपत्र")}
          </a>
        )}
      </div>
    </Modal>
  );
}
