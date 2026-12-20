import { type UseQueryResult, useQueries, useQuery } from "@tanstack/react-query";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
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

/** Query and paint the same buffered area. A short gesture can cross a tile
 * boundary without exposing any pixels outside the existing canvas. */
function useStreetBuffer(view: Camera, size: Size) {
  const pad = Math.min(128, Math.ceil(size.width * 0.16));
  const area = useMemo(
    () => ({ width: size.width + 2 * pad, height: size.height + 2 * pad }),
    [size, pad],
  );
  const [buffer, setBuffer] = useState({ view, size });
  const ratio = view.scale / buffer.view.scale;
  const dx = size.width / 2 - (area.width * ratio) / 2 + (buffer.view.x - view.x) * view.scale;
  const dy = size.height / 2 - (area.height * ratio) / 2 + (buffer.view.y - view.y) * view.scale;
  const covered =
    buffer.size === size &&
    ratio < 1.32 &&
    dx <= 0 &&
    dy <= 0 &&
    dx + area.width * ratio >= size.width &&
    dy + area.height * ratio >= size.height;
  useLayoutEffect(() => {
    if (!covered) {
      setBuffer({ view, size });
    } else if (ratio !== 1) {
      // Redraw at full resolution once a wheel or pinch gesture settles.
      const idle = window.setTimeout(() => setBuffer({ view, size }), 130);
      return () => window.clearTimeout(idle);
    }
  }, [covered, ratio, view, size]);
  const transform =
    covered && view !== buffer.view
      ? `translate(${dx}px,${dy}px) scale(${ratio})`
      : `translate(${-pad}px,${-pad}px)`;
  return { camera: covered ? buffer.view : view, area, transform };
}

/** Keep the expensive street layer independent of GPS refreshes and rider selections. */
export function useStreets(view: Camera, size: Size) {
  const ref = useRef<HTMLCanvasElement>(null);
  const { camera, area, transform } = useStreetBuffer(view, size);
  const { data, isError } = useQuery({
    queryKey: ["geography"],
    queryFn: loadGeography,
    ...immutable,
  });
  const nearby = size.width > 0 && camera.scale > LOCAL_SCALE;
  const close = nearby && camera.scale >= DETAIL_SCALE;
  const detailQuery = useQuery({
    queryKey: ["streets"],
    queryFn: loadDetail,
    enabled: close,
    ...immutable,
  });
  const localRoads = useRoads(nearby ? data?.tiles : undefined, camera, area);
  const streets = close ? detailQuery.data : undefined;
  const detailRoads = useRoads(streets?.tiles, camera, area);
  const local = localRoads.cells;
  const detail = detailRoads.cells;
  useLayoutEffect(() => {
    const canvas = ref.current;
    if (!canvas || !data || !size.width) return;
    paintBase(canvas, area, camera, data, local, detail);
    canvas.style.width = `${area.width}px`;
    canvas.style.height = `${area.height}px`;
  }, [data, local, detail, size.width, area, camera]);
  const showMinor = view.scale >= 0.8;
  const labels = useMemo(
    () =>
      showMinor && streets && data ? [...data.labels, ...streets.labels] : (data?.labels ?? []),
    [data, streets, showMinor],
  );
  const missingDetail = localRoads.failed || detailRoads.failed || (close && detailQuery.isError);
  return { ref, transform, isError, missingDetail, labels };
}
