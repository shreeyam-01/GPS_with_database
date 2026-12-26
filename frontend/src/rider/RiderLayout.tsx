import { Outlet } from "@tanstack/react-router";
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Filter } from "./common";
import { riderLink, type Selection } from "./navigation";
import { useNetwork } from "./network";
import type { Tab } from "./tabs";
import { useFootpath } from "./useFootpath";
import type { Walk } from "./walk";

type Sheet = "compact" | "normal" | "full";
type View = { link: string; sheet: Sheet; filter?: Filter };

function useLayout() {
  const view = useRef<View | null>(null);
  const [animate, setAnimate] = useState(true);
  const [pins, setPins] = useState<{ from?: Walk; to?: Walk }>({});
  const start = useFootpath(pins.from);
  const finish = useFootpath(pins.to);
  return { view, animate, setAnimate, pins, setPins, start, finish };
}

const Layout = createContext<ReturnType<typeof useLayout> | null>(null);

/** Keep paths during a visit to a guide, account or suggestion form. The
 * coordinates never enter browser history, storage or the account. */
export function RiderLayout() {
  const value = useLayout();
  return (
    <Layout.Provider value={value}>
      <Outlet />
    </Layout.Provider>
  );
}

export function useRiderView(tab: Tab, selection: Selection) {
  const state = useContext(Layout);
  const { index } = useNetwork();
  if (!state) throw new Error("Missing rider layout");
  const { pins, setPins, start, finish, animate, setAnimate, view } = state;
  const { from, to } = selection;
  const link = riderLink(tab, selection);
  // Restore the panel only on return to the same stop, route or trip.
  const [sheet, setSheet] = useState<Sheet>(() =>
    view.current?.link === link ? view.current.sheet : "normal",
  );
  const [typeOverride, setFilter] = useState<Filter | undefined>(() =>
    view.current?.link === link ? view.current.filter : undefined,
  );
  useLayoutEffect(() => {
    view.current = { link, sheet, filter: typeOverride };
  }, [view, link, sheet, typeOverride]);
  const planning = tab === "/plan" && !!(from || to);
  useEffect(() => {
    if (!planning) setPins((old) => (old.from || old.to ? {} : old));
  }, [planning, setPins]);
  // A changed catalogue can reuse the same ID at a different location.
  const origin =
    planning && pins.from?.stop === index.stops.get(from ?? "") ? pins.from : undefined;
  const end = planning && pins.to?.stop === index.stops.get(to ?? "") ? pins.to : undefined;
  return {
    link,
    sheet,
    setSheet,
    typeOverride,
    setFilter,
    animate,
    setAnimate,
    walks: { from: origin, to: end },
    setWalks: setPins,
    start: origin && start,
    finish: end && finish,
  };
}
