import {
  type Arrival,
  directRoutes,
  type Journey,
  type Leg,
  MAX_SAVED,
  metres,
  type Point,
  plan,
  type Stop,
  type TrackedVehicle,
} from "@aayo/transit";
import { Link } from "@tanstack/react-router";
import {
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
import { asset, pageLink, preview } from "../site";
import { useAccount } from "./account";
import { approaches, lineRides } from "./approaches";
import { Coverage } from "./Coverage";
import { Empty, type Filter, ModeFilter, RouteRow, StopRow, useSaved } from "./common";
import { SavedJourneys } from "./Journeys";
import { LineDetails } from "./LineDetails";
import { useLanguage } from "./language";
import { Nearby, nearbyStops, type RiderLocation } from "./Nearby";
import { riderLink, useNavigation } from "./navigation";
import { useDepartureTimer, useFeed, useNetwork } from "./network";
import { PinPicker } from "./PinPicker";
import { Planner } from "./Planner";
import { Modal, Search, type SearchFor } from "./Search";
import { StopBoard } from "./StopBoard";
import type { Tab } from "./tabs";
import { accessibleBoard, accessMs, type Walk, walk } from "./walk";
import "./rider.css";

const tabs = [
  { to: "/", label: "Map", ne: "नक्सा", icon: MapIcon },
  { to: "/routes", label: "Routes", ne: "मार्ग", icon: BusFront },
  { to: "/plan", label: "Plan trip", ne: "योजना", icon: Route },
  { to: "/saved", label: "Saved", ne: "सुरक्षित", icon: Bookmark },
] as const;

type Sheet = "compact" | "normal" | "full";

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
  const { network, index } = useNetwork();
  const live = useFeed(index);
  const { tab, selection, go } = useNavigation();
  const [pin, setPin] = useState<"from" | "to">();
  const [nearbyOrigin, setNearbyOrigin] = useState<Walk>();
  const [walks, setWalks] = useState<{ from?: Walk; to?: Walk }>({});
  const start = tab === "/plan" && walks.from?.stop.id === selection.from ? walks.from : undefined;
  const finish = tab === "/plan" && walks.to?.stop.id === selection.to ? walks.to : undefined;
  const board = useMemo(
    () => (start ? accessibleBoard(live.board, start, live.now) : live.board),
    [start, live.board, live.now],
  );
  const feed = start ? { ...live, board } : live;
  const first = start && board.get(start.stop.id)?.[0];
  useDepartureTimer(live, start && first ? first.at - accessMs(start) : undefined);
  const walking = useMemo(() => [start, finish].filter((w): w is Walk => !!w), [start, finish]);
  useEffect(() => {
    if (tab !== "/plan") setWalks({});
  }, [tab]);
  const next = riderLink(tab, selection);
  const { t, ne, toggle, time, name } = useLanguage();
  const favorites = useSaved();
  const { session, preferences, guestSaved, update, saveError, dismissError } = useAccount();
  const [typeOverride, setFilter] = useState<Filter>();
  const preferred = typeOverride ?? preferences.mode;
  const filter = network.routes.some((route) => route.mode === preferred) ? preferred : "all";
  const { user } = session ?? {};
  const [search, setSearch] = useState<SearchFor | null>(null);
  const [info, setInfo] = useState(false);
  const [coverage, setCoverage] = useState<{ target: SearchFor; filter: Filter }>();
  const [outside, setOutside] = useState<SearchFor>();
  const [nearby, setNearby] = useState<SearchFor>();
  const [animate, setAnimate] = useState(true);
  const allowMotion = useSyncExternalStore(
    subscribeMotion,
    () => motion.matches && !document.hidden,
  );
  const [sheet, setSheet] = useState<Sheet>("normal");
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
  const [location, setLocation] = useState<RiderLocation>();
  const [warning, setNotice] = useState("");
  const notice = outside ? t("No stop within 5 km.", "५ किमिभित्र बिसौनी छैन।") : warning;
  const [locating, setLocating] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const showOutage = feed.unavailable && !dismissed && !saveError && !notice && !locating;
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
  const panel = useRef<HTMLDivElement>(null);
  const sheetDrag = useRef<{ pointer: number; y: number } | null>(null);
  const { moved: dragged, ...handleEvents } = usePreventClickAfterDrag();
  const line = index.lines.get(selection.line ?? "");
  const vehicle = feed.vehicles.find(
    (v) => v.id === selection.vehicle && v.routeId === line?.route.id,
  );
  const stop =
    index.stops.get(selection.stop ?? "") ??
    index.stops.get(preferences.homeStop ?? "") ??
    index.stops.get("ratna-park") ??
    network.stops[0];
  const from = index.stops.get(selection.from ?? "");
  const to = index.stops.get(selection.to ?? "");
  const picking = tab === "/plan" && !line && (!from || !to);
  const searchTarget = picking ? (from ? "to" : "from") : "any";
  const { options, direct } = useMemo(() => {
    if (tab !== "/plan" || line || !from || !to) return { options: [], direct: [] };
    const options = plan(index, feed.board, from.id, to.id, feed.now);
    const direct = directRoutes(index, feed.board, from.id, to.id);
    // A timed transfer can be the only result from the live search. Keep the
    // direct catalogue available on its own tab while waiting for GPS.
    if (direct.length && !options.some((trip) => trip.legs.length === 1)) {
      const { line, direction, stops, rideSeconds } = direct[0];
      const untimed: Journey = {
        legs: [{ line, from, to, direction, stops, rideSeconds, departure: null, vehicleId: null }],
        fare: line.route.fare,
        rideSeconds,
        arrival: null,
      };
      options.push(untimed);
    }
    return { options, direct };
  }, [tab, line, from, to, index, feed.board, feed.now]);
  const preferredOption = selection.direct
    ? options.findIndex((trip) => trip.legs.length === 1)
    : (selection.option ?? 0);
  const active = options[preferredOption] ? preferredOption : 0;
  const journey = line ? undefined : options[active];
  // The option in a saved link can disappear between updates. Carry the
  // choice actually shown on screen when the rider opens a leg or marker.
  const rideSelection =
    journey && active !== preferredOption
      ? { ...selection, option: undefined, direct: undefined }
      : selection;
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
  const counts = new Map<string, number>();
  for (const v of feed.fresh) counts.set(v.routeId, (counts.get(v.routeId) ?? 0) + 1);
  const { approaching, toChange } = useMemo(() => {
    if (!journey) return {};
    // Without a complete forecast, the map and the first ride list can still
    // offer every service from the rider's stop to the same interchange.
    const first = journey.legs[0];
    const toChange =
      journey.arrival === null && journey.legs.length > 1
        ? directRoutes(index, feed.board, first.from.id, first.to.id)
        : undefined;
    return { approaching: approaches(journey, toChange ?? direct, feed.board), toChange };
  }, [index, journey, direct, feed.board]);
  // Keep all the line's markers inspectable, but only offer boarding on
  // current runs that still serve the selected part of the trip.
  const alternatives = useMemo(
    () =>
      tab === "/plan" && line ? lineRides(index, feed.board, feed.now, line, selection) : undefined,
    [tab, line, index, feed.board, feed.now, selection],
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
  const savedStops = network.stops.filter((s) => favorites.saved.has(`stop:${s.id}`));
  const savedLines = lines.filter((l) => favorites.saved.has(`line:${l.route.id}`));
  const importable =
    user && tab === "/saved"
      ? guestSaved.filter(
          (key) =>
            !favorites.saved.has(key) &&
            ((key.startsWith("stop:") && index.stops.has(key.slice(5))) ||
              (key.startsWith("line:") && index.lines.has(key.slice(5)))),
        )
      : [];
  const available = Math.max(0, MAX_SAVED - favorites.saved.size);
  const toImport = importable.slice(0, available);
  const focusKey = [
    network.version,
    tab,
    stop.id,
    line?.route.id,
    selection.vehicle,
    selection.from,
    selection.to,
    selection.option,
    selection.direct,
  ].join(":");
  const [reopened, setReopened] = useState(0);
  const panelKey = `${focusKey}:${reopened}`;
  const previousKey = useRef(panelKey);
  const locationRequest = useRef(0);
  useLayoutEffect(() => {
    if (previousKey.current !== panelKey) {
      previousKey.current = panelKey;
      locationRequest.current++;
      setLocating(false);
      setNotice("");
      setOutside(undefined);
      setNearby(undefined);
      const body = panel.current;
      body?.scrollTo(0, 0);
      const card = body?.querySelector<HTMLElement>(".vehicle-card");
      card?.focus({ preventScroll: true });
      // Wait for a resizing sheet to reach its final height. Scrolling
      // against the previous height can push the route sign out of view.
      if (card && !body?.parentElement?.getAnimations().length)
        card.querySelector(".alight-selection")?.scrollIntoView({ block: "nearest" });
    }
  }, [panelKey]);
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
  }, [search, info, coverage, searchTarget]);
  useEffect(() => {
    if (!warning) return;
    const timer = window.setTimeout(() => setNotice(""), 6000);
    return () => window.clearTimeout(timer);
  }, [warning]);
  // A slow permission prompt must not replace a new selection or opener.
  useEffect(() => {
    if (search || info || coverage || pin) {
      locationRequest.current++;
      setLocating(false);
    }
  }, [search, info, coverage, pin]);
  useEffect(
    () => () => {
      locationRequest.current++;
    },
    [],
  );
  function chooseTab(to: Tab) {
    setSheet(to === "/" ? "normal" : "full");
    setFilter(undefined);
    go(to, to === "/" ? { stop: stop.id } : {});
  }
  function chooseStop(s: Stop, target: SearchFor = "any", preferDirect = false, access?: Walk) {
    setSearch(null);
    setFilter(undefined);
    if (target === "any") {
      setNearbyOrigin(access);
      setSheet("normal");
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
  function selectResult(s: Stop, target: SearchFor) {
    if (user && preferences.recent[0] !== s.id) {
      const recent = [s.id, ...preferences.recent.filter((id) => id !== s.id)].slice(0, 8);
      void update({ recent }).catch(() => {});
    }
    chooseStop(s, target);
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
    setOutside(undefined);
    if (locating) return;
    setLocation(undefined);
    setNearbyOrigin(undefined);
    if (!navigator.geolocation) {
      setNotice(t("Location requires a secure browser connection.", "सुरक्षित ब्राउजर जडान आवश्यक छ।"));
      return;
    }
    setNotice("");
    const request = ++locationRequest.current;
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        if (request !== locationRequest.current) return;
        setLocating(false);
        const point: Point = [coords.longitude, coords.latitude];
        const [nearest] = nearbyStops(network.stops, point);
        if (!nearest) {
          setOutside(target);
          return;
        }
        setLocation({ point, accuracy: coords.accuracy });
        // A geographically close stop may be across a river or on a
        // different corridor. Let the rider compare access and service.
        if (nearest.distance > 500 || coords.accuracy > 250 || (target === "from" && to)) {
          setNearby(target);
        } else chooseStop(nearest.stop, target, false, walk(point, nearest.stop));
      },
      () => {
        if (request !== locationRequest.current) return;
        setLocating(false);
        setNotice(
          t(
            "Couldn’t get your location. Search by stop name or check browser permissions.",
            "स्थान पाउन सकिएन। नामबाट खोज्नुहोस् वा अनुमति जाँच्नुहोस्।",
          ),
        );
      },
      { timeout: 9000, maximumAge: 0 },
    );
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
            data-warning={feed.unavailable || (!network.demo && network.source === "pilot")}
            onClick={() => setInfo(true)}
            title={t("About this service", "सेवा विवरण")}
          >
            <span className="signal-dot" />
            {feed.unavailable
              ? feed.mismatch
                ? t("Updating", "अद्यावधिक")
                : t("Offline", "अफलाइन")
              : network.demo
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
          {user?.role === "admin" && (
            <Link
              to="/admin"
              className="operator-link"
              aria-label={t("Operator portal", "सञ्चालक पोर्टल")}
              title={t("Operator portal", "सञ्चालक पोर्टल")}
            >
              <LayoutDashboard />
            </Link>
          )}
          {!preview && (
            <Link
              to={user ? "/account" : "/login"}
              search={next === "/" ? {} : { next }}
              className="profile-link"
              aria-label={
                user ? `${user.username} · ${t("My account", "मेरो खाता")}` : t("Sign in", "साइन इन")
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
          <button type="button" className="search-trigger" onClick={() => setSearch(searchTarget)}>
            <Magnifier />
            <span className="truncate">
              {picking
                ? from
                  ? t(`Search destinations from ${name(from)}`, `${name(from)} बाट गन्तव्य खोज्नुहोस्`)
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
            animate={animate && allowMotion && !covered && !info && !search && !coverage && !nearby}
            lines={lines}
            vehicles={visible}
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
          <div
            className="panel-body"
            ref={panel}
            tabIndex={-1}
            onFocusCapture={(e) => {
              // Tab can leave a stop or departure partly below a short sheet.
              if (
                e.currentTarget.contains(e.target) &&
                e.target.matches("button:focus-visible, a:focus-visible")
              )
                e.target.scrollIntoView({ block: "nearest" });
            }}
          >
            {line ? (
              <LineDetails
                key={`${line.route.id}:${selection.vehicle ?? ""}`}
                line={line}
                animate={animate}
                toggleMotion={allowMotion ? () => setAnimate(!animate) : undefined}
                feed={feed}
                favorites={favorites}
                selection={selection}
                alternatives={alternatives}
                vehicle={vehicle}
                missing={Boolean(selection.vehicle && !vehicle)}
                onVehicle={selectVehicle}
                trackCurrent={showVehicle}
                onStop={(s) => chooseStop(s)}
                onContinue={tab === "/plan" && from && to && from !== to ? continueFrom : undefined}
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
                back={() => {
                  go(tab, {
                    ...selection,
                    line: undefined,
                    vehicle: undefined,
                    boarding: undefined,
                    alight: undefined,
                    at: undefined,
                    reverse: undefined,
                  });
                  setSheet(tab === "/" ? "normal" : "full");
                }}
              />
            ) : tab === "/" ? (
              <StopBoard
                stop={stop}
                feed={feed}
                filter={filter}
                setFilter={setFilter}
                favorites={favorites}
                open={(a) => showVehicle(a.vehicle, a)}
                watch={showVehicle}
                openRoute={(id, direction) => {
                  setSheet("normal");
                  go("/", { stop: stop.id, line: id, reverse: direction === -1 });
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
              <>
                <div className="page-title">
                  <h1>{t("Routes", "मार्गहरू")}</h1>
                  <span className="mr-auto">{lines.length}</span>
                  <button
                    type="button"
                    className="quiet"
                    aria-haspopup="dialog"
                    onClick={() => setCoverage({ target: "any", filter })}
                  >
                    <Compass /> {t("Coverage", "पहुँच")}
                  </button>
                </div>
                <ModeFilter value={filter} onChange={setFilter} />
                <div className="guide-links">
                  <a href={pageLink("/fares")}>{t("Fares & discounts", "भाडा र छुट")}</a>
                  <a href={pageLink("/contribute")}>
                    {t("Add or correct a route", "मार्ग थप्नुहोस् वा सच्याउनुहोस्")}
                  </a>
                </div>
                {lines.map((l) => (
                  <RouteRow
                    key={l.route.id}
                    line={l}
                    count={feed.loading ? undefined : (counts.get(l.route.id) ?? 0)}
                    onSelect={() => {
                      go(tab, { line: l.route.id });
                      setSheet("normal");
                    }}
                  />
                ))}
              </>
            ) : tab === "/saved" ? (
              <>
                <div className="page-title">
                  <h1>{t("Saved", "सुरक्षित")}</h1>
                  <a className="quiet" href={pageLink("/offline")}>
                    {t("Offline map", "अफलाइन नक्सा")}
                  </a>
                </div>
                {session && !user && (
                  <div className="sync-note">
                    {t("Bookmarks stay on this device.", "सुरक्षित जानकारी यही उपकरणमा रहन्छ।")}{" "}
                    {!preview && (
                      <Link to="/login" search={{ next: "/saved" }}>
                        {t("Sign in to sync", "साइन इन गर्नुहोस्")}
                      </Link>
                    )}
                  </div>
                )}
                {importable.length > 0 && (
                  <div className="sync-note">
                    {t(
                      importable.length === 1
                        ? "1 guest bookmark on this device."
                        : `${importable.length} guest bookmarks on this device.`,
                      `यस उपकरणमा ${importable.length} सुरक्षित छन्।`,
                    )}{" "}
                    {available === 0 ? (
                      t("Remove a bookmark to make room.", "थप्न पहिले एउटा हटाउनुहोस्।")
                    ) : (
                      <button
                        type="button"
                        onClick={() =>
                          void update({ saved: [...favorites.saved, ...toImport] }).catch(() => {})
                        }
                      >
                        {toImport.length === importable.length
                          ? t("Copy to my account", "मेरो खातामा राख्नुहोस्")
                          : t(
                              `Copy first ${available} to my account`,
                              `पहिलो ${available} मेरो खातामा राख्नुहोस्`,
                            )}
                      </button>
                    )}
                  </div>
                )}
                <SavedJourneys />
                {savedStops.length + savedLines.length === 0 && (
                  <Empty icon={Bookmark} title={t("Save your usual stops", "मनपर्ने बिसौनी राख्नुहोस्")}>
                    {t(
                      "Tap the bookmark on a stop or route to keep it here.",
                      "बिसौनी वा मार्गमा रहेको चिन्ह थिच्नुहोस्।",
                    )}
                  </Empty>
                )}
                {savedStops.length > 0 && (
                  <h2 className="section-label">{t("Stops", "बिसौनीहरू")}</h2>
                )}
                {savedStops.map((s) => (
                  <StopRow key={s.id} stop={s} onSelect={() => chooseStop(s)} />
                ))}
                {savedLines.length > 0 && (
                  <h2 className="section-label">{t("Routes", "मार्गहरू")}</h2>
                )}
                {savedLines.map((l) => (
                  <RouteRow
                    key={l.route.id}
                    line={l}
                    onSelect={() => {
                      go(tab, { line: l.route.id });
                      setSheet("normal");
                    }}
                  />
                ))}
              </>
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
                    setWalks({ from: finish, to: start });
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
          {notice && outside && !saveError && (
            <button
              type="button"
              aria-haspopup="dialog"
              onClick={() => setCoverage({ target: outside, filter: "all" })}
            >
              {t("Route coverage", "मार्गको पहुँच")}
            </button>
          )}
          {showOutage && (
            <button type="button" onClick={() => feed.retry()}>
              {t("Retry", "पुनः")}
            </button>
          )}
          {(saveError || showOutage || (notice && outside)) && (
            <button
              type="button"
              onClick={
                saveError
                  ? dismissError
                  : showOutage
                    ? () => setDismissed(true)
                    : () => setOutside(undefined)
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
        <Modal label={t("Service information", "सेवा विवरण")} close={() => setInfo(false)}>
          <div className="modal-head">
            <Info />
            <h2 className="flex-1 font-semibold">{t("Service information", "सेवा विवरण")}</h2>
            <button
              type="button"
              className="icon-button"
              aria-label={t("Close", "बन्द")}
              onClick={() => setInfo(false)}
            >
              <X />
            </button>
          </div>
          <div className="info-body modal-scroll">
            <div className="guide-links">
              <a href={pageLink(ne ? "/ne" : "/about")}>{t("About Aayo", "आयोबारे")}</a>
              <a href={pageLink("/fares")}>{t("Fares & discounts", "भाडा र छुट")}</a>
              <a href={pageLink("/offline")}>{t("Offline map", "अफलाइन नक्सा")}</a>
              <a href={pageLink("/contribute")}>
                {t("Report a route or stop", "मार्ग वा बिसौनीबारे जानकारी दिनुहोस्")}
              </a>
            </div>
            {feed.unavailable && (
              <>
                <p>
                  {outage} {outageDetail}
                </p>
                <button
                  type="button"
                  className="quiet"
                  onClick={() => {
                    setDismissed(false);
                    setInfo(false);
                    void feed.retry();
                  }}
                >
                  <WifiOff /> {t("Retry vehicle updates", "सवारीको विवरण फेरि खोज्नुहोस्")}
                </button>
              </>
            )}
            <h2>
              {network.demo ? t("Simulated service", "सिमुलेसन सेवा") : t("GPS service", "जीपीएस सेवा")}
            </h2>
            {network.demo && (
              <p>
                {t(
                  "The demo uses simulated vehicles on Kathmandu Valley roads. No transit operator is providing this feed.",
                  "यो डेमोमा काठमाडौं उपत्यकाका सवारीको सिमुलेसन छ।",
                )}
              </p>
            )}
            <p>
              {network.source === "pilot"
                ? t(
                    "Routes, stops and fares are illustrative. Confirm service with the operator before travelling.",
                    "मार्ग, बिसौनी र भाडा उदाहरण हुन्। यात्रा अघि सञ्चालकसँग समय पक्का गर्नुहोस्।",
                  )
                : t(
                    "The operator supplied the routes, stops and fares. Check boarding points with your operator.",
                    "मार्ग, बिसौनी र भाडा सञ्चालकले उपलब्ध गराएका हुन्। चढ्ने ठाउँ पक्का गर्नुहोस्।",
                  )}
            </p>
            <button
              type="button"
              className="quiet"
              aria-haspopup="dialog"
              onClick={() => setCoverage({ target: searchTarget, filter: "all" })}
            >
              <Compass /> {t("Route coverage", "मार्गको पहुँच")}
            </button>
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
                "We check for positions every five seconds. After 45 seconds without a report, predictions stop. Zoom in to select more stops and vehicles.",
                "हरेक पाँच सेकेन्डमा स्थान अद्यावधिक गरिन्छ। ४५ सेकेन्डसम्म विवरण नआए समय देखाइँदैन। थप बिसौनी र सवारी छान्न नक्सा ठूलो बनाउनुहोस्।",
              )}
            </p>
            <p>
              {network.demo && feed.fresh.some((v) => v.simulated && !v.unscheduled)
                ? t(
                    "Moving simulator markers follow the route between reports for up to 15 seconds. The age shown is the last report.",
                    "सिमुलेसनका सवारी पछिल्लो विवरणपछि १५ सेकेन्डसम्म मार्गमा अघि बढ्छन्। समयले पछिल्लो विवरणको उमेर देखाउँछ।",
                  )
                : t(
                    "GPS markers move between reported positions. The age shown is the last report.",
                    "जीपीएस चिन्ह प्राप्त स्थानहरूबीच सर्छन्। समयले पछिल्लो विवरणको उमेर देखाउँछ।",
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
                "Your coordinates stay on this device when you use Nearest stop. Aayo loads streets for the area in view.",
                "नजिकको बिसौनी खोज्दा तपाईंको स्थान यही उपकरणमा रहन्छ। आयोले नक्सामा देखिएको क्षेत्रका सडकहरू लोड गर्छ।",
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
              {network.source === "pilot" && (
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
            setNotice("");
            setOutside(undefined);
            chooseStop(s, coverage.target);
            setFilter(coverage.filter);
          }}
        />
      )}
    </div>
  );
}
