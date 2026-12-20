import type { Arrival, Stop } from "@aayo/transit";
import { BusFront, ChevronRight, CornerUpRight, LocateFixed, Navigation } from "lucide-react";
import { Badge, Empty, type Favorites, type Filter, ModeFilter, Save } from "./common";
import { useLanguage } from "./language";
import type { Feed } from "./network";

type Props = {
  stop: Stop;
  feed: Feed;
  favorites: Favorites;
  filter: Filter;
  setFilter: (mode: Filter) => void;
  open: (arrival: Arrival) => void;
  plan: () => void;
  locate: () => void;
  distance?: number;
};

export function StopBoard({
  stop,
  feed,
  favorites,
  filter,
  setFilter,
  open,
  plan,
  locate,
  distance,
}: Props) {
  const { t, name, mode, when, time } = useLanguage();
  const board = feed.board.get(stop.id) ?? [];
  const groups = new Map<string, Arrival[]>();
  for (const a of board) {
    if (filter !== "all" && a.line.route.mode !== filter) continue;
    const key = `${a.line.route.id}:${a.direction}`;
    const items = groups.get(key) ?? [];
    items.push(a);
    groups.set(key, items);
  }
  return (
    <>
      <div className="stop-head">
        <div className="flex min-w-0 items-center gap-2">
          <div className="min-w-0 flex-1">
            <h1>{name(stop)}</h1>
            <div className="muted-info">
              <span>{t(stop.nameNe, stop.name)}</span>
              {distance !== undefined && (
                <span className="inline-flex items-center gap-1">
                  <Navigation />
                  {distance < 1000
                    ? `${Math.round(distance)} m`
                    : `${(distance / 1000).toFixed(1)} km`}
                </span>
              )}
            </div>
          </div>
          <Save id={`stop:${stop.id}`} favorites={favorites} />
          <button
            className="icon-button directions"
            type="button"
            title={t("Directions from here", "यहाँबाट यात्रा")}
            aria-label={t("Directions from here", "यहाँबाट यात्रा")}
            onClick={plan}
          >
            <CornerUpRight />
          </button>
        </div>
      </div>
      <ModeFilter value={filter} onChange={setFilter} />
      <div className="board-head">
        <h2>{t("Next departures", "अब छुट्ने सवारी")}</h2>
        <span className={feed.unavailable ? "warning" : ""}>
          <span className="signal-dot" />
          {feed.mismatch
            ? t("Updating", "अद्यावधिक")
            : feed.unavailable
              ? t("Offline", "अफलाइन")
              : feed.loading
                ? t("Loading", "लोड हुँदैछ")
                : t("Updating", "अद्यावधिक")}
        </span>
      </div>
      {feed.loading ? (
        <div className="skeleton" role="status" aria-label={t("Loading departures", "लोड हुँदैछ")} />
      ) : groups.size > 0 ? (
        [...groups.entries()].map(([key, [a, next]]) => {
          const { route } = a.line;
          const wait = (a.at - feed.now) / 1000;
          return (
            <button type="button" key={key} className="list-row departure" onClick={() => open(a)}>
              <Badge route={route} />
              <span className="row-text">
                <strong>{name(a.destination)}</strong>
                <small>
                  {mode(route.mode)} · {a.vehicle.name}
                </small>
              </span>
              <span className="eta">
                <strong className={wait < 180 ? "soon" : ""}>{when(wait)}</strong>
                <small>
                  {next
                    ? `${t("then", "त्यसपछि")} ${when((next.at - feed.now) / 1000)}`
                    : time(a.at)}
                </small>
              </span>
              <ChevronRight className="chevron" />
            </button>
          );
        })
      ) : (
        <Empty
          icon={BusFront}
          title={
            feed.unavailable
              ? t("Departures unavailable", "प्रस्थान विवरण उपलब्ध छैन")
              : t("No current departures", "अहिले सवारी उपलब्ध छैन")
          }
        >
          {t(
            "Try another stop or vehicle type. Only recent GPS reports are used.",
            "अर्को बिसौनी वा सवारी छान्नुहोस्।",
          )}
        </Empty>
      )}
      <button type="button" className="near-button" onClick={locate}>
        <LocateFixed />
        {t("Find my nearest stop", "मेरो नजिकको बिसौनी")}
      </button>
      <p className="panel-note">
        {t(
          "Times are estimates based on recent vehicle positions.",
          "आगमन समय पछिल्लो स्थानमा आधारित अनुमान हो।",
        )}
      </p>
    </>
  );
}
