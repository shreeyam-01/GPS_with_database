import { onlineManager } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";

/** A failed GPS read alone should never disable other online actions. */
export function useOnline() {
  return useSyncExternalStore(onlineManager.subscribe, () => onlineManager.isOnline());
}
