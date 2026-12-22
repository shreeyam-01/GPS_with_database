import { useCanGoBack, useLocation, useRouter } from "@tanstack/react-router";

declare module "@tanstack/react-router" {
  interface HistoryState {
    vehicleCard?: { id: string; routeId: string; box: string };
  }
}

/** The itinerary lives in the previous entry. A copied link or scanned sign
 * has no vehicle card to return to, even if the tab has browsing history. */
export function useVehicleCard(vehicle: string, box: string) {
  const router = useRouter();
  const canGoBack = useCanGoBack();
  const card = useLocation({ select: (location) => location.state.vehicleCard });
  if (!vehicle || !box || card?.id !== vehicle || card.box !== box) return;
  if (typeof card.routeId !== "string" || !card.routeId) return;
  return {
    routeId: card.routeId,
    back: canGoBack && window.history.length > 1 ? () => router.history.back() : undefined,
  };
}

export function focusHeading(element: HTMLHeadingElement | null) {
  element?.focus({ preventScroll: true });
}

export function suggestionLink(vehicle: string, box: string, poster = false) {
  return `/suggest?${new URLSearchParams({ vehicle, box, ...(poster ? { poster: "1" } : {}) })}`;
}

export function suggestionSearch({ vehicle, box, poster }: Record<string, unknown>) {
  return {
    vehicle:
      typeof vehicle === "string" && /^[a-zA-Z0-9][a-zA-Z0-9_-]{1,31}$/.test(vehicle)
        ? vehicle
        : "",
    box: typeof box === "string" && /^[a-f0-9-]{36}$/.test(box) ? box : "",
    // Validation also runs on the router's normalized search parameters.
    poster: poster === "1" ? "1" : undefined,
  };
}

export function remoteSite(demo: boolean) {
  return (
    !demo &&
    location.protocol === "https:" &&
    !/^(?:.*\.)?localhost\.?$|^127\.|^\[::1\]$/.test(location.hostname)
  );
}
