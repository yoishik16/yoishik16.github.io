// Event-by-event yard simulation. One clock for the day and one for the line: the line clock
// only moves while the line runs, so a stoppage holds every later delivery back, as it would
// in a pull system. Times are in hours.
import { rng, Heap } from './rng.js';
import { makeLayout } from './layout.js';

const RESCUE = 0.5; // hours of parts left when the dock supervisor steps in

export function simulate(flows, s, { seed = 1, days = 10, warm = 2, log = false } = {}) {
  const L = makeLayout(s.spots, s.doors);
  const metered = s.policy === 'metered';
  const R = { line: rng(seed * 7 + 1), move: rng(seed * 7 + 2), dock: rng(seed * 7 + 3) };
  const clock = new Heap(), lineQ = new Heap();
  const end = (days + warm) * 24, start = warm * 24;
  let t = 0, run = 0, shiftOn = true, broken = false, nextId = 1;
  const starved = new Set(), events = [];
  const say = (ev, tr, place = '') => { if (log) events.push({ t, id: tr.id, flow: tr.f.id, ev, place }); };
  const at = (when, fn) => clock.push(when, fn);
  const atRun = (when, fn) => lineQ.push(when, fn);

  const F = flows.map(f => {
    const q = f.batch;
    return { ...f, r: rng(seed * 1009 + f.id + 17), delivered: 0, docked: 0, seen: -1, trigger: f.cap - q + 0.75, yard: [], stop: 0, stops: 0, in: 0, dwell: [] };
  });
  const spotUse = new Array(L.spots.length).fill(null), doorUse = new Array(s.doors).fill(null);
  let freeSpots = s.spots, freeDoors = s.doors, gateFree = s.gates, driversFree = s.drivers, crewFree = s.crew;
  const gateQ = [], outside = [], moves = [], work = [], stuck = [], empties = [];
  let owed = 0, waits = 0;

  // Time-weighted statistics
  const S = { spotHours: new Float64Array(s.spots + 1), loaded: 0, empty: 0, door: 0, driver: 0, crew: 0, lineDown: 0, runHours: 0, moves: 0, swaps: 0, turns: 0, arrivals: 0, held: 0, heldHours: 0, detention: [], loadedCount: 0, left: 0, yardTime: 0, yardN: 0 };
  let loadedNow = 0, emptyNow = 0;
  const pass = to => {
    const a = Math.max(t, start), b = Math.min(to, end);
    if (b > a) {
      const d = b - a;
      S.spotHours[s.spots - freeSpots] += d; S.loaded += loadedNow * d; S.empty += emptyNow * d;
      S.door += (s.doors - freeDoors) * d; S.driver += (s.drivers - driversFree) * d; S.crew += (s.crew - crewFree) * d;
      if (starved.size && shiftOn && !broken) { S.lineDown += d; for (const f of starved) f.stop += d; }
      if (lineOn()) S.runHours += d;
    }
    if (lineOn()) run += to - t;
    t = to;
  };
  const lineOn = () => shiftOn && !broken && !starved.size;

  const takeSpot = (tr, kind) => {
    // Fast trailers park closest to the doors, slow ones start further back, empties go to the far end.
    const n = spotUse.length;
    let i = -1;
    if (kind === 'empty') { for (i = n - 1; spotUse[i]; i--); }
    else {
      const from = tr.f.cover > tr.f.cap ? Math.floor(n * 0.35) : 0;
      for (let k = 0; k < n; k++) { const j = (from + k) % n; if (!spotUse[j]) { i = j; break; } }
    }
    spotUse[i] = tr; freeSpots--; tr.spot = i;
    if (kind === 'empty') emptyNow++; else loadedNow++;
  };
  const leaveSpot = (tr, kind) => { spotUse[tr.spot] = null; freeSpots++; if (kind === 'empty') emptyNow--; else loadedNow--; };

  const arrive = f => {
    const tr = { id: nextId++, f, left: f.cover, came: t };
    if (t >= start) { S.arrivals++; f.in++; }
    say('arrived', tr);
    gateQ.push(tr); gate();
  };
  const gate = () => {
    while (gateFree && gateQ.length) {
      const tr = gateQ.shift(); gateFree--;
      at(t + s.checkIn / 60 * R.move.tri(0.6, 1, 1.8), () => { gateFree++; say('checked in', tr); tr.ready = t; outside.push(tr); gate(); dispatch(); });
    }
  };
  const need = f => f.delivered + f.docked - run;   // hours until this flow runs out, counting what is at the dock

  const dispatch = () => {
    // 1. Trailers past the gate take a spot, or wait outside if the yard is full.
    for (let i = 0; i < outside.length;) {
      const tr = outside[i];
      const hot = metered && freeDoors && !tr.f.yard.length && need(tr.f) <= tr.f.trigger;
      if (hot) { outside.splice(i, 1); held(tr); sendDoor(tr, true); continue; }
      if (freeSpots) {
        outside.splice(i, 1); held(tr); takeSpot(tr, 'loaded'); tr.parked = t; tr.f.yard.push(tr); say('parked', tr, 'S' + (tr.spot + 1));
        if (!tr.f.live) takeEmpty();
        continue;
      }
      i++;
    }
    // 2. Fill free doors.
    while (freeDoors) {
      let pick = null;
      if (metered) {
        let low = Infinity;
        for (const f of F) if (f.yard.length) { const n = need(f); if (n <= f.trigger + 1e-9 && n < low) { low = n; pick = f.yard[0]; } }
      } else for (const f of F) if (f.yard.length && (s.policy === 'push' || f.docked <= 1e-9) && (!pick || f.yard[0].parked < pick.parked)) pick = f.yard[0];
      if (!pick) break;
      pick.f.yard.shift(); sendDoor(pick, false);
    }
    // Dock rescue: a part is about to run out, its trailer is here and every door is taken. Swap the
    // urgent trailer with an empty that has nowhere to go, or with the loaded one needed least.
    if (!freeDoors) for (const f of F) if (f.docked <= 1e-9 && need(f) <= RESCUE + 1e-9) {
      const o = outside.findIndex(x => x.f === f), parked = f.yard.length > 0;
      if (!parked && o < 0) continue;
      let out = stuck.length ? stuck.shift() : null;
      const bare = !!out;
      if (!bare) {
        for (const tr of doorUse) if (tr && tr.idle && (!out || need(tr.f) > need(out.f))) out = tr;
        if (!out || need(out.f) < 1 || (!parked && !freeSpots)) continue;
      }
      const hot = parked ? f.yard.shift() : outside.splice(o, 1)[0];
      if (parked) leaveSpot(hot, 'loaded'); else held(hot);
      hot.door = out.door; doorUse[out.door] = hot; f.docked += hot.left; watch(f);
      if (t >= start) S.swaps++;
      if (!bare) { out.idle = 0; out.f.docked -= out.left; watch(out.f); }
      if (bare && !parked) at(t + 0.3, () => { if (t >= start) S.turns++; S.left++; say('left', out); dock(hot); dispatch(); }); // its driver takes the empty away
      else { takeSpot(out, bare ? 'empty' : 'loaded'); moves.unshift({ tr: hot, swap: out, bare }); if (!parked && !f.live) takeEmpty(); }
    }
    // 3. Empties still on a door need somewhere to go.
    while (stuck.length && freeSpots) { const tr = stuck.shift(); takeSpot(tr, 'empty'); moves.push({ tr, pull: true }); }
    // 4. Yard drivers. Feeding the line comes before tidying up, unless doors are all taken.
    while (driversFree && moves.length) {
      let k = 0;
      if (metered) { let low = Infinity; moves.forEach((m, i) => { const n = m.swap ? -2e3 : m.pull ? (freeDoors ? 1e6 : -1e3) : m.tr.f.delivered - run; if (n < low) { low = n; k = i; } }); }
      const m = moves.splice(k, 1)[0]; driversFree--;
      if (t >= start) S.moves++;
      const dist = L.spots[(m.swap || m.tr).spot].dist;
      const time = (m.swap ? 2 : 1) * (s.hook + 2 * dist / (s.speed * 88)) / 60 * R.move.tri(0.7, 0.95, 1.5);
      at(t + time, () => {
        driversFree++;
        if (m.pull) { clearDoor(m.tr); empties.push(m.tr); say('empty parked', m.tr, 'S' + (m.tr.spot + 1)); if (owed) { owed--; at(t + 1.5, takeEmpty); } }
        else { if (m.bare) { if (t >= start) S.turns++; empties.push(m.swap); say('empty parked', m.swap, 'S' + (m.swap.spot + 1)); if (owed) { owed--; at(t + 1.5, takeEmpty); } } else if (m.swap) { m.swap.parked = t; m.swap.f.yard.unshift(m.swap); say('swapped out', m.swap, 'S' + (m.swap.spot + 1)); } else leaveSpot(m.tr, 'loaded'); if (!m.tr.seen) m.tr.f.dwell.push(t >= start ? t - m.tr.came : NaN); dock(m.tr); }
        dispatch();
      });
    }
    // 5. Unloading crews.
    while (crewFree && work.length) {
      let k = 0;
      if (metered) { let low = Infinity; work.forEach((w, i) => { const n = w.f.delivered - run; if (n < low) { low = n; k = i; } }); }
      const tr = work.splice(k, 1)[0], f = tr.f, q = Math.min(f.batch, tr.left);
      crewFree--;
      const time = Math.max(s.unload * q / f.cover, 4) / 60 * R.dock.tri(0.75, 0.95, 1.5);
      at(t + time, () => {
        crewFree++; f.delivered += q; f.docked -= q; tr.left -= q;
        if (starved.delete(f)) say('line restarted', tr);
        watch(f);
        if (tr.left > 1e-9) nextBatch(tr); else finish(tr);
        dispatch();
      });
    }
  };
  const held = tr => { const w = t - tr.ready; if (w > 1e-9 && tr.came >= start) { S.held++; S.heldHours += w; } };
  const sendDoor = (tr, direct) => {
    const d = doorUse.indexOf(null); doorUse[d] = tr; freeDoors--; tr.door = d; tr.f.docked += tr.left; watch(tr.f);
    if (direct || tr.f.live) {                       // the delivering driver backs in
      if (!direct) leaveSpot(tr, 'loaded');
      at(t + 6 / 60, () => { tr.f.dwell.push(tr.came >= start ? t - tr.came : NaN); dock(tr); if (!tr.f.live) takeEmpty(); dispatch(); });
    } else moves.push({ tr, pull: false });
  };
  const dock = tr => { tr.seen = true; say('docked', tr, 'D' + (tr.door + 1)); nextBatch(tr); };
  const nextBatch = tr => {
    const f = tr.f, q = Math.min(f.batch, tr.left), when = f.delivered + q - f.cap; // wait until it fits beside the line
    if (run >= when - 1e-9) work.push(tr);
    else { const token = tr.idle = ++waits; atRun(when, () => { if (tr.idle === token) { tr.idle = 0; work.push(tr); dispatch(); } }); }
  };
  const finish = tr => {
    say('emptied', tr, 'D' + (tr.door + 1));
    if (tr.f.live) { clearDoor(tr); if (tr.came >= start) S.detention.push(t - tr.came); say('left', tr); S.left++; } else stuck.push(tr);
  };
  const clearDoor = tr => { doorUse[tr.door] = null; freeDoors++; if (t >= start) S.turns++; };
  const takeEmpty = () => {
    const tr = empties.shift();
    if (!tr) { owed++; return; }
    at(t + 0.15, () => { leaveSpot(tr, 'empty'); say('left', tr); S.left++; dispatch(); });
  };
  const watch = f => {
    const a = f.delivered;
    atRun(a, () => { if (f.delivered === a && !starved.has(f)) { starved.add(f); if (t >= start) f.stops++; if (log) events.push({ t, id: 0, flow: f.id, ev: 'line stopped', place: '' }); } });
    atRun(f.delivered + f.docked - f.trigger, dispatch);
    atRun(f.delivered + f.docked - RESCUE, dispatch);
  };

  // Each flow starts with enough beside the line to reach its first planned window.
  for (const f of F) {
    f.delivered = f.buffer + f.phase;
    watch(f);
    const order = n => {
      const due = f.phase + n * f.cover;             // planned arrival on the line clock
      const go = () => {
        const early = Math.max(0, f.transit - due);
        const slip = f.late * Math.max(-2, Math.min(4, f.r.normal())) + (f.r.u() < s.badLoads ? s.badDelay : 0);
        at(Math.max(t, t + f.transit - early + slip), () => { arrive(f); });
        order(n + 1);
      };
      if (due - f.transit <= 0) lineQ.push(0, go); else atRun(due - f.transit, go);
    };
    order(0);
  }
  if (s.runHours < 24) for (let d = 0; d < days + warm; d++) {
    at(d * 24 + s.runHours, () => { shiftOn = false; });
    at((d + 1) * 24, () => { shiftOn = true; });
  }
  if (s.uptime < 1) {
    const fix = 0.3, gap = fix * s.uptime / (1 - s.uptime);
    const next = () => atRun(run + R.line.exp(gap), () => { broken = true; at(t + R.line.exp(fix), () => { broken = false; next(); dispatch(); }); });
    next();
  }

  let guard = 0;
  for (;;) {
    if (++guard > 5e6) throw new Error('The simulation did not settle. Check the parts list for very small trailers.');
    const c = clock.peek(), q = lineOn() ? lineQ.peek() : null;
    const tq = q ? t + Math.max(0, q.key - run) : Infinity, tc = c ? c.key : Infinity;
    if (Math.min(tq, tc) >= end) { pass(end); break; }
    if (tq <= tc) { pass(tq); run = Math.max(run, q.key); lineQ.pop().val(); }
    else { pass(tc); clock.pop().val(); }
  }

  const span = days * 24, dwell = F.flatMap(f => f.dwell.filter(Number.isFinite)).sort((a, b) => a - b);
  const inside = spotUse.filter(Boolean).length;
  return {
    stopMin: S.lineDown * 60 / days, stops: F.reduce((a, f) => a + f.stops, 0) / days,
    perDay: S.arrivals / days, turns: S.turns / days / s.doors, moves: S.moves / days, swaps: S.swaps / days,
    loaded: S.loaded / span, empty: S.empty / span, spotHours: S.spotHours,
    doorUse: S.door / span / s.doors, driverUse: S.driver / span / s.drivers, crewUse: S.crew / span / s.crew,
    heldPct: S.arrivals ? S.held / S.arrivals * 100 : 0, heldHours: S.heldHours / days,
    detention: S.detention.length ? S.detention.reduce((a, b) => a + b, 0) / S.detention.length : 0,
    dwell, runHours: S.runHours / days,
    flows: F.map(f => ({ id: f.id, stopMin: f.stop * 60 / days, stops: f.stops / days, perDay: f.in / days, dwell: mean(f.dwell.filter(Number.isFinite)) })),
    check: { made: nextId - 1, left: S.left, inYard: inside, gate: gateQ.length + (s.gates - gateFree) + outside.length, doors: doorUse.filter(Boolean).length, run, delivered: F.map(f => f.delivered) },
    events, layout: L,
  };
}

