// Turns a parts list into flows: which delivery method each part uses, how long a
// trailer feeds the line, and when its delivery windows fall. Times are in hours.

export const METHODS = {
  JIS: 'Just in sequence',
  JIT: 'Just in time',
  WOW: 'Warehouse on wheels',
  MIX: 'Metered mixed load',
};

export const DEFAULTS = {
  rate: 45,            // vehicles an hour while the line runs
  runHours: 20,        // line hours a day
  uptime: 0.93,        // share of planned hours the line actually runs
  lineCap: 3,          // most hours of any part allowed beside the line
  sequenceAt: 8,       // this many variants or more makes a part worth sequencing
  sequenceReach: 4,    // longest drive that still allows sequencing, hours
  wowMax: 30,          // longest a single-part trailer may feed the line
  mixTarget: 8,        // hours a mixed trailer should cover
  bufferZ: 2.5,        // how many standard deviations of lateness to hold as buffer
  badLoads: 0.01,      // share of loads that hit a serious delay
  badDelay: 5,         // how late those are, hours
  spots: 60, doors: 16, drivers: 4, crew: 8, gates: 2,
  checkIn: 5, hook: 5, speed: 10, unload: 35, // minutes, minutes, mph, minutes a full trailer
  level: true, live: false, policy: 'metered',
};

const NUM = ['perVehicle', 'packQty', 'packsPerTrailer', 'variants', 'transit', 'late', 'orderMultiple'];
export const COLUMNS = ['name', ...NUM, 'canSequence', 'method'];
export const LABELS = {
  name: 'Part', perVehicle: 'Pieces per vehicle', packQty: 'Pieces per container', packsPerTrailer: 'Containers per trailer',
  variants: 'Variants', transit: 'Drive time (h)', late: 'Lateness spread (h)', orderMultiple: 'Order multiple (containers)',
  canSequence: 'Supplier can sequence', method: 'Method',
};

export function checkParts(parts) {
  const bad = [];
  parts.forEach((p, i) => {
    const row = `Row ${i + 1}${p.name ? ` (${p.name})` : ''}`;
    if (!p.name) bad.push(`${row}: needs a name.`);
    for (const k of NUM) if (!Number.isFinite(p[k]) || p[k] < 0) bad.push(`${row}: ${LABELS[k]} must be a number, 0 or more.`);
    for (const k of ['perVehicle', 'packQty', 'packsPerTrailer']) if (p[k] === 0) bad.push(`${row}: ${LABELS[k]} can't be 0.`);
    if (p.method && p.method !== 'auto' && !METHODS[p.method]) bad.push(`${row}: method must be auto, JIS, JIT, WOW or MIX.`);
  });
  if (!parts.length) bad.push('Add at least one part.');
  return bad;
}

export const coverOf = (p, rate) => p.packQty * p.packsPerTrailer / (p.perVehicle * rate);
const h = x => x < 10 ? x.toFixed(1) : Math.round(x).toString();

export function chooseMethod(p, s) {
  const cover = coverOf(p, s.rate);
  if (p.method && p.method !== 'auto') return { method: p.method, cover, why: 'You set this one.' };
  const many = p.variants >= s.sequenceAt;
  if (many && p.canSequence && p.transit <= s.sequenceReach)
    return { method: 'JIS', cover, why: `${p.variants} variants won't fit beside the line, and the supplier is ${h(p.transit)} h away and can load in build order.` };
  const note = many ? (p.canSequence ? ` Too far to sequence at ${h(p.transit)} h.` : ` ${p.variants} variants, but the supplier can't sequence.`) : '';
  if (cover <= s.lineCap) return { method: 'JIT', cover, why: `A full trailer lasts ${h(cover)} h, so it can go straight to the line.${note}` };
  if (cover <= s.wowMax) return { method: 'WOW', cover, why: `A full trailer lasts ${h(cover)} h, too much to unload at once. The trailer is the storage.${note}` };
  return { method: 'MIX', cover, why: `A full trailer would sit for ${h(cover)} h. Share one with other slow parts.${note}` };
}

// Largest cover that still fits one trailer once every part is rounded up to its order multiple.
export function mixedLoad(parts, rate) {
  const packs = T => parts.map(p => {
    const m = Math.max(1, p.orderMultiple);
    return Math.ceil(T * rate * p.perVehicle / p.packQty / m - 1e-9) * m;
  });
  const fill = T => packs(T).reduce((a, n, i) => a + n / parts[i].packsPerTrailer, 0);
  let lo = 0, hi = 1 / parts.reduce((a, p) => a + 1 / coverOf(p, rate), 0);
  if (fill(hi) <= 1) lo = hi;
  for (let i = 0; i < 40 && lo < hi; i++) { const m = (lo + hi) / 2; if (fill(m) <= 1) lo = m; else hi = m; }
  return { cover: lo, packs: packs(lo), fill: fill(lo) };
}

