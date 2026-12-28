// Route engine. Plain JavaScript, no dependencies: the web page and the research scripts run this same file.
// A route is an array of stop indexes. 0 is the start and is always first; the return to 0 is implied.
(function (root) {
  "use strict";

  function rng(seed) {                       // small repeatable random number generator (mulberry32)
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function routeCost(route, C, n) {
    let s = 0;
    for (let i = 0; i < n; i++) s += C[route[i] * n + route[i + 1 < n ? i + 1 : 0]];
    return s;
  }

  // Clock along the route. Arriving early means waiting; arriving after `close` is late.
  function schedule(route, T, n, day) {
    const { service, open, close } = day;
    let t = 0, wait = 0, late = 0, lateStops = 0;
    const arrive = new Array(n).fill(0);
    for (let i = 1; i < n; i++) {
      const s = route[i];
      t += T[route[i - 1] * n + s];
      if (open && open[s] != null && t < open[s]) { wait += open[s] - t; t = open[s]; }
      arrive[s] = t;
      if (close && close[s] != null && t > close[s]) { late += t - close[s]; lateStops++; }
      t += service ? service[s] : 0;
    }
    return { arrive, wait, late, lateStops, end: t + T[route[n - 1] * n] };
  }

  function nearestNeighbour(C, n) {
    const left = new Uint8Array(n).fill(1), route = [0];
    left[0] = 0;
    for (let k = 1, a = 0; k < n; k++) {
      let best = -1;
      for (let b = 1; b < n; b++) if (left[b] && (best < 0 || C[a * n + b] < C[a * n + best])) best = b;
      left[best] = 0; route.push(best); a = best;
    }
    return route;
  }

  const MAXSEG = 3, SHAKES = 2, EPS = 1e-7;

  // Local search over C (which need not be symmetric) with 2-opt and segment moves, restarted from small random shuffles.
  // `day` (optional) adds time windows: lateness costs `latePrice` per second.
  function solve(C, T, n, opts = {}) {
    const { ms = 1000, iters = Infinity, seed = 1, day = null, latePrice = 5, start = null, k = 10 } = opts;
    if (n <= 1) return { route: [0], cost: 0, iters: 0 };
    const rand = rng(seed), K = Math.min(k, n - 1);
    const outN = new Int32Array(n * K), inN = new Int32Array(n * K);
    for (let a = 0; a < n; a++) {
      const ids = []; for (let b = 0; b < n; b++) if (b !== a) ids.push(b);
      ids.sort((x, y) => C[a * n + x] - C[a * n + y]); for (let j = 0; j < K; j++) outN[a * K + j] = ids[j];
      ids.sort((x, y) => C[x * n + a] - C[y * n + a]); for (let j = 0; j < K; j++) inN[a * K + j] = ids[j];
    }
    // tour has the start at both ends: tour[0] = tour[n] = 0
    let tour = new Int32Array(n + 1); tour.set(start || nearestNeighbour(C, n)); tour[n] = 0;
    const pos = new Int32Array(n), F = new Float64Array(n + 1), B = new Float64Array(n + 1), buf = new Int32Array(n + 1);
    const queue = new Int32Array(n), queued = new Uint8Array(n); let qh = 0, qn = 0;
    const push = (a) => { if (!queued[a]) { queued[a] = 1; queue[(qh + qn++) % n] = a; } };
    const index = (lo = 0) => {
      if (lo < 1) { F[0] = B[0] = 0; pos[0] = 0; lo = 1; }
      for (let i = lo; i <= n; i++) {
        const p = tour[i - 1], q = tour[i];
        F[i] = F[i - 1] + C[p * n + q]; B[i] = B[i - 1] + C[q * n + p];
        if (i < n) pos[q] = i;
      }
    };
    // Move tour[i..j] to sit between positions p and p+1 (p outside i-1..j), optionally reversed.
    const moveSeg = (i, j, p, rev) => {
      const L = j - i + 1, seg = buf;
      for (let q = 0; q < L; q++) seg[q] = tour[rev ? j - q : i + q];
      let at;
      if (p > j) { tour.copyWithin(i, j + 1, p + 1); at = p - L + 1; }
      else { tour.copyWithin(p + 1 + L, p + 1, i); at = p + 1; }
      for (let q = 0; q < L; q++) tour[at + q] = seg[q];
    };
    const swapParts = (s, m, e) => {          // [s..m][m+1..e] becomes [m+1..e][s..m]
      const second = tour.slice(m + 1, e + 1);
      tour.copyWithin(s + second.length, s, m + 1); tour.set(second, s); index(s);
    };
    const segCost = (i, j, rev) => rev ? B[j] - B[i] : F[j] - F[i];

    function improve(a) {
      const i = pos[a];
      let best = -EPS, mv = null;
      // Put a segment touching b between a and its follower
      const trySeg = (s, e, p, rev) => {
        if (s < 1 || e >= n || (p >= s - 1 && p <= e)) return;
        const x = tour[s - 1], y = tour[e + 1], u = tour[p], v = tour[p + 1];
        const f = tour[rev ? e : s], l = tour[rev ? s : e];
        const d = C[x * n + y] + C[u * n + f] + C[l * n + v] - C[x * n + tour[s]] - C[tour[e] * n + y] - C[u * n + v]
          + (rev ? segCost(s, e, true) - segCost(s, e, false) : 0);
        if (d < best) { best = d; mv = [1, s, e, p, rev]; }
      };
      const tryRev = (s, e) => {              // reverse tour[s..e]
        if (s < 1 || e >= n || s >= e) return;
        const x = tour[s - 1], y = tour[e + 1];
        const d = C[x * n + tour[e]] + C[tour[s] * n + y] - C[x * n + tour[s]] - C[tour[e] * n + y]
          + segCost(s, e, true) - segCost(s, e, false);
        if (d < best) { best = d; mv = [2, s, e]; }
      };
      for (let j = 0; j < K; j++) {
        const b = outN[a * K + j], q = pos[b];                 // want a -> b
        if (b !== 0) {
          for (let L = 0; L < MAXSEG; L++) { trySeg(q, q + L, i, false); trySeg(q - L, q, i, true); }
          if (q > i) tryRev(i + 1, q);
        }
        if (a !== 0) for (let L = 0; L < MAXSEG; L++) {        // bring a's segment in front of b
          const p = (b === 0 ? n : q) - 1;
          trySeg(i - L, i, p, false); trySeg(i, i + L, p, true);
        }
        const c = inN[a * K + j], r = pos[c];                  // want c -> a
        if (a !== 0) {
          if (r < i) tryRev(r + 1, i);
          for (let L = 0; L < MAXSEG; L++) { trySeg(i, i + L, r, false); trySeg(i - L, i, r, true); }
        }
      }
      // Swap two neighbouring stretches of any length, [s..m][m+1..e], when that creates a -> b. No reversals, so it
      // suits one-way streets.
      const swap = (s, m, e) => {
        const w = tour[s - 1] * n, x = tour[s], y = tour[m] * n, z = tour[m + 1], u = tour[e] * n, v = tour[e + 1];
        const d = C[w + z] + C[u + x] + C[y + v] - C[w + x] - C[y + z] - C[u + v];
        if (d < best) { best = d; mv = [3, s, m, e]; }
      };
      for (let j = 0; j < Math.min(K, 6); j++) {
        const b = outN[a * K + j], q = b === 0 ? n : pos[b];
        if (q > i) {
          for (let e = q; e < n; e++) if (q > i + 1) swap(i + 1, q - 1, e);
          if (a !== 0) for (let s = i; s >= 1; s--) if (q > i + 1) swap(s, i, q - 1);
        } else for (let m = q; m < i; m++) swap(q, m, i);
      }
      if (!mv) return false;
      if (mv[0] === 3) {
        const [, s, m, e] = mv;
        for (const q of [s - 1, s, m, m + 1, e, e + 1]) push(tour[q]);
        swapParts(s, m, e);
      } else if (mv[0] === 1) {
        const [, s, e, p, rev] = mv;
        for (const q of [s - 1, s, e, e + 1, p, p + 1]) push(tour[q]);
        moveSeg(s, e, p, rev); index(Math.min(s, p + 1));
      } else {
        const [, s, e] = mv;
        for (const q of [s - 1, s, e, e + 1]) push(tour[q]);
        for (let x = s, y = e; x < y; x++, y--) { const t = tour[x]; tour[x] = tour[y]; tour[y] = t; }
        index(s);
      }
      return true;
    }
    const descend = () => { while (qn) { const a = queue[qh]; qh = (qh + 1) % n; qn--; queued[a] = 0; while (improve(a)); } };

    const hasWindows = !!(day && ((day.close && day.close.some((x) => x != null)) || (day.open && day.open.some((x) => x != null))));
    const lateness = (t) => {
      let c = 0, late = 0, wait = 0;
      for (let i = 1; i < n; i++) {
        const s = t[i]; c += T[t[i - 1] * n + s];
        if (day.open && day.open[s] != null && c < day.open[s]) { wait += day.open[s] - c; c = day.open[s]; }
        if (day.close && day.close[s] != null && c > day.close[s]) late += c - day.close[s];
        c += day.service ? day.service[s] : 0;
      }
      return late * latePrice + wait;
    };
    const total = () => F[n] + (hasWindows ? lateness(tour) : 0);
    const small = n <= 40;                    // short routes can afford to try moving every stop
    // Pull late stops earlier, and stops we would wait for later, whenever that lowers the full cost.
    function repair() {
      let cur = total(), moved = true, rounds = 0;
      while (moved && rounds++ < (small ? 60 : 6)) {
        moved = false;
        const s = schedule(Array.from(tour.subarray(0, n)), T, n, day);
        if (s.late <= 0 && s.wait <= 0) break;
        const keep = Int32Array.from(tour);
        for (let i = 1; i < n && !moved; i++) {
          const a = keep[i], late = day.close && day.close[a] != null && s.arrive[a] > day.close[a];
          const early = day.open && day.open[a] != null && s.arrive[a] <= day.open[a];
          if (!late && !early && !small) continue;
          let best = cur - 1e-6, bestTour = null;
          for (let L = 0; L < 4; L++) for (let p = 0; p < n; p++) {
            const e = i + L; if (e >= n || (p >= i - 1 && p <= e)) continue;
            moveSeg(i, e, p, false);
            let c = lateness(tour); for (let q = 0; q < n; q++) c += C[tour[q] * n + tour[q + 1]];
            if (c < best) { best = c; bestTour = Int32Array.from(tour); }
            tour.set(keep);
          }
          if (bestTour) { tour.set(bestTour); cur = best; moved = true; }
        }
        index(0);
      }
    }

    index(0); for (let i = 0; i < n; i++) push(tour[i]);
    descend(); if (hasWindows) repair();
    let cur = total(), best = cur, it = 0;
    let keep = Int32Array.from(tour), bestTour = Int32Array.from(tour);
    const t0 = Date.now(), heat = (opts.heat ?? 1) * F[n] / n;
    if (n > 3) while (it < iters && ((it & 7) || Date.now() - t0 < ms)) {
      it++;
      if (small && hasWindows && it % 40 === 0) {   // time windows make dead ends common, so start afresh now and then
        for (let q = n - 1; q > 1; q--) { const r = 1 + Math.floor(rand() * q), x = tour[q]; tour[q] = tour[r]; tour[r] = x; }
        index(0); repair(); cur = total(); keep.set(tour);
        if (cur < best - EPS) { best = cur; bestTour.set(tour); }
        continue;
      }
      // Shake one neighbourhood: cut the route near a few stops that are close together and swap the pieces, twice.
      const a = Math.floor(rand() * n);
      for (let r = 0; r < SHAKES; r++) {
        const cuts = [pos[a]];
        for (let g = 0; g < 12 && cuts.length < 3; g++) {
          const b = outN[a * K + Math.floor(rand() * K)], q = pos[rand() < 0.5 ? b : outN[b * K + Math.floor(rand() * K)]];
          if (!cuts.includes(q)) cuts.push(q);
        }
        if (cuts.length < 3) continue;
        const [s, m, e] = cuts.sort((x, y) => x - y);
        for (const q of [s, s + 1, m, m + 1, e, e + 1]) push(tour[q]);
        swapParts(s + 1, m, e);
      }
      descend();
      let c = F[n];
      if (hasWindows && (small || c < cur + 600)) { c = total(); if (small ? it % 3 === 0 : c > cur - EPS && c < cur + 600 && it % 5 === 0) { repair(); c = total(); } }
      // Early on, accept slightly worse routes so the search can climb out of dead ends.
      const left = Math.max(0, 1 - Math.max((Date.now() - t0) / ms, it / iters));
      if (c < cur + heat * left * -Math.log(rand() + 1e-12)) {
        cur = c; keep.set(tour);
        if (c < best - EPS) { best = c; bestTour.set(tour); }
      } else { tour.set(keep); index(0); }
    }
    return { route: Array.from(bestTour.subarray(0, n)), cost: best, iters: it };
  }

  root.Engine = { solve, routeCost, schedule, nearestNeighbour, rng };
  if (typeof module !== "undefined") module.exports = root.Engine;
})(typeof self !== "undefined" ? self : globalThis);
