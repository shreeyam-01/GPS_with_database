import type { Roster, Route } from "@aayo/transit";
import { useQuery } from "@tanstack/react-query";
import { showBelow } from "../focus";
import { asset, preview } from "../site";
import type { TrafficSections } from "../traffic";
import { GuideLink } from "./GuideLink";
import { useLanguage } from "./language";
import { useNetwork } from "./network";
import { useListOption } from "./PanelLists";

type Props = { route: Route; sections: TrafficSections };

export function ServiceDetails({ route, sections }: Props) {
  const { t, name, frequency, min } = useLanguage();
  const { network } = useNetwork();
  const [service, setService] = useListOption("service", false);
  const [traffic, setTraffic] = useListOption("traffic", false);
  const roster = useQuery({
    queryKey: ["services", network.version],
    queryFn: async ({ signal }): Promise<Roster> => {
      const response = await fetch(preview ? asset("/services.json") : "/api/services", {
        credentials: "omit",
        referrerPolicy: "no-referrer",
        cache: "no-store",
        signal,
      });
      if (!response.ok) throw new Error("Unavailable");
      return response.json();
    },
    retry: false,
    refetchInterval: 60_000,
  });
  const fleet =
    roster.data?.networkVersion === network.version && roster.isSuccess
      ? roster.data.vehicles.filter((v) => v.routeId === route.id)
      : undefined;
  const without = fleet?.filter((v) => !v.gps) ?? [];
  const f = route.frequency;
  const delay = Math.round(sections.reduce((n, s) => n + s.delay, 0) / 60000);
  return (
    <div className="route-service">
      <details
        open={service}
        onToggle={({ currentTarget }) => {
          if (currentTarget.open && !service) showBelow(currentTarget);
          setService(currentTarget.open);
        }}
      >
        <summary>
          {f ? frequency(f) : t("Service details", "सेवा विवरण")}
          {fleet && ` · ${t(`${fleet.length} registered`, `${fleet.length} दर्ता`)}`}
        </summary>
        {f && <p>{t(f.note, f.noteNe)}</p>}
        {network.simulation && ["J1", "J2", "J4"].includes(route.id) && (
          <p>
            {t("Based on the corridor published by ", "यो मार्ग ")}
            <a href="https://sajhayatayat.com.np/short-routes/">
              {t("Sajha Yatayat", "साझा यातायात")}
            </a>
            {t(
              ". The stop list and route code here are approximate. Confirm the destination before boarding.",
              "को विवरणमा आधारित छ। बिसौनी सूची र रुट कोड नमुना हुन्। चढ्नुअघि गन्तव्य पक्का गर्नुहोस्।",
            )}
          </p>
        )}
        {fleet ? (
          <>
            <p>
              {t(
                `${fleet.length - without.length} with GPS enabled · ${without.length} without GPS. Registration doesn't confirm service today.`,
                `${fleet.length - without.length} मा जीपीएस सक्रिय छ · ${without.length} मा छैन। दर्ता भएका सवारी आज सेवामा नहुन सक्छन्।`,
              )}
            </p>
            {without.length > 0 && (
              <p>
                <strong>{t("Without GPS", "जीपीएस नभएका")}: </strong>
                {without.map((v) => v.name).join(", ")}
              </p>
            )}
          </>
        ) : roster.isLoading ? (
          <p>{t("Loading vehicle list…", "सवारी सूची लोड हुँदैछ…")}</p>
        ) : (
          <p>{t("Fleet list unavailable.", "सवारी सूची उपलब्ध छैन।")}</p>
        )}
        <GuideLink to="/fares" item="service-fares">
          {t("Fare rules & concessions", "भाडा र सहुलियत")}
        </GuideLink>
      </details>
      {!!sections.length && (
        <details
          open={traffic}
          onToggle={({ currentTarget }) => {
            if (currentTarget.open && !traffic) showBelow(currentTarget);
            setTraffic(currentTarget.open);
          }}
        >
          <summary>
            {t("Recent traffic", "हालको ट्राफिक")} ·{" "}
            {delay === 0
              ? t("Near usual time", "सामान्य समय")
              : t(`${delay > 0 ? "+" : ""}${delay} min`, `${delay > 0 ? "+" : ""}${delay} मिनेट`)}
          </summary>
          <p>
            {t(
              "Red: heavy. Amber: slow. Green: flowing. The time difference covers the sections below, using GPS speeds in this direction over the last 5–10 minutes.",
              "रातो: जाम। पहेँलो: सुस्त। हरियो: सहज। तलका खण्डमा पछिल्लो ५–१० मिनेटको यस दिशाको जीपीएस गतिका आधारमा समयको फरक देखाइएको छ।",
            )}
          </p>
          {sections.map(({ from, to, level, ms }) => (
            <p key={from.id}>
              <strong style={{ color: level.text }}>{t(level.label, level.ne)}</strong>
              {` · ${name(from)} → ${name(to)} · ${min(Math.ceil(ms / 60000))}`}
            </p>
          ))}
        </details>
      )}
    </div>
  );
}
