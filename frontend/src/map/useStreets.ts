import { type UseQueryResult, useQueries, useQuery } from "@tanstack/react-query";
import { useLayoutEffect, useMemo, useRef } from "react";
import { type Cell, loadDetail, loadGeography, loadRoads, paintBase } from "./geography";
import { DETAIL_SCALE, LOCAL_SCALE, type Tile, visibleArea } from "./tiles";
import type { Camera, Size } from "./viewport";

const immutable = { staleTime: Infinity, structuralSharing: false };

function combine(results: UseQueryResult<Cell[]>[]) {
  return {
    cells: results.flatMap((result) => result.data ?? []),
    failed: results.some((result) => result.isError),
  };
}

/** Let nearby roads finish independently. Query keeps decoded cells for a return pan. */
function useRoads(tiles: Tile[] | undefined, view: Camera, area: Size) {
  const queries = useMemo(
    () =>
      tiles?.filter(visibleArea(view, area)).map(({ url }) => ({
        queryKey: ["roads", url],
        queryFn: () => loadRoads(url),
        ...immutable,
      })) ?? [],
    [tiles, view, area],
  );
  return useQueries({ queries, combine });
}

type Painting = { view: Camera; size: Size; local: Cell[]; detail: Cell[] };

/** Keep the expensive street layer independent of GPS refreshes and rider selections. */
export function useStreets(view: Camera, size: Size) {
  const ref = useRef<HTMLCanvasElement>(null);
  const previous = useRef<Painting | null>(null);
  const { data, isError } = useQuery({
    queryKey: ["geography"],
    queryFn: loadGeography,
    ...immutable,
  });
  const nearby = size.width > 0 && view.scale > LOCAL_SCALE;
  const close = nearby && view.scale >= DETAIL_SCALE;
  const detailQuery = useQuery({
    queryKey: ["streets"],
    queryFn: loadDetail,
    enabled: close,
    ...immutable,
  });
  // Fetch roads for the buffered canvas, including paths that start outside it.
  const pad = Math.min(128, Math.ceil(size.width * 0.16));
  const area = useMemo(
    () => ({ width: size.width + 2 * pad, height: size.height + 2 * pad }),
    [size, pad],
  );
  const localRoads = useRoads(nearby ? data?.tiles : undefined, view, area);
  const streets = close ? detailQuery.data : undefined;
  const detailRoads = useRoads(streets?.tiles, view, area);
  const local = localRoads.cells;
  const detail = detailRoads.cells;
  useLayoutEffect(() => {
    const canvas = ref.current;
    if (!canvas || !data || !size.width) return;
    const redraw = () => {
      paintBase(canvas, area, view, data, local, detail);
      canvas.style.width = `${area.width}px`;
      canvas.style.height = `${area.height}px`;
      canvas.style.transform = `translate(${-pad}px,${-pad}px)`;
      previous.current = { view, size, local, detail };
    };
    // Reuse pixels for a short gesture until we need a new set of roads.
    const old = previous.current;
    if (old && old.size === size && old.local === local && old.detail === detail) {
      const ratio = view.scale / old.view.scale;
      const dx = size.width / 2 - (area.width * ratio) / 2 + (old.view.x - view.x) * view.scale;
      const dy = size.height / 2 - (area.height * ratio) / 2 + (old.view.y - view.y) * view.scale;
      if (
        ratio < 1.32 &&
        dx <= 0 &&
        dy <= 0 &&
        dx + area.width * ratio >= size.width &&
        dy + area.height * ratio >= size.height
      ) {
        canvas.style.transform = `translate(${dx}px,${dy}px) scale(${ratio})`;
        if (ratio === 1) return;
        const idle = window.setTimeout(redraw, 130);
        return () => window.clearTimeout(idle);
      }
    }
    redraw();
  }, [data, local, detail, size, area, pad, view]);
  const showMinor = view.scale >= 0.8;
  const labels = useMemo(
    () =>
      showMinor && streets && data ? [...data.labels, ...streets.labels] : (data?.labels ?? []),
    [data, streets, showMinor],
  );
  const missingDetail = localRoads.failed || detailRoads.failed || (close && detailQuery.isError);
  return { ref, isError, missingDetail, labels };
}
