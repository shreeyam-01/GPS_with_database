import { type Direction, directRoutes, type Journey, type Line, plan } from "@aayo/transit";
import { useMemo } from "react";
import { trafficSections } from "../traffic";
import { approaches, lineRides } from "./approaches";
import type { Selection } from "./navigation";
import { type Feed, useDepartureTimer, useNetwork } from "./network";
import { laterRide } from "./scheduled";
import type { Tab } from "./tabs";
import { accessibleBoard, accessMs, type Walk } from "./walk";

/** A return trip can run in the opposite direction to the tracked vehicle.
 * During a detour preserve the chosen terminal and suppress traffic estimates. */
function useSelectedRide(line: Line | undefined, selection: Selection, feed: Feed) {
  const vehicle =
    line && selection.vehicle
      ? feed.vehicles.find((v) => v.id === selection.vehicle && v.routeId === line.route.id)
      : undefined;
  const matched = vehicle?.offRoute ? undefined : vehicle;
  const scheduled = laterRide(selection, matched, feed.board, feed.now);
  const direction: Direction =
    scheduled?.direction ?? matched?.direction ?? (selection.reverse ? -1 : 1);
  const traffic = useMemo(
    () =>
      line && !feed.unavailable && !vehicle?.offRoute
        ? trafficSections(line, direction, feed.fresh)
        : [],
    [line, direction, feed.unavailable, feed.fresh, vehicle?.offRoute],
  );
  return line && { line, vehicle, matched, scheduled, direction, traffic };
}

export type SelectedRide = NonNullable<ReturnType<typeof useSelectedRide>>;

/** The planner, map and vehicle card must use the same boarding cutoff and
 * the same itinerary, including when a saved option disappears on refresh. */
export function useTrip(tab: Tab, selection: Selection, live: Feed, start?: Walk) {
  const { index } = useNetwork();
  const line = index.lines.get(selection.line ?? "");
  const from = index.stops.get(selection.from ?? "");
  const to = index.stops.get(selection.to ?? "");
  const { now } = live;
  const board = useMemo(
    () => (start ? accessibleBoard(live.board, start, now) : live.board),
    [start, live.board, now],
  );
  const first = start && board.get(start.stop.id)?.[0];
  useDepartureTimer(live, start && first ? first.at - accessMs(start) : undefined);
  const feed = start ? { ...live, board } : live;
  const ride = useSelectedRide(line, selection, feed);

  const { options, direct } = useMemo(() => {
    if (tab !== "/plan" || line || !from || !to) return { options: [], direct: [] };
    const options = plan(index, board, from.id, to.id, now);
    const direct = directRoutes(index, board, from.id, to.id);
    // A timed transfer can be the only live result. Still offer direct routes
    // without calling a frequency or an inbound GPS fix a departure.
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
  }, [tab, line, from, to, index, board, now]);

  const preferred = selection.direct
    ? options.findIndex((trip) => trip.legs.length === 1)
    : (selection.option ?? 0);
  const active = options[preferred] ? preferred : 0;
  const journey = options[active];
  const rideSelection =
    journey && active !== preferred
      ? { ...selection, option: undefined, direct: undefined }
      : selection;
  const { approaching, toChange } = useMemo(() => {
    if (!journey) return {};
    const first = journey.legs[0];
    const toChange =
      journey.arrival === null && journey.legs.length > 1
        ? directRoutes(index, board, first.from.id, first.to.id)
        : undefined;
    return { approaching: approaches(journey, toChange ?? direct, board), toChange };
  }, [index, journey, direct, board]);
  const alternatives = useMemo(
    () => (tab === "/plan" && line ? lineRides(index, board, now, line, selection) : undefined),
    [tab, line, index, board, now, selection],
  );
  return {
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
  };
}
