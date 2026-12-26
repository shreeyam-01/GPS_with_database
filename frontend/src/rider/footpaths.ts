import type { Point } from "@aayo/transit";
import { footpath } from "./footgraph";

// A short-lived browser worker. The only requests are for general area tiles.
type Task = { from: Point; to: Point; urls: string[] };
self.onmessage = async ({ data: { from, to, urls } }: MessageEvent<Task>) => {
  try {
    const tiles = await Promise.all(
      urls.map(async (url) => {
        const response = await fetch(url, {
          credentials: "omit",
          mode: "same-origin",
          referrerPolicy: "no-referrer",
          redirect: "error",
        });
        if (!response.ok) throw new Error();
        return response.json() as Promise<number[]>;
      }),
    );
    self.postMessage(footpath(tiles, from, to) ?? null);
  } catch {
    self.postMessage(null);
  }
};
