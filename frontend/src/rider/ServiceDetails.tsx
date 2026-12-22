import {
  type Direction,
  type Line,
  type Roster,
  type TrackedVehicle,
  travelMs,
} from "@aayo/transit";
import { useQuery } from "@tanstack/react-query";
import { asset, pageLink, preview } from "../site";
import { useLanguage } from "./language";
import { useNetwork } from "./network";

type Props = { line: Line; direction: Direction; units: TrackedVehicle[] };

export function ServiceDetails({ line, direction, units }: Props) {
  const { t, name } = useLanguage();
  const { network } = useNetwork();
  const { route, stops, offsets } = line;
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
  const current = units.find((v) => !v.offRoute && v.direction === direction && v.traffic);
  const sections = Object.entries(current?.traffic ?? {})
    .map(([key, speed]) => {
      const i = Number(key);
      const from = direction === 1 ? i : i + 1;
      const to = from + direction;
      const span = offsets[i + 1] - offsets[i];
      const ms = travelMs(line, span, current, i);
      return { from, to, ratio: speed / route.speed, ms, delay: ms - travelMs(line, span) };
    })
    .sort((a, b) => (a.from - b.from) * direction);
  const delay = Math.round(sections.reduce((n, s) => n + s.delay, 0) / 60000);
  return (
    <div className="route-service">
      <details>
        <summary>
          {f
            ? t(`Usually every ${f.min}–${f.max} min`, `सामान्यतया ${f.min}–${f.max} मिनेटमा`)
            : t("Service details", "सेवा विवरण")}
          {fleet && ` · ${t(`${fleet.length} registered`, `${fleet.length} दर्ता`)}`}
        </summary>
        {f && <p>{t(f.note, f.noteNe)}</p>}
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
        ) : (
          <p>{t("Fleet list unavailable.", "सवारी सूची उपलब्ध छैन।")}</p>
        )}
        <a href={pageLink("/fares")}>{t("Fare rules & concessions", "भाडा र सहुलियत")}</a>
      </details>
      {!!sections.length && (
        <details>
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
          {sections.map(({ from, to, ratio, ms }) => (
            <p key={from}>
              <strong
                style={{ color: ratio < 0.5 ? "#ad2828" : ratio < 0.8 ? "#965100" : "#146547" }}
              >
                {ratio < 0.5
                  ? t("Heavy", "जाम")
                  : ratio < 0.8
                    ? t("Slow", "सुस्त")
                    : t("Flowing", "सहज")}
              </strong>
              {` · ${name(stops[from])} → ${name(stops[to])} · ${t(`${Math.ceil(ms / 60000)} min`, `${Math.ceil(ms / 60000)} मिनेट`)}`}
            </p>
          ))}
        </details>
      )}
    </div>
  );
}