const mean = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0;
export const quantile = (a, q) => a.length ? a[Math.min(a.length - 1, Math.floor(q * a.length))] : 0;

const T95 = [0, 12.71, 4.30, 3.18, 2.78, 2.57, 2.45, 2.36, 2.31, 2.26, 2.23, 2.2, 2.18, 2.16, 2.14, 2.13, 2.12, 2.11, 2.1, 2.09, 2.09];
export function spread(xs) {
  const m = mean(xs), n = xs.length;
  const sd = n > 1 ? Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / (n - 1)) : 0;
  return { mean: m, half: (T95[n - 1] ?? 1.98) * sd / Math.sqrt(n) };
}

export function replicate(flows, s, { reps = 12, days = 10, seed = 1 } = {}) {
  const runs = Array.from({ length: reps }, (_, i) => simulate(flows, s, { seed: seed + i, days }));
  const hours = new Float64Array(s.spots + 1);
  for (const r of runs) r.spotHours.forEach((h, i) => { hours[i] += h; });
  const total = hours.reduce((a, b) => a + b, 0);
  const spotsAt = q => { let c = 0; for (let i = 0; i < hours.length; i++) { c += hours[i]; if (c >= q * total) return i; } return hours.length - 1; };
  const avg = k => mean(runs.map(r => r[k])), dwell = runs.flatMap(r => r.dwell).sort((a, b) => a - b);
  const out = { reps, days, stop: spread(runs.map(r => r.stopMin)), spotsUsed: { p50: spotsAt(0.5), p95: spotsAt(0.95), p99: spotsAt(0.995) }, spotShare: Array.from(hours, h => h / total), dwellMean: mean(dwell), dwell90: quantile(dwell, 0.9) };
  for (const k of ['stops', 'perDay', 'turns', 'moves', 'swaps', 'loaded', 'empty', 'doorUse', 'driverUse', 'crewUse', 'heldPct', 'heldHours', 'detention', 'runHours']) out[k] = avg(k);
  out.flows = flows.map((f, i) => ({ id: f.id, name: f.name, stopMin: mean(runs.map(r => r.flows[i].stopMin)), perDay: mean(runs.map(r => r.flows[i].perDay)), dwell: mean(runs.map(r => r.flows[i].dwell)) }));
  return out;
}