export function makeFlows(parts, s) {
  const rows = parts.map(p => ({ p, ...chooseMethod(p, s) }));
  const flows = rows.filter(r => r.method !== 'MIX').map(r => flow(r.p.name, r.method, [r.p], r.cover, r.p.transit, r.p.late, s));
  // Group slow parts that come from similar distances until a shared trailer is used up fast enough.
  const slow = rows.filter(r => r.method === 'MIX').sort((a, b) => a.p.transit - b.p.transit);
  let group = [], n = 0;
  const close = () => {
    if (!group.length) return;
    const load = mixedLoad(group, s.rate);
    const f = flow(`Mixed load ${String.fromCharCode(65 + n++)}`, 'MIX', group, load.cover,
      Math.max(...group.map(p => p.transit)), Math.max(...group.map(p => p.late)), s);
    f.packs = load.packs; f.fill = load.fill;
    if (!(f.cover > 0)) f.problem = 'One order multiple of each part does not fit on a trailer.';
    flows.push(f); group = [];
  };
  for (const r of slow) {
    group.push(r.p);
    if (mixedLoad(group, s.rate).cover <= s.mixTarget) close();
  }
  close();
  flows.forEach((f, i) => { f.id = i; });
  setWindows(flows, s);
  return { rows, flows };
}

function flow(name, method, parts, cover, transit, late, s) {
  // Slow parts are small, so a mixed load comes off in one go. Everything else unloads in
  // batches that take up at most half the space allowed beside the line.
  const mix = method === 'MIX';
  const cap = mix ? cover * 1.5 : method === 'JIS' ? Math.min(2, s.lineCap) : s.lineCap;
  const batch = mix ? cover : Math.min(cover, cap / 2);
  return {
    name, method, parts, cover, transit, late, cap,
    batch,
    live: s.live && batch >= cover - 1e-9,         // a driver only waits if the trailer empties in one go
    buffer: s.bufferZ * late + handlingHours(s), // planned to arrive this long before it is needed
    perDay: s.runHours * s.uptime / cover,
  };
}

// Spread planned arrivals over the day. Flows are placed one at a time, busiest hour first
// avoided, which is a greedy version of production levelling (heijunka).
export function setWindows(flows, s) {
  const H = s.runHours, bins = new Float64Array(Math.ceil(H * 2));
  const add = (f, phase, sign, out) => {
    const w = Math.max(f.cover, 0.05);
    for (let t = phase; t < H; t += w) out[Math.min(out.length - 1, Math.floor(t * 2))] += sign;
  };
  const order = [...flows].sort((a, b) => b.cover - a.cover);
  for (const f of flows) f.phase = 0;
  if (s.level) for (const f of order) {
    let best = Infinity;
    for (let k = 0; k < 24; k++) {
      const phase = f.cover * k / 24, trial = Float64Array.from(bins);
      add(f, phase, 1, trial);
      const cost = trial.reduce((a, x) => a + x * x, 0);
      if (cost < best - 1e-9) { best = cost; f.phase = phase; }
    }
    add(f, f.phase, 1, bins);
  } else for (const f of flows) add(f, 0, 1, bins);
  return bins;
}

export function windowsPerHour(flows, s) {
  const out = new Array(Math.ceil(s.runHours)).fill(0);
  for (const f of flows) for (let t = f.phase; t < s.runHours; t += Math.max(f.cover, 0.05)) out[Math.floor(t)]++;
  return out;
}

// Quick formula answers, shown next to the simulation so a reader can see where they part ways.
export function byFormula(flows, s) {
  let doors = 0, dwell = 0, trailers = 0;
  for (const f of flows) {
    const perHour = s.runHours * s.uptime / f.cover / 24;
    const hold = Math.max(f.cover - f.batch, 0) * 24 / (s.runHours * s.uptime) + (s.unload * f.batch / f.cover + s.hook * 2) / 60;
    doors += perHour * hold; trailers += perHour * 24;
    dwell += perHour * f.buffer;                    // Little's law: average trailers = arrivals x time
  }
  const Lq = trailers / 24;
  return { trailersPerDay: trailers, doors, loadedInYard: dwell, spots: Math.ceil(dwell + 2.33 * Math.sqrt(dwell) + Lq) };
}

export function erlangC(c, load) {
  if (load >= c) return 1;
  let b = 1;
  for (let k = 1; k <= c; k++) b = load * b / (k + load * b);
  return b / (1 - load / c * (1 - b));
}

// Gate, two moves and a full unload, with half as much again for a slow one.
export const handlingHours = s => (s.checkIn + 2 * s.hook + s.unload) * 1.5 / 60;
