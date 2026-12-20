import type { FleetStore } from "./fleet";

const interval = 60_000;
const retry = 10_000;

export function startMaintenance(store: FleetStore) {
  try {
    store.prune(Date.now());
  } catch {
    throw new Error("Startup location cleanup failed.");
  }

  let healthy = true;
  function sweep() {
    try {
      store.prune(Date.now());
      if (!healthy) console.info("Location cleanup recovered.");
      healthy = true;
    } catch {
      if (healthy) console.warn("Location cleanup failed. Retrying in 10 seconds.");
      healthy = false;
    }
    timer = setTimeout(sweep, healthy ? interval : retry);
  }
  let timer = setTimeout(sweep, interval);
  return {
    ready: () => healthy,
    stop() {
      clearTimeout(timer);
      healthy = false;
    },
  };
}
