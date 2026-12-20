import { useLocation, useNavigate, useSearch } from "@tanstack/react-router";

export type Tab = "/" | "/routes" | "/plan" | "/saved";
export type Selection = {
  stop?: string;
  line?: string;
  vehicle?: string;
  reverse?: boolean;
  from?: string;
  to?: string;
  option?: number;
};
const text = (value: unknown) =>
  typeof value === "string" && value.length <= 64 ? value : undefined;
export function parameters(query: Record<string, unknown>): Selection {
  return {
    stop: text(query.stop),
    line: text(query.line),
    vehicle: text(query.vehicle),
    reverse: typeof query.reverse === "boolean" ? query.reverse : undefined,
    from: text(query.from),
    to: text(query.to),
    option:
      typeof query.option === "number" && Number.isSafeInteger(query.option) && query.option >= 0
        ? query.option
        : undefined,
  };
}

export function useNavigation() {
  const tab = useLocation({ select: (location) => location.pathname }) as Tab;
  const selection = useSearch({ from: "/rider" });
  const navigate = useNavigate();
  function go(to: Tab, search: Selection = {}, replace = false) {
    void navigate({ to, search, replace });
  }
  return { tab, selection, go };
}
