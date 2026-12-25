// Turns raw City shapes into what the bylaw talks about: front, rear and side lot
// lines, lot depth and frontage, front and rear yards. Everything is then measured
// in a frame where the front lot line sits at the bottom and y runs to the rear.
import * as g from './geometry.js';

const STREET = /^(Local|Collector|Major Arterial|Minor Arterial|Expressway|Other|Pending)$/;
const LANE = /^Laneway$/;

function rayHit(p, dir, max, line) {
  const q = [p[0] + dir[0] * max, p[1] + dir[1] * max];
  let best = Infinity;
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1], line[i]];
    const d = (q[0] - p[0]) * (b[1] - a[1]) - (q[1] - p[1]) * (b[0] - a[0]);
    if (Math.abs(d) < 1e-12) continue;
    const t = ((a[0] - p[0]) * (b[1] - a[1]) - (a[1] - p[1]) * (b[0] - a[0])) / d;
    const u = ((a[0] - p[0]) * (q[1] - p[1]) - (a[1] - p[1]) * (q[0] - p[0])) / d;
    if (t >= 0 && t <= 1 && u >= 0 && u <= 1) best = Math.min(best, t * max);
  }
  return best;
}

// What is on the other side of a lot line? 'lot', 'street', 'lane' or 'unknown'.
function abuts([a, b], neighbours, lines) {
  const l = g.len(g.sub(b, a)), out = [(b[1] - a[1]) / l, -(b[0] - a[0]) / l];
  const votes = [0.2, 0.5, 0.8].map(t => { const p = g.lerp(a, b, t); return [p[0] + out[0] * 0.5, p[1] + out[1] * 0.5]; });
  if (votes.filter(p => neighbours.some(n => g.inside(p, n))).length >= 2) return { kind: 'lot' };
  const m = g.mid(a, b);
  const near = lines.map(c => ({ c, d: rayHit(m, out, 40, c.path) })).filter(x => x.d < Infinity).sort((p, q) => p.d - q.d)[0];
  if (!near) return { kind: 'unknown' };
  return { kind: LANE.test(near.c.type) ? 'lane' : 'street', name: near.c.name, d: near.d };
}

