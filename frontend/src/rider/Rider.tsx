import {
  type Arrival,
  destination,
  type Leg,
  metres,
  type Stop,
  type TrackedVehicle,
} from "@aayo/transit";
import { Link } from "@tanstack/react-router";
import {
  ArrowLeft,
  ArrowUp,
  Bookmark,
  BusFront,
  ChevronDown,
  ChevronUp,
  Clock3,
  Compass,
  Info,
  Languages,
  LayoutDashboard,
  Search as Magnifier,
  Map as MapIcon,
  MapPin,
  Route,
  UserRound,
  WifiOff,
  X,
} from "lucide-react";
import {
  type PointerEvent,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { usePreventClickAfterDrag } from "../map/gestures";
import { TransitMap } from "../map/TransitMap";
import { inMap } from "../map/viewport";
import { asset, preview } from "../site";
import { useAccount } from "./account";
import { Coverage } from "./Coverage";
import { type Filter, useSaved } from "./common";
import { LineDetails } from "./LineDetails";
import { useLanguage } from "./language";
import { Nearby } from "./Nearby";
import { parentSelection, useNavigation } from "./navigation";
import { useFeed, useNetwork } from "./network";
import { PanelLists } from "./PanelLists";
import { PinPicker } from "./PinPicker";
import { Planner } from "./Planner";
import {
  LiveBoard,
  restorePanel,
  updatePanelDepth,
  useGuideReturn,
  useRiderView,
} from "./RiderLayout";
import { RoutesPanel } from "./RoutesPanel";
import { SavedPanel } from "./SavedPanel";
import { Search, type SearchFor } from "./Search";
import { ServiceInfo } from "./ServiceInfo";
import { StopBoard } from "./StopBoard";
import type { Tab } from "./tabs";
import { useRiderLocation } from "./useRiderLocation";
import { useTrip } from "./useTrip";
import { type Walk, walk } from "./walk";
import "./rider.css";

const tabs = [
  { to: "/", label: "Map", ne: "नक्सा", icon: MapIcon },
  { to: "/routes", label: "Routes", ne: "मार्ग", icon: BusFront },
  { to: "/plan", label: "Plan trip", ne: "योजना", icon: Route },
  { to: "/saved", label: "Saved", ne: "सुरक्षित", icon: Bookmark },
] as const;

// Match the bottom sheet layout. Short landscape screens keep a side panel.
const overlay = window.matchMedia("(width < 480px), (max-width: 760px) and (height > 520px)");
const motion = window.matchMedia("(prefers-reduced-motion: no-preference)");
function subscribeMotion(update: () => void) {
  motion.addEventListener("change", update);
  document.addEventListener("visibilitychange", update);
  return () => {
    motion.removeEventListener("change", update);
    document.removeEventListener("visibilitychange", update);
  };
}

export function Rider() {
  const navigation = useNavigation();
  return navigation && <RiderScreen {...navigation} />;
}

function RiderScreen({ tab, selection, go }: NonNullable<ReturnType<typeof useNavigation>>) {
  const { network, index } = useNetwork();
  const simulation = network.demo || network.simulation;
  const { session, preferences, update, saveError, dismissError } = useAccount();
  const stop =
    index.stops.get(selection.stop ?? "") ??
    index.stops.get(preferences.homeStop ?? "") ??
    index.stops.get("ratna-park") ??
    network.stops[0];
  // Keep all public positions available to the map and search. Only the
  // planner needs to recalculate transfers across the whole city on a poll.
  const live = useFeed(
    index,
    tab === "/plan"
      ? "all"
      : (index.lines.get(selection.line ?? "") ?? (tab === "/" ? stop : "none")),
  );
  const [pin, setPin] = useState<"from" | "to">();
  const [nearbyOrigin, setNearbyOrigin] = useState<Walk>();
  const {
    link: next,
    panel,
    saved,
    lists,
    sourceLine,
    returnToList,
    sheet,
    setSheet,
    typeOverride,
    setFilter,
    animate,
    setAnimate,
    walks,
    setWalks,
    start,
    finish,
  } = useRiderView(tab, selection);
  const {
    feed,
    ride,
    from,
    to,
    options,
    direct,
    active,
    journey,
    rideSelection,
    approaching,
    toChange,
    alternatives,
  } = useTrip(tab, selection, live, start);
  const line = ride?.line;
  const vehicle = ride?.vehicle;
  const walking = useMemo(() => [start, finish].filter((w): w is Walk => !!w), [start, finish]);
  const { t, ne, toggle, time, name } = useLanguage();
  const favorites = useSaved();
  const preferred = typeOverride ?? preferences.mode;
  const filter = network.routes.some((route) => route.mode === preferred) ? preferred : "all";
  const { user } = session ?? {};
  const [search, setSearch] = useState<SearchFor | null>(null);
  const [info, setInfo] = useState(false);
  const [coverage, setCoverage] = useState<{ target: SearchFor; filter: Filter }>();
  const allowMotion = useSyncExternalStore(
    subscribeMotion,
    () => motion.matches && !document.hidden,
  );
  const sheetLabel =
    sheet === "full" ? t("Show map", "नक्सा हेर्नुहोस्") : t("Expand details", "विवरण खोल्नुहोस्");
  const [stacked, setStacked] = useState(overlay.matches);
  const covered = stacked && sheet === "full";
  const handle = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const change = () => setStacked(overlay.matches);
    overlay.addEventListener("change", change);
    return () => overlay.removeEventListener("change", change);
  }, []);
  useLayoutEffect(() => {
    if (covered) handle.current?.focus({ preventScroll: true });
  }, [covered]);
  const [dismissed, setDismissed] = useState(false);
  const outage = feed.mismatch
    ? t("Routes changed.", "मार्गहरू फेरिए।")
    : feed.vehicles.length
      ? t("Updates paused.", "अद्यावधिक रोकियो।")
      : t("Vehicle updates unavailable.", "सवारीको विवरण उपलब्ध छैन।");
  const outageDetail = feed.mismatch
    ? t("Refreshing the network…", "सञ्जाल अद्यावधिक हुँदैछ…")
    : feed.vehicles.length
      ? t("Showing last known positions.", "पछिल्लो स्थान देखाइएको छ।")
      : t("Routes still work.", "मार्ग हेर्न सकिन्छ।");
  useEffect(() => {
    if (!feed.unavailable) setDismissed(false);
  }, [feed.unavailable]);
  useGuideReturn(panel, saved, !line && tab === "/" && feed.loading, !!(line && selection.vehicle));
  const sheetDrag = useRef<{ pointer: number; y: number } | null>(null);
  const { moved: dragged, ...handleEvents } = usePreventClickAfterDrag();
  const searchOrigin =
    tab === "/plan" ? from : tab === "/" && selection.stop === stop.id ? stop : undefined;
  const picking = tab === "/plan" && !line && (!from || !to);
  const searchTarget = picking ? (from ? "to" : "from") : "any";
  const lines = useMemo(
    () =>
      [...index.lines.values()].filter(
        (l) =>
          line ||
          tab === "/plan" ||
          tab === "/saved" ||
          filter === "all" ||
          l.route.mode === filter,
      ),
    [filter, tab, line, index],
  );
  const visible = useMemo(() => {
    if (picking) return [];
    if (approaching)
      return Array.from(approaching.values(), ({ entry }) => entry.vehicle).filter((v) =>
        inMap(v.point),
      );
    const included = new Set(line ? [line.route.id] : lines.map((l) => l.route.id));
    return feed.fresh.filter((v) => included.has(v.routeId) && inMap(v.point));
  }, [line, lines, picking, approaching, feed.fresh]);
  function mapCount() {
    if (picking) return t("Pick a stop", "बिसौनी छान्नुहोस्");
    if (feed.loading) return t("Connecting…", "जोडिँदै…");
    if (journey) return t(`${visible.length} approaching`, `${visible.length} सवारी आउँदै`);
    return t(
      visible.length === 1 ? "1 vehicle" : `${visible.length} vehicles`,
      `${visible.length} सवारी`,
    );
  }
  const focusKey = [
    network.version,
    tab,
    stop.id,
    line?.route.id,
    selection.vehicle,
    selection.reverse,
    selection.from,
    selection.to,
    selection.option,
    selection.direct,
  ].join(":");
  const [reopened, setReopened] = useState(0);
  const panelKey = `${focusKey}:${reopened}`;
  const previousKey = useRef({ panelKey, focusKey });
  const geo = useRiderLocation(
    panelKey,
    !!(search || info || coverage || pin),
    to,
    (s, target, access) => chooseStop(s, target, false, access),
  );
  const { location, locating, nearby, setNearby, problem } = geo;
  const notice =
    problem?.reason === "outside"
      ? t("No stop within 5 km.", "५ किमिभित्र बिसौनी छैन।")
      : problem?.reason === "unavailable"
        ? t("Location requires a secure browser connection.", "सुरक्षित ब्राउजर जडान आवश्यक छ।")
        : problem && t("Couldn’t get your location.", "स्थान पाउन सकिएन।");
  const showOutage = feed.unavailable && !dismissed && !saveError && !notice && !locating;
  useLayoutEffect(() => {
    if (previousKey.current.panelKey !== panelKey) {
      const returning = previousKey.current.focusKey !== focusKey;
      previousKey.current = { panelKey, focusKey };
      const body = panel.current;
      if (!body) return;
      if (saved && returning && restorePanel(body, saved)) return;
      body.scrollTop = 0;
      updatePanelDepth(body);
      const card = body.querySelector<HTMLElement>(".vehicle-card");
      card?.focus({ preventScroll: true });
      if (!card && document.activeElement === document.body)
        body.querySelector("h1")?.focus({ preventScroll: true });
      // Wait for a resizing sheet to reach its final height. Scrolling
      // against the previous height can push the route sign out of view.
      if (card && !body.parentElement?.getAnimations().length)
        card.querySelector(".alight-selection")?.scrollIntoView({ block: "nearest" });
    }
  }, [panelKey, panel, saved, focusKey]);
  useEffect(() => {
    const target = (event: KeyboardEvent) => {
      if (
        search ||
        info ||
        coverage ||
        (event.target instanceof Element && event.target.closest("dialog"))
      )
        return;
      if (event.key === "/" && !event.metaKey && !event.ctrlKey && !event.altKey) {
        event.preventDefault();
        setSearch(searchTarget);
      }
      if (event.key === "Escape") setSheet("normal");
    };
    window.addEventListener("keydown", target);
    return () => window.removeEventListener("keydown", target);
  }, [search, info, coverage, searchTarget, setSheet]);
  function chooseTab(to: Tab) {
    if (to === tab && !line) {
      setSheet(to === "/" ? "normal" : "full");
      scrollToTop();
      return;
    }
    if (to === tab && line) return back();
    setSheet(to === "/" ? "normal" : "full");
    setFilter(undefined);
    go(to, to === "/" && selection.stop === stop.id ? { stop: stop.id } : {});
  }
  function scrollToTop() {
    const body = panel.current;
    if (!body) return;
    body.scrollTop = 0;
    body.querySelector("h1")?.focus({ preventScroll: true });
  }
  function back() {
    if (returnToList()) return;
    go(tab, parentSelection(selection));
    setSheet(tab === "/" ? "normal" : "full");
  }
  function openRoute(id: string) {
    go(tab, { line: id });
    setSheet("normal");
  }
  function chooseStop(s: Stop, target: SearchFor = "any", preferDirect = false, access?: Walk) {
    setSearch(null);
    setFilter(undefined);
    if (target === "any") {
      setNearbyOrigin(access);
      setSheet("normal");
      if (tab === "/" && !line && s === stop) setReopened((n) => n + 1);
      go("/", { stop: s.id });
    } else {
      setWalks((prev) => ({ ...prev, [target]: access }));
      setSheet("full");
      go("/plan", {
        from: target === "from" ? s.id : from?.id,
        to: target === "to" ? s.id : to?.id,
        direct: preferDirect || undefined,
      });
    }
  }
  function openLeg(leg: Leg) {
    setSheet("normal");
    go(tab, {
      ...rideSelection,
      line: leg.line.route.id,
      vehicle: leg.vehicleId ?? undefined,
      boarding: leg.from.id,
      alight: leg.to.id,
      at: leg.departure ?? undefined,
      reverse: leg.direction === -1,
    });
  }
  function continueFrom(change: Stop) {
    // Only the rider knows when they're ready to board at the interchange.
    // Start a new search there; Back on the original ride still shows the whole trip.
    chooseStop(change, "from");
  }
  function tapStop(s: Stop) {
    if (tab !== "/plan" || line) return chooseStop(s);
    if (s === from || s === to) return setSearch(s === from ? "from" : "to");
    const connection = journey?.legs.find((leg) => leg.from === s);
    if (connection) return openLeg(connection);
    chooseStop(s, from ? "to" : "from");
  }
  function selectResult(s: Stop, target: SearchFor | "directions") {
    if (user && feed.online && preferences.recent[0] !== s.id) {
      const recent = [s.id, ...preferences.recent.filter((id) => id !== s.id)].slice(0, 8);
      void update({ recent }).catch(() => {});
    }
    geo.dismiss();
    if (target !== "directions") return chooseStop(s, target);
    setSearch(null);
    setFilter(undefined);
    setSheet("full");
    // The default board is a browsing location, not the rider's origin.
    const access = tab === "/plan" ? walks.from : nearbyOrigin;
    setWalks({ from: access?.stop === searchOrigin ? access : undefined });
    go("/plan", { from: searchOrigin?.id, to: s.id });
  }
  function revealCard(v: TrackedVehicle) {
    setSheet("normal");
    setSearch(null);
    if (v.id === vehicle?.id) setReopened((n) => n + 1);
  }
  function showVehicle(v: TrackedVehicle, departure?: Arrival, alight?: Stop) {
    revealCard(v);
    go(tab, {
      ...rideSelection,
      line: v.routeId,
      vehicle: v.id,
      reverse: departure ? departure.direction === -1 : undefined,
      boarding: departure?.stop.id,
      alight: alight?.id,
      at: departure?.at,
    });
  }
  function selectVehicle(v: TrackedVehicle) {
    // The same vehicle can be selected again from the map, list or search.
    // Only “Track current trip” should discard a scheduled return ride.
    if (v.id === vehicle?.id) return revealCard(v);
    const ride = (approaching ?? alternatives)?.get(v.id);
    const departure =
      tab === "/" && !line
        ? feed.board.get(stop.id)?.find((a) => !a.afterTurn && a.vehicle.id === v.id)
        : ride?.entry;
    showVehicle(v, departure, ride?.to);
  }
  function locate(target: SearchFor = "any") {
    setSearch(null);
    setNearbyOrigin(undefined);
    geo.locate(target);
  }
  function dragSheet(event: PointerEvent<HTMLButtonElement>) {
    const start = sheetDrag.current;
    if (start?.pointer !== event.pointerId) return;
    const delta = event.clientY - start.y;
    const released = event.type === "pointerup";
    if (released) sheetDrag.current = null;
    if (Math.abs(delta) < 24) return;
    dragged.current = true;
    if (!released) return;
    if (delta < 0) setSheet(sheet === "compact" ? "normal" : "full");
    else setSheet(sheet === "full" ? "normal" : "compact");
  }
  function cancelDrag(event: PointerEvent<HTMLButtonElement>) {
    if (sheetDrag.current?.pointer === event.pointerId) sheetDrag.current = null;
  }
  const currentTab = tabs.find((item) => item.to === tab);
  const tabTitle = currentTab ? t(currentTab.label, currentTab.ne) : "";
  const context = ride
    ? `${ride.line.route.code} · ${ride.vehicle?.offRoute && selection.reverse === undefined ? t("Direction unknown", "दिशा खुलेको छैन") : name(destination(ride.line, ride.direction))}`
    : tab === "/"
      ? name(stop)
      : from && to
        ? `${name(from)} → ${name(to)}`
        : from
          ? t(`From ${name(from)}`, `${name(from)} बाट`)
          : to
            ? t(`To ${name(to)}`, `${name(to)} सम्म`)
            : tabTitle;

  return (
    <div
      className="rider"
      data-sheet={sheet}
      data-trip={covered && Boolean(journey)}
      data-ride={Boolean(selection.vehicle && selection.alight && tab === "/plan")}
    >
      <header className="rider-header">
        <button
          type="button"
          className="brand"
          aria-label={t("Aayo home", "Aayo गृहपृष्ठ")}
          onClick={() => {
            setFilter(undefined);
            setSheet("normal");
            if (tab === "/" && !line) scrollToTop();
            go("/");
          }}
        >
          <img src={asset("/aayo.svg")} width="36" height="36" alt="" />
          <span>Aayo</span>
        </button>
        <span className="brand-city">
          <MapPin />
          {t("Kathmandu Valley", "काठमाडौं उपत्यका")}
        </span>
        <nav className="navigation" aria-label={t("Main", "मुख्य")}>
          {tabs.map(({ to, label, ne: np, icon: Icon }) => (
            <button
              type="button"
              key={to}
              aria-current={tab === to ? "page" : undefined}
              onClick={() => chooseTab(to)}
            >
              <Icon />
              {t(label, np)}
            </button>
          ))}
        </nav>
        <div className="header-actions">
          <button
            type="button"
            className="feed-status"
            data-warning={feed.unavailable || (!simulation && network.source === "pilot")}
            onClick={() => setInfo(true)}
            title={t("About this service", "सेवा विवरण")}
          >
            <span className="signal-dot" />
            {feed.unavailable
              ? feed.mismatch
                ? t("Updating", "अद्यावधिक")
                : t("Offline", "अफलाइन")
              : simulation
                ? t("Simulation", "सिमुलेसन")
                : network.source === "pilot"
                  ? t("Pilot routes", "नमुना मार्ग")
                  : t("GPS feed", "जीपीएस")}
            <Info />
          </button>
          <button
            type="button"
            className="switch-language"
            onClick={toggle}
            lang={ne ? "en" : "ne"}
            aria-label={ne ? "Switch to English" : "नेपालीमा हेर्नुहोस्"}
          >
            <Languages />
            {t("नेपाली", "English")}
          </button>
          {feed.online && user?.role === "admin" && (
            <Link
              to="/admin"
              className="operator-link"
              aria-label={t("Operator portal", "सञ्चालक पोर्टल")}
              title={t("Operator portal", "सञ्चालक पोर्टल")}
            >
              <LayoutDashboard />
            </Link>
          )}
          {feed.online && !preview && (
            <Link
              to={user ? "/account" : "/login"}
              search={next === "/" ? {} : { next }}
              state={{ fromRider: true }}
              className="profile-link"
              aria-label={
                user
                  ? `${user.username} · ${t("My account", "मेरो खाता")}`
                  : t("Sign in", "साइन इन")
              }
              title={user?.username ?? t("Sign in", "साइन इन")}
            >
              <UserRound />
              <span>{user?.username ?? t("Sign in", "साइन इन")}</span>
            </Link>
          )}
        </div>
      </header>
      <main className="stage">
        <div className="search-frame" data-map-overlay>
          <button
            type="button"
            className="search-trigger"
            aria-labelledby="rider-search-label"
            aria-haspopup="dialog"
            aria-keyshortcuts="/"
            onClick={() => setSearch(searchTarget)}
          >
            <Magnifier />
            <span className="truncate" id="rider-search-label">
              {picking
                ? from
                  ? t(
                      `Search destinations from ${name(from)}`,
                      `${name(from)} बाट गन्तव्य खोज्नुहोस्`,
                    )
                  : t("Search starting stops", "सुरु बिसौनी खोज्नुहोस्")
                : t("Search stops, routes or vehicles", "बिसौनी, मार्ग वा सवारी खोज्नुहोस्")}
            </span>
            <kbd>/</kbd>
          </button>
        </div>
        <button type="button" className="skip-map" onClick={() => panel.current?.focus()}>
          {t("Skip map to travel information", "यात्रा जानकारी हेर्नुहोस्")}
        </button>
        <div className="map-frame" inert={covered} aria-hidden={covered}>
          <TransitMap
            clock={feed.motionClock}
            animate={
              animate && allowMotion && !covered && !info && !search && !coverage && !nearby && !pin
            }
            lines={lines}
            vehicles={visible}
            traffic={ride?.traffic}
            stop={tab === "/" && !line ? stop : undefined}
            line={line}
            reverse={selection.reverse}
            vehicle={vehicle && inMap(vehicle.point) ? vehicle : undefined}
            focusKey={focusKey}
            location={location?.point}
            walks={!line ? walking : undefined}
            journey={journey}
            direct={journey?.legs.length === 1 ? direct : undefined}
            picking={picking}
            origin={line ? undefined : from}
            destination={line ? undefined : to}
            onStop={tapStop}
            onVehicle={selectVehicle}
            onLocate={() => locate(tab === "/plan" && !line ? "from" : "any")}
          />
          <div className="map-count" data-map-overlay>
            {picking ? <MapPin /> : <BusFront />}
            {mapCount()}
            <span />
            <Clock3 />
            {time(feed.now)} NPT
          </div>
        </div>
        <aside
          className="panel"
          aria-label={t("Travel information", "यात्रा जानकारी")}
          onTransitionEnd={(e) => {
            // Leave the rider alone if they have already scrolled or moved focus.
            if (
              e.target === e.currentTarget &&
              e.propertyName === "height" &&
              panel.current?.scrollTop === 0
            )
              panel.current
                .querySelector(".vehicle-card:focus .alight-selection")
                ?.scrollIntoView({ block: "nearest" });
          }}
        >
          <button
            {...handleEvents}
            type="button"
            ref={handle}
            className="sheet-handle"
            aria-label={sheetLabel}
            aria-expanded={sheet === "full"}
            onPointerDown={(e) => {
              if (e.button !== 0) return;
              // Keep the first finger in control and suppress multi-touch clicks.
              if (!e.isPrimary) {
                dragged.current = true;
                return;
              }
              dragged.current = false;
              sheetDrag.current = { pointer: e.pointerId, y: e.clientY };
              e.currentTarget.setPointerCapture(e.pointerId);
            }}
            onPointerMove={dragSheet}
            onPointerUp={dragSheet}
            onPointerCancel={cancelDrag}
            onLostPointerCapture={cancelDrag}
            onClick={() => setSheet(sheet === "full" ? "normal" : "full")}
          >
            <span />
            <small>{sheetLabel}</small>
            {sheet === "full" ? <ChevronDown /> : <ChevronUp />}
          </button>
          <div className="panel-context">
            {line && (
              <button
                type="button"
                onClick={back}
                aria-label={t(`Back to ${tabTitle}`, `${tabTitle} मा फर्कनुहोस्`)}
              >
                <ArrowLeft /> {tabTitle}
              </button>
            )}
            <button type="button" onClick={scrollToTop}>
              <span className="truncate">{context}</span>
              <ArrowUp />
              {t("Top", "माथि")}
            </button>
          </div>
          <div
            className="panel-body"
            ref={panel}
            tabIndex={-1}
            onScroll={({ currentTarget }) => updatePanelDepth(currentTarget)}
            onClickCapture={({ target }) => {
              // WebKit touch activation doesn't focus the selected button.
              if (target instanceof Element)
                target.closest<HTMLElement>("[data-item]")?.focus({ preventScroll: true });
            }}
            onFocusCapture={(e) => {
              // Tab can leave a stop or departure partly below a short sheet.
              if (
                e.currentTarget.contains(e.target) &&
                e.target.matches(
                  "button:focus-visible, a:focus-visible, summary:focus-visible, select:focus-visible",
                )
              )
                e.target.scrollIntoView({ block: "nearest" });
            }}
          >
            <LiveBoard
              panel={panel}
              view={panelKey}
              board={!ride && (tab === "/" || journey) ? feed.board : undefined}
            >
              <PanelLists.Provider value={lists}>
                {ride ? (
                  <LineDetails
                    key={`${ride.line.route.id}:${selection.vehicle ?? ""}:${selection.reverse ?? ""}`}
                    ride={ride}
                    finish={finish}
                    animate={animate}
                    toggleMotion={allowMotion ? () => setAnimate(!animate) : undefined}
                    feed={feed}
                    favorites={favorites}
                    selection={selection}
                    alternatives={alternatives}
                    onVehicle={selectVehicle}
                    trackCurrent={showVehicle}
                    onStop={(s) => chooseStop(s)}
                    onContinue={
                      tab === "/plan" && from && to && from !== to ? continueFrom : undefined
                    }
                    showLine={(reverse, keepRide) =>
                      go(tab, {
                        ...selection,
                        vehicle: undefined,
                        boarding: keepRide && tab === "/plan" ? selection.boarding : undefined,
                        alight: keepRide && tab === "/plan" ? selection.alight : undefined,
                        at: undefined,
                        reverse,
                      })
                    }
                    back={back}
                  />
                ) : tab === "/" ? (
                  <StopBoard
                    stop={stop}
                    sourceLine={sourceLine}
                    feed={feed}
                    filter={filter}
                    setFilter={setFilter}
                    favorites={favorites}
                    open={(a) => showVehicle(a.vehicle, a)}
                    watch={showVehicle}
                    openRoute={(id, direction) => {
                      setSheet("normal");
                      go("/", { stop: selection.stop, line: id, reverse: direction === -1 });
                    }}
                    locate={() => locate()}
                    nearby={() => setNearby("any")}
                    distance={location ? metres(location.point, stop.point) : undefined}
                    plan={() => {
                      setWalks({ from: nearbyOrigin?.stop === stop ? nearbyOrigin : undefined });
                      setSheet("full");
                      go("/plan", { from: stop.id });
                    }}
                  />
                ) : tab === "/routes" ? (
                  <RoutesPanel
                    lines={lines}
                    feed={feed}
                    filter={filter}
                    setFilter={setFilter}
                    onCoverage={() => setCoverage({ target: "any", filter })}
                    onRoute={openRoute}
                  />
                ) : tab === "/saved" ? (
                  <SavedPanel
                    favorites={favorites}
                    onStop={chooseStop}
                    onRoute={openRoute}
                    search={() => setSearch("any")}
                  />
                ) : (
                  <Planner
                    key={network.version}
                    from={from}
                    to={to}
                    feed={feed}
                    choose={setSearch}
                    start={start}
                    finish={finish}
                    pin={setPin}
                    locate={() => locate("from")}
                    pick={(s, direct) => chooseStop(s, from ? "to" : "from", direct)}
                    pickMap={covered ? () => setSheet("compact") : undefined}
                    options={options}
                    direct={direct}
                    toChange={toChange}
                    active={active}
                    update={(a, b, option) => {
                      if (!a && !b) setWalks({});
                      else if (a === to && b === from && option === undefined)
                        setWalks({
                          from: finish?.path ? finish : walks.to,
                          to: start?.path ? start : walks.from,
                        });
                      const direct =
                        option === undefined
                          ? selection.direct && !!a && !!b
                          : options[option]?.legs.length === 1;
                      go("/plan", {
                        from: a?.id,
                        to: b?.id,
                        ...(direct ? { direct: true } : { option }),
                      });
                    }}
                    onRide={(entry) => showVehicle(entry.vehicle, entry, to)}
                    onLeg={openLeg}
                    onContinue={continueFrom}
                  />
                )}
              </PanelLists.Provider>
            </LiveBoard>
          </div>
        </aside>
      </main>
      {(notice || locating || showOutage || saveError) && (
        <div className="service-notice" role="status">
          {showOutage ? <WifiOff /> : <Compass />}
          <span>
            {saveError ||
              notice ||
              (locating ? (
                t("Getting your location…", "स्थान खोज्दै…")
              ) : feed.mismatch || feed.vehicles.length ? (
                outage
              ) : (
                <>
                  <span className="outage-long">{outage}</span>
                  <span className="outage-short">{t("No updates.", "विवरण आएन।")}</span>
                </>
              ))}
            {showOutage && <span className="outage-detail"> {outageDetail}</span>}
          </span>
          {problem && !saveError && (
            <button
              type="button"
              aria-haspopup="dialog"
              onClick={() => {
                if (problem.reason === "outside")
                  setCoverage({ target: problem.target, filter: "all" });
                else {
                  geo.dismiss();
                  setSearch(problem.target);
                }
              }}
            >
              {problem.reason === "outside"
                ? t("Route coverage", "मार्गको पहुँच")
                : t("Choose a stop", "बिसौनी छान्नुहोस्")}
            </button>
          )}
          {showOutage && feed.online && (
            <button type="button" onClick={() => feed.retry()}>
              {t("Retry", "पुनः")}
            </button>
          )}
          {(saveError || showOutage || problem) && (
            <button
              type="button"
              onClick={
                saveError ? dismissError : showOutage ? () => setDismissed(true) : geo.dismiss
              }
              aria-label={t("Dismiss", "बन्द")}
            >
              <X />
            </button>
          )}
        </div>
      )}
      {search && (
        <Search
          target={search}
          otherStop={search === "from" ? to : search === "to" ? from : undefined}
          vehicles={feed.vehicles}
          loading={feed.loading}
          now={feed.now}
          onClose={() => setSearch(null)}
          onStop={(s) => selectResult(s, search)}
          origin={searchOrigin}
          onDirections={(s) => selectResult(s, "directions")}
          onLine={(l) => {
            setSearch(null);
            setSheet("normal");
            go("/routes", { line: l.route.id });
          }}
          onVehicle={selectVehicle}
          onLocate={() => locate(search)}
          onPin={
            search === "any"
              ? undefined
              : () => {
                  setPin(search);
                  setSearch(null);
                }
          }
          onCoverage={() => setCoverage({ target: search, filter: "all" })}
        />
      )}
      {pin && (
        <PinPicker
          end={pin === "to"}
          initial={
            walks[pin]?.point ??
            (pin === "from" ? from : to)?.point ??
            location?.point ??
            from?.point ??
            to?.point ??
            stop.point
          }
          close={() => setPin(undefined)}
          pick={(value) => {
            chooseStop(value.stop, pin, false, value);
            setPin(undefined);
          }}
        />
      )}
      {info && (
        <ServiceInfo
          feed={feed}
          outage={`${outage} ${outageDetail}`}
          animate={animate}
          allowMotion={allowMotion}
          setAnimate={setAnimate}
          close={() => setInfo(false)}
          coverage={() => setCoverage({ target: searchTarget, filter: "all" })}
          retry={() => {
            setDismissed(false);
            setInfo(false);
            void feed.retry();
          }}
        />
      )}
      {location && nearby && (
        <Nearby
          feed={live}
          location={location}
          otherStop={nearby === "from" ? to : undefined}
          close={() => setNearby(undefined)}
          pick={(s) => {
            setNearby(undefined);
            chooseStop(s, nearby, false, walk(location.point, s));
          }}
        />
      )}
      {coverage && (
        <Coverage
          key={`${network.version}:${coverage.filter}`}
          filter={network.routes.some((r) => r.mode === coverage.filter) ? coverage.filter : "all"}
          otherStop={coverage.target === "from" ? to : coverage.target === "to" ? from : undefined}
          close={() => setCoverage(undefined)}
          pick={(s) => {
            setCoverage(undefined);
            setInfo(false);
            geo.dismiss();
            chooseStop(s, coverage.target);
            setFilter(coverage.filter);
          }}
        />
      )}
    </div>
  );
}
