import { Outlet, useLocation, useRouter } from "@tanstack/react-router";
import {
  Component,
  createContext,
  type ReactNode,
  type RefObject,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { reveal } from "../focus";
import type { Filter } from "./common";
import { parentSelection, riderLink, type Selection } from "./navigation";
import { type Feed, useNetwork } from "./network";
import type { ListOptions } from "./PanelLists";
import type { Tab } from "./tabs";
import { useFootpath } from "./useFootpath";
import type { Walk } from "./walk";

type Sheet = "compact" | "normal" | "full";
type View = {
  key: string;
  link: string;
  parent?: string;
  line?: string;
  sheet: Sheet;
  filter?: Filter;
  top: number;
  item?: string;
  offset: number;
  lists: Partial<ListOptions>;
};

export function updatePanelDepth(body: HTMLElement) {
  const deep = body.scrollTop > 160;
  const parent = body.parentElement;
  if (parent && parent.hasAttribute("data-deep") !== deep)
    parent.toggleAttribute("data-deep", deep);
}

type Position = Pick<View, "item" | "top" | "offset">;

/** An updated departure may have moved or disappeared. Prefer the same
 * row at its previous position, then fall back to the old scroll offset. */
export function restorePanel(
  body: HTMLElement,
  saved: Position,
  focus = true,
  fallback?: HTMLElement | null,
) {
  const item = saved.item
    ? body.querySelector<HTMLElement>(`[data-item="${CSS.escape(saved.item)}"]`)
    : null;
  const offset = item && item.getBoundingClientRect().top - body.getBoundingClientRect().top;
  body.scrollTop = offset == null ? saved.top : body.scrollTop + offset - saved.offset;
  // Apply scroll padding before focus; a scroll event arrives one frame later.
  updatePanelDepth(body);
  if (focus) {
    if (item) reveal(item);
    else if (fallback?.isConnected) reveal(fallback);
    else if (body.scrollTop) body.focus({ preventScroll: true });
  }
  return !!item || !!body.scrollTop;
}

/** A guide can outlive the GPS snapshot. A loading placeholder is shorter
 * than the list, so wait for the rows before restoring a deep scroll. */
export function useGuideReturn(
  panel: RefObject<HTMLDivElement | null>,
  saved: View | undefined,
  waitingForBoard: boolean,
  vehicle: boolean,
) {
  const router = useRouter();
  const pending = useRef<{ view: View; heading: HTMLElement; top: number } | null>(null);
  useLayoutEffect(() => {
    // The vehicle card has its own fallback when the signal expires.
    if (vehicle) return;
    return router.subscribe("onRendered", ({ fromLocation }) => {
      const body = panel.current;
      if (!fromLocation?.state.fromRider || !body) return;
      const trip = body.querySelector<HTMLElement>(".trip-meta");
      const heading = body.querySelector("h1");
      if (!trip && saved && (saved.item || saved.top > 160)) {
        if (waitingForBoard && heading) {
          reveal(heading);
          pending.current = { view: saved, heading, top: body.scrollTop };
          return;
        }
        if (restorePanel(body, saved)) return;
      }
      reveal(trip ?? heading);
    });
  }, [router, panel, saved, waitingForBoard, vehicle]);

  useLayoutEffect(() => {
    const target = pending.current;
    if (!target || (waitingForBoard && target.view === saved)) return;
    pending.current = null;
    const body = panel.current;
    if (
      body &&
      target.view === saved &&
      document.activeElement === target.heading &&
      body.scrollTop === target.top
    )
      restorePanel(body, saved);
  }, [panel, saved, waitingForBoard]);
}

type BoardProps = {
  panel: RefObject<HTMLDivElement | null>;
  view: string;
  board?: Feed["board"];
  children: ReactNode;
};

type BoardPosition = Position & { focus: boolean; fallback?: HTMLElement | null };

// A direction can move between separate timed and untimed lists. Capture
// its identity before React removes the old button. Refresh the data even
// while reading; restore focus only if the reader was using that row.
export class LiveBoard extends Component<BoardProps> {
  getSnapshotBeforeUpdate(previous: BoardProps): BoardPosition | null {
    const { board, view, panel } = this.props;
    const body = panel.current;
    if (!body || !board || previous.board === board || previous.view !== view) return null;
    const active = document.activeElement;
    if (active?.closest("dialog")) return null;
    const focused =
      active instanceof HTMLElement && body.contains(active) && active.dataset.item ? active : null;
    if (!focused && !body.scrollTop) return null;
    const bounds = body.getBoundingClientRect();
    const rect = focused?.getBoundingClientRect();
    if (focused && rect && rect.top >= bounds.top - 1 && rect.bottom <= bounds.bottom + 1)
      return {
        item: focused.dataset.item,
        offset: rect.top - bounds.top,
        top: body.scrollTop,
        focus: true,
        // A withdrawn bus has no replacement row. Keep the route or
        // journey in reach without selecting a different departure.
        fallback:
          focused.closest(".direct-service")?.querySelector<HTMLElement>(".leg-button") ??
          body.querySelector<HTMLElement>(".trip-meta"),
      };
    if (!body.scrollTop) return null;
    const row = document
      .elementFromPoint(bounds.left + bounds.width / 2, bounds.top + bounds.height / 2)
      ?.closest<HTMLElement>("[data-item]");
    if (!row || !body.contains(row)) return null;
    return {
      item: row.dataset.item,
      offset: row.getBoundingClientRect().top - bounds.top,
      top: body.scrollTop,
      focus: false,
    };
  }

  componentDidUpdate(_props: BoardProps, _state: unknown, before: BoardPosition | null) {
    const body = this.props.panel.current;
    if (before && body) restorePanel(body, before, before.focus, before.fallback);
  }

  render() {
    return this.props.children;
  }
}

function useLayout() {
  const views = useRef(new Map<number, View>());
  const [animate, setAnimate] = useState(true);
  const [pins, setPins] = useState<{ from?: Walk; to?: Walk }>({});
  const start = useFootpath(pins.from);
  const finish = useFootpath(pins.to);
  return { views, animate, setAnimate, pins, setPins, start, finish };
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
  const { pins, setPins, start, finish, animate, setAnimate, views } = state;
  const { from, to } = selection;
  const link = riderLink(tab, selection);
  const line = selection.line;
  const parent = line ? riderLink(tab, parentSelection(selection)) : undefined;
  const router = useRouter();
  const entry = useLocation({ select: (location) => location.state });
  const position = entry.__TSR_index;
  const key = entry.__TSR_key ?? link;
  const previous = views.current.get(position);
  const saved = previous?.key === key && previous.link === link ? previous : undefined;
  const panel = useRef<HTMLDivElement>(null);
  const [sheet, setSheet] = useState<Sheet>(saved?.sheet ?? "normal");
  const [typeOverride, setFilter] = useState<Filter | undefined>(saved?.filter);
  const [entryKey, setEntryKey] = useState(key);
  if (entryKey !== key) {
    setEntryKey(key);
    if (saved) {
      setSheet(saved.sheet);
      setFilter(saved.filter);
    }
  }
  // Identity is per visit, even for two new entries with identical URLs.
  const current = useMemo(() => ({ key, lists: saved?.lists ?? {} }), [key, saved]);

  // Capture once on departure, before the old buttons unmount. A route
  // code or stop ID survives translations and rows moving under live GPS.
  useLayoutEffect(() => {
    return router.subscribe("onBeforeNavigate", ({ fromLocation, toLocation }) => {
      const body = panel.current;
      if (!body || fromLocation?.state.__TSR_index !== position) return;
      const item = body.querySelector<HTMLElement>("[data-item]:focus");
      const offset = item ? item.getBoundingClientRect().top - body.getBoundingClientRect().top : 0;
      const history = views.current;
      history.delete(position);
      history.set(position, {
        ...current,
        link,
        line,
        parent,
        sheet,
        filter: typeOverride,
        top: body.scrollTop,
        item: item && offset >= -1 && offset < body.clientHeight ? item.dataset.item : undefined,
        offset,
      });
      // A push after Back replaces the old forward history.
      const target = toLocation.state.__TSR_index;
      if (target > position && history.get(target)?.key !== toLocation.state.__TSR_key) {
        for (const i of history.keys()) if (i >= target) history.delete(i);
      }
      if (history.size > 32) history.delete(history.keys().next().value as number);
    });
  }, [views, router, position, current, link, line, parent, sheet, typeOverride]);
  function returnToList() {
    if (!parent) return false;
    // Walk only through consecutive details of this exact board. A shared
    // link or a gap in our in-memory history must never take the user away.
    let target = position - 1;
    while (views.current.get(target)?.parent === parent) target--;
    const prior = views.current.get(target);
    if (prior?.link !== parent) return false;
    if (tab === "/plan") prior.sheet = "full";
    router.history.go(target - position);
    return true;
  }
  const previousView = views.current.get(position - 1);
  const sourceLine =
    previousView?.line && previousView.item === `stop:${selection.stop}`
      ? index.lines.get(previousView.line)?.route.code
      : undefined;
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
    panel,
    saved,
    lists: current.lists,
    sourceLine,
    returnToList,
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
