import { metres, type Point } from "@aayo/transit";
import { METRES_X, METRES_Y } from "@aayo/transit/geometry";

type Vertex = { point: Point; edges: Vertex[]; cost: number; via?: Vertex };
type Match = { a: Vertex; b: Vertex; point: Point; gap: number };
type Entry = { v: Vertex; cost: number; estimate: number };
export type Footpath = { path: Point[]; metres: number };

// Min-heap for the A* frontier. Entries superseded by a cheaper path are
// skipped on removal, so the graph has no mutable heap indices.
class Queue {
  items: Entry[] = [];
  add(entry: Entry) {
    let i = this.items.length;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.items[p].estimate <= entry.estimate) break;
      this.items[i] = this.items[p];
      i = p;
    }
    this.items[i] = entry;
  }
  pop() {
    const first = this.items[0],
      last = this.items.pop();
    if (last && this.items.length) {
      let i = 0;
      while (i * 2 + 1 < this.items.length) {
        let j = i * 2 + 1;
        if (this.items[j + 1]?.estimate < this.items[j].estimate) j++;
        if (this.items[j].estimate >= last.estimate) break;
        this.items[i] = this.items[j];
        i = j;
      }
      this.items[i] = last;
    }
    return first;
  }
}

// Do not guess long approaches through a building, over water or across a fence.
const reach = 30;
function nearest(p: Point, a: Vertex, b: Vertex, best?: Match) {
  const [x, y] = a.point,
    [u, v] = b.point;
  if (
    p[0] < Math.min(x, u) - reach / METRES_X ||
    p[0] > Math.max(x, u) + reach / METRES_X ||
    p[1] < Math.min(y, v) - reach / METRES_Y ||
    p[1] > Math.max(y, v) + reach / METRES_Y
  )
    return best;
  const dx = (u - x) * METRES_X,
    dy = (v - y) * METRES_Y;
  const length = dx * dx + dy * dy;
  if (!length) return best;
  const t = Math.max(
    0,
    Math.min(1, ((p[0] - x) * METRES_X * dx + (p[1] - y) * METRES_Y * dy) / length),
  );
  const point: Point = [x + (u - x) * t, y + (v - y) * t];
  const gap = metres(p, point);
  return gap <= reach && (!best || gap < best.gap) ? { a, b, point, gap } : best;
}

function vertex(point: Point): Vertex {
  return { point, edges: [], cost: Infinity };
}
function connect(a: Vertex, b: Vertex) {
  a.edges.push(b);
  b.edges.push(a);
}

export function footpath(tiles: number[][], from: Point, to: Point): Footpath | undefined {
  const nodes = new Map<number, Vertex>();
  let start: Match | undefined, end: Match | undefined;
  for (const tile of tiles) {
    let id = 0,
      x = 0,
      y = 0;
    for (let i = 0; i < tile.length; ) {
      const n = tile[i++];
      if (!Number.isSafeInteger(n) || n < 2 || i + 3 * n > tile.length)
        throw new Error("Invalid walking tile");
      let a: Vertex | undefined;
      for (let j = 0; j < n; j++) {
        id += tile[i++];
        x += tile[i++];
        y += tile[i++];
        let b = nodes.get(id);
        if (!b) {
          b = vertex([x / 100000, y / 100000]);
          nodes.set(id, b);
        }
        if (a) {
          connect(a, b);
          start = nearest(from, a, b, start);
          end = nearest(to, a, b, end);
        }
        a = b;
      }
    }
  }
  if (!start || !end) return;
  const source = vertex(start.point),
    target = vertex(end.point);
  connect(source, start.a);
  connect(source, start.b);
  connect(target, end.a);
  connect(target, end.b);
  if ((start.a === end.a && start.b === end.b) || (start.a === end.b && start.b === end.a))
    connect(source, target);
  const queue = new Queue();
  source.cost = 0;
  queue.add({ v: source, cost: 0, estimate: 0 });
  while (queue.items.length) {
    const { v, cost } = queue.pop();
    if (cost > v.cost) continue;
    if (v === target) {
      const path = [to];
      for (let step: Vertex | undefined = target; step; step = step.via) path.push(step.point);
      path.push(from);
      return { path: path.reverse(), metres: cost + start.gap + end.gap };
    }
    for (const next of v.edges) {
      const travelled = cost + metres(v.point, next.point);
      if (travelled >= next.cost) continue;
      next.cost = travelled;
      next.via = v;
      queue.add({
        v: next,
        cost: travelled,
        estimate: travelled + metres(next.point, target.point),
      });
    }
  }
}
