// Plane geometry in metres. A ring is [[x, y], ...] without a repeated last point.
import pc from './vendor/polygon-clipping.js';

export const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
export const len = a => Math.hypot(a[0], a[1]);
export const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
export const mid = (a, b) => lerp(a, b, 0.5);

export const signedArea = r => r.reduce((s, p, i) => { const q = r[(i + 1) % r.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0) / 2;
export const open = r => (r.length > 1 && len(sub(r[0], r[r.length - 1])) < 1e-9 ? r.slice(0, -1) : r);
export const ccw = r => (signedArea(r) < 0 ? [...r].reverse() : r);

// Multipolygons are the shape polygon-clipping returns: [[outer, ...holes], ...]
export const area = mp => mp.reduce((s, poly) => s + poly.reduce((t, r, i) => t + (i ? -1 : 1) * Math.abs(signedArea(open(r))), 0), 0);
// The clipping library can trip over points a hair apart, so everything snaps to a grid:
// a tenth of a millimetre first, then coarser if it still fails.
const snap = (mp, k) => mp.map(poly => poly.map(r => r.map(([x, y]) => [Math.round(x * k) / k, Math.round(y * k) / k])));
function safely(op, shapes) {
  for (const k of [1e4, 1e3, 200]) try { const [a, ...rest] = shapes.map(s => snap(s, k)); return op(a, ...rest); } catch (e) { if (k === 200) throw e; }
}
export const clip = (a, b) => (a.length && b.length ? safely(pc.intersection, [a, b]) : []);
export const cut = (a, b) => (a.length ? (b.length ? safely(pc.difference, [a, b]) : a) : []);
export const join = (...m) => { const s = m.filter(x => x.length); return s.length ? safely(pc.union, s) : []; };
export const shape = ring => [[ring]];
export const outer = mp => mp.map(p => open(p[0]));

export function pointSegment(p, a, b) {
  const d = sub(b, a), l2 = dot(d, d);
  const t = l2 ? Math.max(0, Math.min(1, dot(sub(p, a), d) / l2)) : 0;
  return len(sub(p, lerp(a, b, t)));
}
const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
export const segmentsCross = (a, b, c, d) => cross(a, b, c) * cross(a, b, d) < 0 && cross(c, d, a) * cross(c, d, b) < 0;
export const segmentSegment = (a, b, c, d) => segmentsCross(a, b, c, d) ? 0
  : Math.min(pointSegment(a, c, d), pointSegment(b, c, d), pointSegment(c, a, b), pointSegment(d, a, b));

export function inside(p, r) {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++)
    if ((r[i][1] > p[1]) !== (r[j][1] > p[1]) && p[0] < (r[j][0] - r[i][0]) * (p[1] - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) c = !c;
  return c;
}
export const edgesOf = r => r.map((p, i) => [p, r[(i + 1) % r.length]]);

// Shortest distance between a ring and a list of segments.
export const ringSegments = (r, segs) => segs.length
  ? Math.min(...edgesOf(r).flatMap(([a, b]) => segs.map(([c, d]) => segmentSegment(a, b, c, d)))) : Infinity;
export function ringRing(a, b) {
  if (inside(a[0], b) || inside(b[0], a)) return 0;
  return ringSegments(a, edgesOf(b));
}
// Furthest any corner of ring a is from ring b.
export const reach = (a, b) => Math.max(...a.map(p => (inside(p, b) ? 0 : Math.min(...edgesOf(b).map(([c, d]) => pointSegment(p, c, d))))));

export function rect({ x, y, w, d, angle = 0 }) {
  const t = angle * Math.PI / 180, c = Math.cos(t), s = Math.sin(t);
  return [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]].map(([u, v]) => [x + u * c - v * s, y + u * s + v * c]);
}
// Midpoint along a chain of segments.
export function chainMid(segs) {
  const total = segs.reduce((s, [a, b]) => s + len(sub(b, a)), 0);
  let left = total / 2;
  for (const [a, b] of segs) { const l = len(sub(b, a)); if (left <= l) return lerp(a, b, l ? left / l : 0); left -= l; }
  return segs[0][0];
}
// Width of a ring along the horizontal line at height y.
export function widthAt(r, y) {
  const xs = edgesOf(r).filter(([a, b]) => (a[1] > y) !== (b[1] > y)).map(([a, b]) => a[0] + (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1])).sort((p, q) => p - q);
  return xs.length < 2 ? 0 : xs[xs.length - 1] - xs[0];
}
