// Pure logic shared by the app and the tests (no DOM, no map).
// Loaded in the browser as window.WalkfitLib, and via require() in Node tests.
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.WalkfitLib = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  // ---- address search normalisation: "Turk Street" -> "turk st", "O'Farrell" -> "ofarrell"
  const SUFFIX = { street: "st", avenue: "ave", av: "ave", boulevard: "blvd", drive: "dr", road: "rd", place: "pl",
    terrace: "ter", court: "ct", lane: "ln", alley: "aly", highway: "hwy", parkway: "pkwy", circle: "cir", square: "sq", way: "way" };
  function norm(s) {
    return String(s).toLowerCase().replace(/['’]/g, "").replace(/[.,#]/g, " ").replace(/\s+/g, " ").trim()
      .split(" ").map((w) => SUFFIX[w] || w).join(" ");
  }
  // "500 turk" -> { num: "500", street: "turk" }; "24th st" is a street, not house number 24
  function parseQuery(q) {
    const n = norm(q);
    if (/^\d+(st|nd|rd|th)\b/.test(n)) return { num: null, street: n };
    const m = n.match(/^(\d+[a-z]?)(?:\s+(.*))?$/);
    return m ? { num: m[1], street: m[2] || "" } : { num: null, street: n };
  }

  // ---- percentile of x within an ascending array (ties count half)
  function percentile(sorted, x) {
    let lo = 0, hi = sorted.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (sorted[mid] < x) lo = mid + 1; else hi = mid; }
    let eq = lo; while (eq < sorted.length && sorted[eq] === x) eq++;
    return sorted.length ? (lo + (eq - lo) / 2) / sorted.length : 0;
  }

  // ---- single-source shortest paths (Dijkstra, binary heap) on an adjacency list
  // adj[i] = [j0, w0, j1, w1, ...]; returns Float64Array of distances (Infinity if > budget)
  function shortestPaths(n, adj, origin, budget = Infinity) {
    const D = new Float64Array(n).fill(Infinity); D[origin] = 0;
    const heap = [[0, origin]];
    const push = (it) => { heap.push(it); let c = heap.length - 1; while (c > 0) { const p = (c - 1) >> 1; if (heap[p][0] <= heap[c][0]) break; [heap[p], heap[c]] = [heap[c], heap[p]]; c = p; } };
    const pop = () => {
      const top = heap[0], last = heap.pop();
      if (heap.length) { heap[0] = last; let c = 0; for (;;) { const l = 2 * c + 1, r = l + 1; let m = c;
        if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
        if (m === c) break; [heap[m], heap[c]] = [heap[c], heap[m]]; c = m; } }
      return top;
    };
    while (heap.length) {
      const [d0, u] = pop();
      if (d0 > D[u] || d0 > budget) continue;
      const a = adj[u];
      for (let z = 0; z < a.length; z += 2) { const v = a[z], nd = d0 + a[z + 1]; if (nd < D[v]) { D[v] = nd; push([nd, v]); } }
    }
    if (budget !== Infinity) for (let i = 0; i < n; i++) if (D[i] > budget) D[i] = Infinity;
    return D;
  }

  // ---- walk fit for an address: 100% if nearest ≤ 5 min, 0% at ≥ 20 min; must-haves weigh 3×
  const catScore = (min) => (min == null ? 0 : Math.max(0, Math.min(1, (20 - min) / 15)));
  function walkFit(minutesByCat, weights) {
    let s = 0, tw = 0;
    for (const id in weights) { const w = [0, 1, 3][weights[id] || 0]; if (!w) continue; tw += w; s += w * catScore(minutesByCat[id]); }
    return tw ? Math.round((100 * s) / tw) : 0;
  }

  return { SUFFIX, norm, parseQuery, percentile, shortestPaths, catScore, walkFit };
});
