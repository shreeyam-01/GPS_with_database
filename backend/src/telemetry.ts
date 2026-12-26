import { Problem } from "./errors";
import type { FleetStore } from "./fleet";

type Args = Parameters<FleetStore["ingest"]>;
type Result = ReturnType<FleetStore["ingest"]>;
type Report = { args: Args; resolve: (status: Result) => void; reject: (error: unknown) => void };

/** Share one WAL commit among requests already arriving in the same turn.
 * The nested ingest transaction is a savepoint, so a rejected fix cannot
 * undo a peer's report. Do not acknowledge any fix before the outer COMMIT. */
export function telemetryWriter(store: FleetStore) {
  let pending: Report[] = [];
  let timer: ReturnType<typeof setImmediate>;
  const write = store.db.transaction((batch: Report[]) =>
    batch.map(({ args }) => {
      try {
        return store.ingest(...args);
      } catch (error) {
        if (error instanceof Problem) return error;
        throw error;
      }
    }),
  );
  function flush() {
    const batch = pending;
    pending = [];
    try {
      if (batch.length === 1) {
        batch[0].resolve(store.ingest(...batch[0].args));
        return;
      }
      const results = write.immediate(batch);
      for (const [i, result] of results.entries()) {
        if (result instanceof Problem) batch[i].reject(result);
        else batch[i].resolve(result);
      }
    } catch (error) {
      for (const report of batch) report.reject(error);
    }
  }
  return (...args: Args) =>
    new Promise<Result>((resolve, reject) => {
      pending.push({ args, resolve, reject });
      if (pending.length === 1) timer = setImmediate(flush);
      if (pending.length === 64) {
        clearImmediate(timer);
        flush();
      }
    });
}
