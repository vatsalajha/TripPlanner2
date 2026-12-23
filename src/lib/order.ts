/**
 * Shortest visiting order for a matrix of drive times, keeping the first and last stops fixed.
 * Exact up to 10 stops in between, then nearest-neighbour improved by 2-opt.
 */
export function bestOrder(cost: number[][]): number[] {
  const n = cost.length;
  const end = n - 1;
  const mid = Array.from({ length: Math.max(0, n - 2) }, (_, i) => i + 1);
  if (mid.length < 2) return Array.from({ length: n }, (_, i) => i);
  const c = (a: number, b: number) => cost[a]![b]!;

  if (mid.length <= 10) {
    const k = mid.length;
    const full = (1 << k) - 1;
    const best = Array.from({ length: 1 << k }, () => new Float64Array(k).fill(Infinity));
    const prev = Array.from({ length: 1 << k }, () => new Int8Array(k).fill(-1));
    for (let i = 0; i < k; i++) best[1 << i]![i] = c(0, mid[i]!);
    for (let s = 1; s <= full; s++)
      for (let i = 0; i < k; i++) {
        const v = best[s]![i]!;
        if (!(s & (1 << i)) || v === Infinity) continue;
        for (let j = 0; j < k; j++) {
          if (s & (1 << j)) continue;
          const t = s | (1 << j);
          const w = v + c(mid[i]!, mid[j]!);
          if (w < best[t]![j]!) {
            best[t]![j] = w;
            prev[t]![j] = i;
          }
        }
      }
    let last = 0;
    for (let i = 1; i < k; i++) if (best[full]![i]! + c(mid[i]!, end) < best[full]![last]! + c(mid[last]!, end)) last = i;
    const out: number[] = [];
    for (let s = full, i = last; i >= 0; ) {
      out.unshift(mid[i]!);
      const p = prev[s]![i]!;
      s ^= 1 << i;
      i = p;
    }
    return [0, ...out, end];
  }

  const left = new Set(mid);
  const path = [0];
  while (left.size) {
    const from = path.at(-1)!;
    const to = [...left].reduce((a, b) => (c(from, b) < c(from, a) ? b : a));
    left.delete(to);
    path.push(to);
  }
  path.push(end);
  const len = (p: number[]) => p.reduce((s, x, i) => (i ? s + c(p[i - 1]!, x) : 0), 0);
  for (let better = true; better; ) {
    better = false;
    for (let i = 1; i < n - 2; i++)
      for (let j = i + 1; j < n - 1; j++) {
        const alt = [...path.slice(0, i), ...path.slice(i, j + 1).reverse(), ...path.slice(j + 1)];
        if (len(alt) < len(path) - 1e-6) {
          path.splice(0, n, ...alt);
          better = true;
        }
      }
  }
  return path;
}
