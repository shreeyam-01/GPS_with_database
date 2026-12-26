import { stringifySearchWith, useLocation, useNavigate } from "@tanstack/react-router";
import { isRiderTab, type Tab } from "./tabs";

export type Selection = {
  stop?: string;
  line?: string;
  vehicle?: string;
  reverse?: boolean;
  boarding?: string;
  alight?: string;
  at?: number;
  from?: string;
  to?: string;
  option?: number;
  direct?: true;
};
// Catalogue IDs are opaque strings, including values like 0012, true or 1e5.
// Only the fields with explicit number and boolean types should be converted.
export const parseSearch = (search: string) => Object.fromEntries(new URLSearchParams(search));
export const stringifySearch = stringifySearchWith(JSON.stringify);
function identifier(value: unknown) {
  if (typeof value !== "string") return;
  // Older links from the default router serializer can include JSON quotes.
  const id = value.replace(/^"([a-zA-Z0-9_-]+)"$/, "$1");
  return /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,31}$/.test(id) ? id : undefined;
}
function integer(value: unknown) {
  const n = typeof value === "string" && /^\d+$/.test(value) ? Number(value) : value;
  return typeof n === "number" && Number.isSafeInteger(n) && n >= 0 ? n : undefined;
}
export function parameters(query: Record<string, unknown>): Selection {
  return {
    stop: identifier(query.stop),
    line: identifier(query.line),
    vehicle: identifier(query.vehicle),
    reverse:
      query.reverse === true || query.reverse === "true"
        ? true
        : query.reverse === false || query.reverse === "false"
          ? false
          : undefined,
    boarding: identifier(query.boarding),
    alight: identifier(query.alight),
    at: integer(query.at),
    from: identifier(query.from),
    to: identifier(query.to),
    option: integer(query.option),
    direct: query.direct === true || query.direct === "true" ? true : undefined,
  };
}

export function riderLink(tab: Tab, selection: Selection) {
  return tab + stringifySearch(parameters(selection));
}

/** Reversing a line or switching vehicles keeps this board or itinerary. */
export function parentSelection({ stop, from, to, option, direct }: Selection): Selection {
  return { stop, from, to, option, direct };
}

/** Rebuild the target from a known local tab and the permitted rider fields. */
export function accountSearch({ next }: Record<string, unknown>): { next?: string } {
  if (next === "/admin" || next === "/inbox") return { next };
  if (typeof next !== "string" || next.length > 512) return { next: undefined };
  const [tab, query = ""] = next.split("?");
  if (!isRiderTab(tab)) return { next: undefined };
  return { next: riderLink(tab, parameters(parseSearch(query))) };
}

export function useNavigation() {
  // The matched route can lag the history entry during Back/Forward. Read
  // the tab and selection from the same location as the restored panel.
  const { tab, selection } = useLocation({
    select: (location) => ({ tab: location.pathname, selection: parameters(location.search) }),
  });
  const navigate = useNavigate();
  function go(to: Tab, search: Selection = {}, replace = false) {
    void navigate({ to, search, replace });
  }
  // During navigation the old route can already see /fares or /suggest.
  // Never pass such a transition to the map as a new rider selection.
  return isRiderTab(tab) ? { tab, selection, go } : null;
}
