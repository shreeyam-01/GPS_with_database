import { type Arrival, type Direction, destination, type Stop } from "@aayo/transit";
import { BusFront, ChevronRight, CornerUpRight, LocateFixed, Navigation } from "lucide-react";
import { BoardingHelp } from "./BoardingHelp";
import { Badge, Empty, type Favorites, type Filter, ModeFilter, Save } from "./common";
import { useLanguage } from "./language";
import { type Feed, useNetwork } from "./network";

type Props = {
  stop: Stop;
  feed: Feed;
  favorites: Favorites;
  filter: Filter;
  setFilter: (mode: Filter) => void;
  open: (arrival: Arrival) => void;
  openRoute: (id: string, direction: Direction) => void;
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
  openRoute,
  plan,
  locate,
  distance,
}: Props) {
  const { t, name, mode, when, time } = useLanguage();
  const { index } = useNetwork();
  const board = feed.board.get(stop.id) ?? [];
  const groups = new Map<string, Arrival[]>();
  for (const a of board) {
    if (filter !== "all" && a.line.route.mode !== filter) continue;
    const key = `${a.line.route.id}:${a.direction}`;
    const items = groups.get(key) ?? [];
    if (items.length < 2) items.push(a);
    groups.set(key, items);
  }
  // GPS coverage can differ by direction. Keep the catalogue useful even
  // before the first device checks in or after a feed interruption.
  const untimed = (index.serving.get(stop.id) ?? []).flatMap((line) => {
    if (filter !== "all" && line.route.mode !== filter) return [];
    return ([1, -1] as const).flatMap((direction) => {
      const key = `${line.route.id}:${direction}`;
      const end = destination(line, direction);
      if (end.id === stop.id || groups.has(key)) return [];
      return [{ key, route: line.route, direction, end }];
    });
  });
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
              <BoardingHelp stop={stop} openRoute={openRoute} />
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
        <h2>
          {groups.size || feed.loading
            ? t("Next departures", "अब छुट्ने सवारी")
            : t("Routes at this stop", "यो बिसौनीका मार्गहरू")}
        </h2>
        <span className={feed.unavailable || (!feed.loading && !groups.size) ? "warning" : ""}>
          <span className="signal-dot" />
          {feed.mismatch
            ? t("Updating", "अद्यावधिक")
            : feed.unavailable
              ? t("Offline", "अफलाइन")
              : feed.loading
                ? t("Loading", "लोड हुँदैछ")
                : groups.size
                  ? t("Updating", "अद्यावधिक")
                  : t("No estimates", "अनुमान उपलब्ध छैन")}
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
      ) : !untimed.length ? (
        <Empty icon={BusFront} title={t("No routes for this type", "यो प्रकारका मार्ग छैनन्")}>
          <button type="button" className="quiet" onClick={() => setFilter("all")}>
            {t("Show all vehicle types", "सबै सवारी देखाउनुहोस्")}
          </button>
        </Empty>
      ) : null}
      {!feed.loading && untimed.length > 0 && (
        <>
          {groups.size > 0 && (
            <h2 className="section-label">
              {t("Directions without estimates", "समय अनुमान नभएका दिशाहरू")}
            </h2>
          )}
          {untimed.map(({ key, route, direction, end }) => (
            <button
              type="button"
              key={key}
              className="list-row"
              onClick={() => openRoute(route.id, direction)}
            >
              <Badge route={route} />
              <span className="row-text">
                <strong>{name(end)}</strong>
                <small>
                  {mode(route.mode)} · {t("View stops", "बिसौनी हेर्नुहोस्")}
                </small>
              </span>
              <ChevronRight className="chevron" />
            </button>
          ))}
        </>
      )}
      <button type="button" className="near-button" onClick={locate}>
        <LocateFixed />
        {t("Find my nearest stop", "मेरो नजिकको बिसौनी")}
      </button>
      <p className="panel-note">
        {!feed.loading && untimed.length
          ? t(
              "We can’t estimate departures for routes shown without a time. Check service with the operator.",
              "समय नदेखाइएको दिशाका लागि ताजा विवरण छैन। सञ्चालकसँग सेवा पक्का गर्नुहोस्।",
            )
          : t(
              "Times are estimates based on recent vehicle positions.",
              "आगमन समय पछिल्लो स्थानमा आधारित अनुमान हो।",
            )}
      </p>
    </>
  );
}
