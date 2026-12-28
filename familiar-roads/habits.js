// Turns past routes into a "surprise" score for going from one area to the next. Same formula and weights as the
// portable model in research/habit_model.py, which was fitted on 5,512 real delivery routes.
(function (root) {
  "use strict";
  const W = { log_mean: -2.8298472941535837, log_low: -1.0704806944749914, log_count: 1.3434391229885427, log_share: 0.2427978089291423 };

  // past: [[area, area, ...], ...] in the order driven
  function learn(past) {
    const count = new Map(), total = new Map(); let moves = 0;
    for (const route of past) for (let i = 1; i < route.length; i++) {
      const a = route[i - 1], b = route[i]; if (!a || !b || a === b) continue;
      const key = JSON.stringify([a, b]);
      count.set(key, (count.get(key) || 0) + 1); total.set(a, (total.get(a) || 0) + 1); moves++;
    }
    return { moves, seen: (a, b) => count.get(JSON.stringify([a, b])) || 0, left: (a) => total.get(a) || 0 };
  }

  // names[0] is the start. lab[i] is the index into names for stop i.
  function penalties(T, n, names, lab, hist) {
    const k = names.length, members = names.map(() => []); lab.forEach((a, i) => members[a].push(i));
    const P = names.map(() => new Array(k).fill(0));
    for (let a = 0; a < k; a++) {
      const u = new Array(k).fill(-Infinity); let top = -Infinity;
      for (let b = 1; b < k; b++) {
        if (a === b) continue;
        let sum = 0, low = Infinity;
        for (const i of members[a]) for (const j of members[b]) { const t = T[i * n + j]; sum += t; if (t < low) low = t; }
        const mean = sum / (members[a].length * members[b].length), h = hist ? hist.seen(names[a], names[b]) : 0, w = hist ? hist.left(names[a]) : 0;
        u[b] = W.log_mean * Math.log(mean + 20) + W.log_low * Math.log(low + 20) + W.log_count * Math.log1p(h)
          + W.log_share * (Math.log((h + 0.05) / (w + 1)) - Math.log(0.05));
        if (u[b] > top) top = u[b];
      }
      let z = 0; for (let b = 1; b < k; b++) if (a !== b) z += Math.exp(u[b] - top);
      for (let b = 1; b < k; b++) if (a !== b) P[a][b] = top + Math.log(z) - u[b];
    }
    return P;
  }

  // No area names given: group nearby stops, about eight to a group, by repeatedly splitting the widest group in two.
  function groupByPlace(lat, lng) {
    const n = lat.length, kx = Math.cos((lat[0] || 0) * Math.PI / 180), groups = [];
    const cut = (ids) => {
      if (ids.length <= 10) { groups.push(ids); return; }
      const span = (f) => Math.max(...ids.map(f)) - Math.min(...ids.map(f)), x = (i) => lng[i] * kx, y = (i) => lat[i];
      const f = span(x) > span(y) ? x : y, s = ids.slice().sort((a, b) => f(a) - f(b));
      let at = s.length >> 1, gap = -1;                      // split at the biggest gap near the middle
      for (let q = Math.ceil(s.length * 0.3); q <= s.length * 0.7; q++) { const g = f(s[q]) - f(s[q - 1]); if (g > gap) { gap = g; at = q; } }
      cut(s.slice(0, at)); cut(s.slice(at));
    };
    if (n > 1) cut(Array.from({ length: n - 1 }, (_, i) => i + 1));
    const lab = new Array(n).fill(0); groups.forEach((g, a) => g.forEach((i) => { lab[i] = a + 1; }));
    return { names: ["*", ...groups.map((_, i) => "Group " + (i + 1))], lab };
  }

  root.Habits = { learn, penalties, groupByPlace };
  if (typeof module !== "undefined") module.exports = root.Habits;
})(typeof self !== "undefined" ? self : globalThis);
