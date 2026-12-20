export interface SpatialItem {
  x: number;
  y: number;
  radius?: number;
}

const CELL_OFFSET = 32768;
const CELL_STRIDE = 65536;

function cellKey(cx: number, cy: number): number {
  return (cx + CELL_OFFSET) * CELL_STRIDE + (cy + CELL_OFFSET);
}

export class SpatialHash<T extends SpatialItem> {
  readonly cellSize: number;
  private readonly invCellSize: number;
  private readonly buckets = new Map<number, T[]>();
  private maxItemRadius = 0;

  constructor(cellSize = 120) {
    this.cellSize = Math.max(16, cellSize);
    this.invCellSize = 1 / this.cellSize;
  }

  clear(): void {
    this.buckets.clear();
    this.maxItemRadius = 0;
  }

  insert(item: T): void {
    const cx = Math.floor(item.x * this.invCellSize);
    const cy = Math.floor(item.y * this.invCellSize);
    const key = cellKey(cx, cy);
    let bucket = this.buckets.get(key);
    if (!bucket) {
      bucket = [];
      this.buckets.set(key, bucket);
    }
    bucket.push(item);
    const r = item.radius ?? 0;
    if (r > this.maxItemRadius) {
      this.maxItemRadius = r;
    }
  }

  rebuild(items: readonly T[]): void {
    this.clear();
    for (let i = 0; i < items.length; i++) {
      this.insert(items[i]);
    }
  }

  queryRadius(x: number, y: number, radius: number, out: T[] = []): T[] {
    out.length = 0;
    if (this.buckets.size === 0) return out;
    const searchR = Math.max(0, radius) + this.maxItemRadius;
    const minCx = Math.floor((x - searchR) * this.invCellSize);
    const maxCx = Math.floor((x + searchR) * this.invCellSize);
    const minCy = Math.floor((y - searchR) * this.invCellSize);
    const maxCy = Math.floor((y + searchR) * this.invCellSize);

    for (let cy = minCy; cy <= maxCy; cy++) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        const bucket = this.buckets.get(cellKey(cx, cy));
        if (!bucket) continue;
        for (let i = 0; i < bucket.length; i++) {
          const item = bucket[i];
          const maxD = radius + (item.radius ?? 0);
          const dx = item.x - x;
          const dy = item.y - y;
          if (dx * dx + dy * dy <= maxD * maxD) {
            out.push(item);
          }
        }
      }
    }
    return out;
  }

  queryNearest(
    x: number,
    y: number,
    maxRadius: number,
    predicate?: (item: T) => boolean
  ): T | null {
    const candidates = this.queryRadius(x, y, maxRadius);
    let best: T | null = null;
    let bestDistSq = Infinity;
    for (let i = 0; i < candidates.length; i++) {
      const item = candidates[i];
      if (predicate && !predicate(item)) continue;
      const dx = item.x - x;
      const dy = item.y - y;
      const dSq = dx * dx + dy * dy;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        best = item;
      }
    }
    return best;
  }
}
