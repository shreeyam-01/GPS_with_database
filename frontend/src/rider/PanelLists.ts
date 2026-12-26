import { createContext, useContext, useLayoutEffect, useState } from "react";

// Only list controls are retained. Search queries, GPS fixes, and walking
// coordinates have a different lifetime and never belong to a history entry.
export type ListOptions = {
  vehicles: boolean;
  earlier: boolean;
  allStops: boolean;
  service: boolean;
  traffic: boolean;
  [key: `rides:${string}`]: boolean;
  [key: `limit:${string}`]: number;
};
export const PanelLists = createContext<Partial<ListOptions> | null>(null);

/** Keep state local while reading, then reuse it when the panel remounts.
 * Dialogs and searches omit the key so their batches start fresh. */
export function useListOption<K extends keyof ListOptions>(
  key: K | undefined,
  initial: ListOptions[K],
) {
  const options = useContext(PanelLists);
  const state = useState<ListOptions[K]>(() => (key && options?.[key]) ?? initial);
  // A planner can stay mounted when Back changes the selected option.
  // Read the incoming list before writing any values into its visit.
  const [owner, setOwner] = useState(options);
  if (key && owner !== options) {
    setOwner(options);
    state[1](options?.[key] ?? initial);
  }
  const value = state[0];
  useLayoutEffect(() => {
    if (key && options) options[key] = value;
  }, [key, options, value]);
  return state;
}
