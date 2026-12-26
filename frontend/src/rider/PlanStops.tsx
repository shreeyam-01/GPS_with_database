import { directStops, type Stop } from "@aayo/transit";
import { LocateFixed, MapPin, MapPinned } from "lucide-react";
import { useMemo } from "react";
import { showBelow } from "../focus";
import { useAccount } from "./account";
import { StopRow } from "./common";
import { useLanguage } from "./language";
import { useNetwork } from "./network";
import { useListOption } from "./PanelLists";
import { Results } from "./Search";

type Props = {
  from?: Stop;
  to?: Stop;
  pick: (stop: Stop, direct: boolean) => void;
  pickMap?: () => void;
  pin: () => void;
  locate: () => void;
};

/** Keep browsing available without a keyboard, location permission or a feed. */
export function PlanStops({ from, to, pick, pickMap, pin, locate }: Props) {
  const { preferences } = useAccount();
  const { network, index } = useNetwork();
  const { t, ne, name } = useLanguage();
  const anchor = from ?? to;
  const [all, setAll] = useListOption("allStops", false);
  const { direct, regular, familiar } = useMemo(() => {
    const direct = anchor ? directStops(index, anchor.id) : undefined;
    const usual = new Set([
      preferences.homeStop,
      ...preferences.saved.filter((key) => key.startsWith("stop:")).map((key) => key.slice(5)),
      ...preferences.recent,
    ]);
    const regular: Stop[] = [];
    const familiar: Stop[] = [];
    for (const stop of network.stops) {
      if (stop === anchor || (!all && direct && !direct.has(stop.id))) continue;
      if (usual.has(stop.id)) familiar.push(stop);
      else regular.push(stop);
    }
    const collator = new Intl.Collator(ne ? "ne-NP" : "en");
    const key = ne ? "nameNe" : "name";
    regular.sort((a, b) => collator.compare(a[key], b[key]));
    return { direct, regular, familiar };
  }, [index, network, anchor, preferences, all, ne]);
  const row = (s: Stop) => (
    <StopRow
      key={s.id}
      stop={s}
      direct={direct && (direct.get(s.id) ?? [])}
      onSelect={() => pick(s, !!direct && !all)}
    />
  );
  return (
    <div className="plan-stops">
      <div className="stop-actions">
        {!from && (
          <button type="button" className="quiet" onClick={locate}>
            <LocateFixed />
            {t("Find my nearest stop", "मेरो नजिकको बिसौनी")}
          </button>
        )}
        <button type="button" className="quiet" onClick={pin} aria-haspopup="dialog">
          <MapPin />
          {from
            ? t("Pin your destination", "गन्तव्य छान्नुहोस्")
            : t("Pin your starting point", "सुरु गर्ने ठाउँ छान्नुहोस्")}
        </button>
        {pickMap ? (
          <button type="button" className="quiet" onClick={pickMap}>
            <MapPinned />
            {t("Pick a stop on map", "नक्सामा बिसौनी छान्नुहोस्")}
          </button>
        ) : (
          <span>{t("Or tap a stop on the map", "वा नक्सामा बिसौनी थिच्नुहोस्")}</span>
        )}
      </div>
      {direct && (
        <div className="segmented">
          <button
            type="button"
            aria-pressed={!all}
            onClick={({ currentTarget }) => {
              setAll(false);
              showBelow(currentTarget);
            }}
          >
            {t("Direct", "सिधा")} ({direct.size})
          </button>
          <button
            type="button"
            aria-pressed={all}
            onClick={({ currentTarget }) => {
              setAll(true);
              showBelow(currentTarget);
            }}
          >
            {t("All stops", "सबै बिसौनीहरू")}
          </button>
        </div>
      )}
      <div key={String(all)}>
        {familiar.length > 0 && (
          <>
            <h2 className="section-label">{t("Saved and recent", "सुरक्षित र हालै हेरेका")}</h2>
            {familiar.map(row)}
          </>
        )}
        {regular.length > 0 && (
          <>
            <h2 className="section-label">
              {all || !anchor
                ? t("Choose a stop", "बिसौनी छान्नुहोस्")
                : from
                  ? t(`Direct from ${name(from)}`, `${name(from)} बाट सिधा`)
                  : t(`Direct to ${name(anchor)}`, `${name(anchor)} सम्म सिधा`)}
            </h2>
            <Results
              remember={all ? "all" : "stops"}
              items={regular}
              more={t("Show more stops", "थप बिसौनी हेर्नुहोस्")}
              continuous
              render={row}
            />
          </>
        )}
      </div>
    </div>
  );
}
