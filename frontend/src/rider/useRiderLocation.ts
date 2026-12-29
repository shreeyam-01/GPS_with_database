import type { Point, Stop } from "@aayo/transit";
import { useLayoutEffect, useRef, useState } from "react";
import { useNetwork } from "./network";
import type { SearchFor } from "./Search";
import { LOW_ACCURACY_METRES, nearbyStops, type RiderLocation, type Walk, walk } from "./walk";

type Problem = { target: SearchFor; reason: "outside" | "unavailable" | "failed" };

/** A slow browser permission prompt must never replace a later manual choice.
 * Only an explicit lookup changes the last position kept in this tab. */
export function useRiderLocation(
  panelKey: string,
  modalOpen: boolean,
  destination: Stop | undefined,
  choose: (stop: Stop, target: SearchFor, access: Walk) => void,
) {
  const { network } = useNetwork();
  const [location, setLocation] = useState<RiderLocation>();
  const [problem, setProblem] = useState<Problem>();
  const [locating, setLocating] = useState(false);
  const [nearby, setNearby] = useState<SearchFor>();
  const request = useRef<symbol | null>(null);
  const previous = useRef(panelKey);
  useLayoutEffect(() => {
    if (previous.current !== panelKey) {
      previous.current = panelKey;
      setLocating(false);
      setProblem(undefined);
      setNearby(undefined);
    }
    return () => {
      request.current = null;
    };
  }, [panelKey]);
  useLayoutEffect(() => {
    if (modalOpen) {
      request.current = null;
      setLocating(false);
    }
  }, [modalOpen]);

  function locate(target: SearchFor) {
    if (locating) return;
    setLocation(undefined);
    setProblem(undefined);
    if (!navigator.geolocation) {
      setProblem({ target, reason: "unavailable" });
      return;
    }
    const id = Symbol();
    request.current = id;
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        if (request.current !== id) return;
        setLocating(false);
        const point: Point = [coords.longitude, coords.latitude];
        const [nearest] = nearbyStops(network.stops, point);
        if (!nearest) {
          setProblem({ target, reason: "outside" });
          return;
        }
        setLocation({ point, accuracy: coords.accuracy });
        // The nearest stop can be across a river or on the wrong corridor.
        if (
          nearest.distance > 500 ||
          coords.accuracy > LOW_ACCURACY_METRES ||
          (target === "from" && destination)
        )
          setNearby(target);
        else choose(nearest.stop, target, walk(point, nearest.stop));
      },
      () => {
        if (request.current !== id) return;
        setLocating(false);
        setProblem({ target, reason: "failed" });
      },
      { timeout: 9000, maximumAge: 0 },
    );
  }
  return {
    location,
    locating,
    locate,
    nearby,
    setNearby,
    problem,
    dismiss: () => setProblem(undefined),
  };
}