export function buildSite(raw, choice = {}) {
  const world = g.ccw(g.open(raw.lot));
  const lines = raw.lines.filter(l => STREET.test(l.type) || LANE.test(l.type));
  const edges = g.edgesOf(world).filter(([a, b]) => g.len(g.sub(b, a)) > 0.02).map(e => ({ seg: e, ...abuts(e, raw.neighbours, lines) }));
  const streets = edges.map((e, i) => ({ ...e, i })).filter(e => e.kind === 'street');
  const problems = [];
  if (!streets.length) return { problems: ['no-street'], edges };

  // Front lot line: the one on the address street, unless someone picked another.
  let front = choice.front != null && edges[choice.front]?.kind === 'street' ? edges[choice.front] : null;
  if (!front) {
    const same = streets.filter(e => raw.street && e.name === raw.street);
    front = (same.length ? same : streets).reduce((p, q) => (g.len(g.sub(...q.seg)) > g.len(g.sub(...p.seg)) ? q : p));
    front = edges[front.i];
  }
  const unit = ([a, b]) => { const d = g.sub(b, a), l = g.len(d); return [d[0] / l, d[1] / l]; };
  const turn = (e, f) => Math.acos(Math.max(-1, Math.min(1, g.dot(unit(e.seg), unit(f.seg))))) * 180 / Math.PI;
  const grow = (seed, ok) => {
    const n = edges.length, set = new Set([edges.indexOf(seed)]);
    for (const step of [1, -1]) for (let i = edges.indexOf(seed), k = 0; k < n; k++) {
      const j = (i + step + n) % n;
      if (set.has(j) || !ok(edges[j])) break;
      set.add(j); i = j;
    }
    return set;
  };
  const fronts = grow(front, e => e.kind === 'street' && e.name === front.name && turn(e, front) < 60);

  // Rear lot line: the furthest line opposite the front, with any line joining it at under 45 degrees.
  const inward = (([x, y]) => [-y, x])(unit(front.seg));
  const depthOf = e => g.dot(g.sub(g.mid(...e.seg), g.mid(...front.seg)), inward);
  const facing = edges.filter((e, i) => !fronts.has(i) && g.dot(unit(e.seg), unit(front.seg)) < -0.5);
  let rears = new Set();
  if (facing.length) {
    const far = Math.max(...facing.map(depthOf));
    const seed = facing.filter(e => depthOf(e) > far - 1).reduce((p, q) => (g.len(g.sub(...q.seg)) > g.len(g.sub(...p.seg)) ? q : p));
    rears = grow(seed, e => !fronts.has(edges.indexOf(e)) && turn(e, seed) < 45);
  } else problems.push('no-rear');

  edges.forEach((e, i) => { e.role = fronts.has(i) ? 'front' : rears.has(i) ? 'rear' : 'side'; });
  const chain = set => { // in walking order, starting where the previous edge is not in the set
    const n = edges.length, start = [...set].find(i => !set.has((i - 1 + n) % n)) ?? 0;
    return Array.from({ length: set.size }, (_, k) => edges[(start + k) % n].seg);
  };
  const o = g.chainMid(chain(fronts));
  const r = rears.size ? g.chainMid(chain(rears)) : [o[0] + inward[0], o[1] + inward[1]];
  const vy = (d => { const l = g.len(d); return [d[0] / l, d[1] / l]; })(g.sub(r, o)), vx = [vy[1], -vy[0]];
  const to = p => { const d = g.sub(p, o); return [g.dot(d, vx), g.dot(d, vy)]; };
  const back = p => [o[0] + p[0] * vx[0] + p[1] * vy[0], o[1] + p[0] * vx[1] + p[1] * vy[1]];

  const lot = world.map(to);
  edges.forEach(e => { e.seg = e.seg.map(to); });
  const lotShape = g.shape(lot), lotArea = g.area(lotShape);

  // Buildings: keep the part on this lot, drop slivers of the neighbours'.
  const buildings = raw.buildings.map(b => {
    const ring = g.open(b.ring).map(to), whole = g.area(g.shape(ring)), on = g.clip(g.shape(ring), lotShape), a = g.area(on);
    return { id: b.id, type: b.type, height: b.height, shape: on, area: a, share: a / whole };
  }).filter(b => b.area > 2 && (b.share > 0.12 || (b.type === 'Building Outline' && b.area > 20))).sort((p, q) => q.area - p.area);
  const house = buildings.find(b => b.type === 'Building Outline' && b.area > 20) ?? null;
  if (!house) problems.push('no-house');
  if (buildings.some(b => b !== house && b.type === 'Building Outline' && b.area > 60)) problems.push('two-houses');
  const others = buildings.filter(b => b !== house && (b.type !== 'Building Outline' || b.area > 2));

  const at = y => g.widthAt(lot, y);
  const depth = rears.size ? g.len(g.sub(r, o)) : null;
  const deepest = (depth ?? 12) / 2;
  const widths = [3, 4.5, 6, 7.5, 9].map(y => at(Math.min(y, deepest))).filter(w => w > 0);
  const site = {
    problems, edges, lot, lotShape, area: lotArea, depth, house, others, to, back,
    frontage: at(Math.min(6, deepest)), frontageRange: [Math.min(...widths), Math.max(...widths)],
    frontStreet: front.name, front: edges.indexOf(front),
    laneEdges: edges.filter(e => e.kind === 'lane'),
    lanes: lines.filter(l => LANE.test(l.type)).map(l => l.path.map(to)),
    corner: edges.some(e => e.role === 'side' && e.kind === 'street' && g.len(g.sub(...e.seg)) > 3),
    through: edges.some(e => e.role === 'rear' && e.kind === 'street'),
    neighbours: raw.neighbours.map(n => n.map(to)),
    around: raw.buildings.map(b => g.open(b.ring).map(to)),
    streetLines: lines.map(l => ({ ...l, path: l.path.map(to) })),
  };
  if (house) {
    Object.assign(site, yards(site));
    const long = g.edgesOf(site.houseRing).reduce((p, q) => (g.len(g.sub(...q)) > g.len(g.sub(...p)) ? q : p)), d = g.sub(long[1], long[0]);
    const deg = Math.atan2(d[1], d[0]) * 180 / Math.PI;
    site.houseAngle = Math.round((((deg + 45) % 90 + 90) % 90 - 45) * 10) / 10; // the house's lean from the lot, within 45 degrees
  }
  return site;
}

// Rear yard: behind every rear main wall, and across the full width of the lot from
// where the rear wall meets the side walls. Front yard is the mirror image.
function yards(site) {
  const rings = g.outer(site.house.shape), pts = rings.flat(), F = 1e3;
  const minX = Math.min(...pts.map(p => p[0])), maxX = Math.max(...pts.map(p => p[0]));
  const side = dir => {
    const quads = rings.flatMap(r => g.edgesOf(r)).filter(([a, b]) => Math.abs(a[0] - b[0]) > 1e-6)
      .map(([a, b]) => g.shape([a, b, [b[0], -dir * F], [a[0], -dir * F]]));
    const corner = x => { const near = pts.filter(p => Math.abs(p[0] - x) < 0.6).map(p => p[1]); return dir > 0 ? Math.max(...near) : Math.min(...near); };
    const box = (x0, x1, y) => g.shape([[x0, y], [x1, y], [x1, -dir * F], [x0, -dir * F]]);
    return g.cut(site.lotShape, g.join(site.house.shape, ...quads, box(-F, minX, corner(minX)), box(maxX, F, corner(maxX))));
  };
  const rearYard = side(1), frontYard = side(-1);
  return { rearYard, frontYard, rearYardArea: g.area(rearYard), houseRing: rings[0], touching: site.house.share < 0.9 };
}
