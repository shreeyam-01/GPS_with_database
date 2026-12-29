import { useEffect, useMemo, useState } from "react";
import { asset } from "../site";
import type { Footpath } from "./footgraph";
import { type Walk, walkMinutes } from "./walk";

declare const __AAYO_WALKS__: Record<string, string>;

// Tiles are 0.04 degrees on a side, indexed by the midpoint of each edge.
// A margin on all sides includes nearby junctions and bridge approaches.
function area({ point, stop }: Walk) {
  const keys = __AAYO_WALKS__;
  const urls: string[] = [];
  const range = (axis: number) => [
    Math.floor((Math.min(point[axis], stop.point[axis]) - 0.009) * 25),
    Math.floor((Math.max(point[axis], stop.point[axis]) + 0.009) * 25),
  ];
  const [west, east] = range(0),
    [south, north] = range(1);
  for (let x = west; x <= east; x++)
    for (let y = south; y <= north; y++) {
      const path = keys[`${x},${y}`];
      if (path) urls.push(asset(path));
    }
  return urls;
}

export function useFootpath(input?: Walk) {
  const [result, setResult] = useState<{ input: Walk; value: Walk }>();
  useEffect(() => {
    if (!input || input.metres < 1 || input.path) {
      setResult(undefined);
      return;
    }
    let worker: Worker | undefined;
    let active = true;
    const finish = (route?: Footpath | null) => {
      if (!active) return;
      active = false;
      worker?.terminate();
      clearTimeout(timer);
      setResult({
        input,
        value: route ? { ...input, ...route, minutes: walkMinutes(route.metres) } : input,
      });
    };
    const timer = setTimeout(finish, 4500);
    try {
      worker = new Worker(new URL("./footpaths.ts", import.meta.url), { type: "module" });
      worker.onmessage = ({ data }: MessageEvent<Footpath | null>) => finish(data);
      worker.onerror = () => finish();
      worker.postMessage({ from: input.point, to: input.stop.point, urls: area(input) });
    } catch {
      finish();
    }
    return () => {
      if (!active) return;
      active = false;
      clearTimeout(timer);
      worker?.terminate();
    };
  }, [input]);
  return useMemo(() => {
    if (!input || input.metres < 1 || input.path) return input;
    return result?.input === input ? result.value : { ...input, checking: true };
  }, [input, result]);
}