// Step 1: with a yard that is never short of anything, how early does each trailer have to be
// planned so that late suppliers alone don't stop the line? Step 2: how small can the yard get?
export function tuneBuffers(flows, s, { goal = 2, reps = 20, days = 10, onStep } = {}) {
  const big = { ...s, spots: 250, doors: flows.length + 15, drivers: 14, crew: 25, policy: 'metered' };
  let fs = flows.map(f => ({ ...f })), r, rounds = 0;
  for (; rounds < 25; rounds++) {
    r = replicate(fs, big, { reps, days, seed: 101 }); onStep?.();
    if (r.stop.mean <= goal * 0.6) break;
    const share = goal * 0.6 / fs.length;
    fs = fs.map((f, i) => r.flows[i].stopMin > share ? { ...f, buffer: f.buffer + Math.max(0.25, f.late * 0.5) } : f);
  }
  return { flows: fs, floor: r.stop.mean, big };
}

// A yard passes if, on the very same days, it stops the line at most `slack` minutes a day more
// than a yard with no limits would, and at most 1 trailer in 100 waits outside the gate.
export function findSmallest(flows0, s, { goal = 2, slack = 1, reps = 8, days = 10, onStep, tuned } = {}) {
  const { flows, big } = tuned || tuneBuffers(flows0, s, { goal, onStep });
  let tries = 0;
  const run = (x, o) => { tries++; onStep?.(); return replicate(flows, x, o); };
  const search = { reps, days, seed: 101 }, fresh = { reps: 20, days: 10, seed: 501 };
  const top = { ...big, policy: s.policy }, ideal = run(big, search), idealFresh = run(big, fresh);
  const okay = (r, base) => r.stop.mean <= base.stop.mean + slack && r.heldPct <= 1;
  let best = { ...top }, r = run(best, search);
  const out = ok => ({ ok, flows, best, result: r, ideal: idealFresh, tries });
  if (!okay(r, ideal)) { r = run(best, fresh); return out(false); }
  best.spots = Math.max(4, r.spotsUsed.p99 + 4);
  for (const k of ['doors', 'crew', 'drivers', 'spots']) {
    let lo = 1, hi = best[k];                        // smallest value that still passes, by halving
    while (lo < hi) { const m = (lo + hi) >> 1; if (okay(run({ ...best, [k]: m }, search), ideal)) hi = m; else lo = m + 1; }
    best = { ...best, [k]: hi };
  }
  // Confirm on fresh random days. If it was a lucky draw, add one of whatever helps most.
  for (let i = 0; i < 10; i++) {
    r = run(best, fresh);
    if (okay(r, idealFresh)) return out(true);
    if (r.heldPct > 1) { best = { ...best, spots: best.spots + 1 }; continue; }
    const more = ['doors', 'crew', 'drivers'].map(k => ({ k, v: run({ ...best, [k]: best[k] + 1 }, fresh).stop.mean })).sort((a, b) => a.v - b.v)[0];
    best = { ...best, [more.k]: best[more.k] + 1 };
  }
  return out(false);
}
