import { eachLine, splitLine } from './csv.js';

const DAY = 864e5;

export const toMs = v => {
  const s = (v ?? '').trim();
  if (!s) return NaN;
  const n = +s;
  if (Number.isFinite(n)) {
    if (n > 1e17) return n / 1e6; // nanoseconds
    if (n > 1e14) return n / 1e3; // microseconds, as in a GA4 export
    if (n > 1e11) return n;
    if (n > 1e8) return n * 1e3;
    return NaN;
  }
  // "2026-01-05 10:00:00" has no zone. Read it as UTC so everyone gets the same answer.
  const iso = /^\d{4}-\d\d-\d\d[ T]\d\d:\d\d(:\d\d(\.\d+)?)?$/.test(s) ? s.replace(' ', 'T') + 'Z' : s.replace(/ UTC$/, 'Z').replace(/^(\d{4}-\d\d-\d\d) /, '$1T');
  return Date.parse(iso);
};

const dictionary = () => {
  const map = new Map(), names = [];
  return { names, id: v => { let i = map.get(v); if (i === undefined) { i = names.length; map.set(v, i); names.push(v); } return i; } };
};

// Reads the rows into flat arrays sorted by person, then time, and removes exact copies.
export const load = (text, { delim, head, cols, segments = [] }) => {
  const people = dictionary(), events = dictionary();
  const segs = segments.map(i => ({ name: head[i], index: i, dict: dictionary(), v: [] }));
  const user = [], event = [], time = [], from = [], to = [];
  let rows = -1, unreadable = 0;
  eachLine(text, (line, start, end) => {
    if (++rows === 0) return;
    const c = splitLine(line, delim);
    const t = toMs(c[cols.time]), u = (c[cols.user] ?? '').trim(), e = (c[cols.event] ?? '').trim();
    if (!u || !e || !Number.isFinite(t)) { unreadable++; return; }
    user.push(people.id(u)); event.push(events.id(e)); time.push(t); from.push(start); to.push(end);
    for (const s of segs) s.v.push(s.dict.id((c[s.index] ?? '').trim() || '(blank)'));
  });
  if (!user.length) throw new Error('No row had a person, an event and a time that could be read. Check the three columns above.');

  const order = new Uint32Array(user.length).map((_, i) => i);
  order.sort((a, b) => user[a] - user[b] || time[a] - time[b] || a - b);
  const keep = [];
  const same = (a, b) => user[a] === user[b] && time[a] === time[b], row = i => text.slice(from[i], to[i]);
  let duplicates = 0;
  for (let k = 0; k < order.length;) {
    let end = k + 1;
    while (end < order.length && same(order[k], order[end])) end++;
    // Only rows with the same person and time can be copies, so only those are compared.
    const seen = end - k > 1 ? new Set() : null;
    for (; k < end; k++) {
      if (seen?.has(row(order[k]))) { duplicates++; continue; }
      seen?.add(row(order[k]));
      keep.push(order[k]);
    }
  }
  const take = (list, T) => { const out = new T(keep.length); for (let k = 0; k < keep.length; k++) out[k] = list[keep[k]]; return out; };
  return {
    user: take(user, Uint32Array), event: take(event, Uint16Array), time: take(time, Float64Array),
    people: people.names, events: events.names,
    segs: segs.map(s => ({ name: s.name, names: s.dict.names, v: take(s.v, Uint32Array) })),
    rows, unreadable, duplicates,
  };
};

export const eventList = d => {
  const out = d.events.map(name => ({ name, count: 0, people: 0, first: Infinity, last: -Infinity }));
  const lastPerson = new Int32Array(out.length).fill(-1);
  for (let i = 0; i < d.user.length; i++) {
    const k = d.event[i], e = out[k];
    e.count++;
    if (lastPerson[k] !== d.user[i]) { lastPerson[k] = d.user[i]; e.people++; } // rows are sorted by person
    if (d.time[i] < e.first) e.first = d.time[i];
    if (d.time[i] > e.last) e.last = d.time[i];
  }
  return out.sort((a, b) => b.count - a.count);
};

const median = a => {
  if (!a.length) return null;
  const s = Float64Array.from(a).sort(), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

const monday = t => { const d = Math.floor(t / DAY); return (d - (d + 3) % 7) * DAY; };
const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

// Counts how far each visit (or person) got. A step only counts if it came at or after the step before it.
// unit: 'visit' starts a new visit after `gap` quiet minutes; 'person' treats all of someone's events as one.
export const funnel = (d, { steps, unit = 'visit', gap = 30 }) => {
  if (steps.length < 2) throw new Error('A funnel needs at least two steps.');
  const at = new Int16Array(d.events.length).fill(-1);
  steps.forEach((s, i) => { const e = d.events.indexOf(s); if (e < 0) throw new Error(`No event is called "${s}".`); at[e] = i; });
  const K = steps.length, zero = () => new Array(K).fill(0);
  const total = zero(), waits = steps.map(() => []), skipped = zero();
  const weeks = new Map(), cuts = [{ name: 'Visit number', of: new Map() }, { name: 'Day of the week', of: new Map() }, ...d.segs.map(s => ({ name: s.name, of: new Map() }))];
  if (unit === 'person') cuts.splice(0, 2);
  let units = 0;
  const bump = (map, key, reach) => {
    let r = map.get(key);
    if (!r) map.set(key, r = zero());
    for (let k = 0; k < reach; k++) r[k]++;
  };

  const n = d.user.length;
  let visit = 0;
  for (let i = 0; i < n;) {
    visit = i && d.user[i - 1] === d.user[i] ? visit + 1 : 1;
    let j = i + 1;
    while (j < n && d.user[j] === d.user[i] && (unit === 'person' || d.time[j] - d.time[j - 1] <= gap * 6e4)) j++;
    units++;
    let reach = 0, prev = 0;
    const had = zero();
    // Events in the same millisecond have no order, so let each group settle before moving on.
    for (let a = i; a < j;) {
      let b = a;
      while (b < j && d.time[b] === d.time[a]) { const k = at[d.event[b]]; if (k >= 0) had[k] = 1; b++; }
      for (let moved = true; moved && reach < K;) {
        moved = false;
        for (let x = a; x < b; x++) if (at[d.event[x]] === reach) {
          if (reach) waits[reach].push((d.time[x] - prev) / 6e4);
          prev = d.time[x]; reach++; moved = true; break;
        }
      }
      a = b;
    }
    for (let k = 1; k < K; k++) if (had[k] && reach <= k) skipped[k]++;
    if (reach) {
      for (let k = 0; k < reach; k++) total[k]++;
      const t = d.time[i];
      bump(weeks, monday(t), reach);
      let c = 0;
      if (unit === 'visit') {
        bump(cuts[c++].of, visit === 1 ? 'First visit' : visit < 6 ? 'Visits 2 to 5' : 'Visit 6 or later', reach);
        bump(cuts[c++].of, WEEKDAYS[(Math.floor(t / DAY) + 3) % 7], reach);
      }
      for (const s of d.segs) bump(cuts[c++].of, s.names[s.v[i]], reach);
    }
    i = j;
  }

  let first = Infinity, last = -Infinity;
  for (const t of d.time) { if (t < first) first = t; if (t > last) last = t; }
  const fold = of => {
    const all = [...of].sort((a, b) => b[1][0] - a[1][0]);
    const top = all.slice(0, 8), rest = all.slice(8);
    if (rest.length) top.push([`${rest.length} others`, rest.reduce((s, [, r]) => s.map((x, k) => x + r[k]), zero())]);
    return top;
  };
  const rank = { 'Visit number': ['First visit', 'Visits 2 to 5', 'Visit 6 or later'], 'Day of the week': WEEKDAYS };
  return {
    steps, unit, gap, units, total, skipped, first, last,
    waits: waits.map(median),
    weeks: [...weeks].sort((a, b) => a[0] - b[0]).map(([start, r]) => ({ start, r, partial: start < first - 36e5 * 12 || start + 7 * DAY > last + 36e5 * 12 })),
    cuts: cuts.map(c => ({ name: c.name, rows: rank[c.name] ? rank[c.name].filter(k => c.of.has(k)).map(k => [k, c.of.get(k)]) : fold(c.of) })).filter(c => c.rows.length > 1),
  };
};

export const heaviest = d => {
  let best = 0, who = 0;
  for (let i = 0, s = 0; i <= d.user.length; i++) if (i === d.user.length || d.user[i] !== d.user[s]) { if (i - s > best) { best = i - s; who = d.user[s]; } s = i; }
  return { id: d.people[who], events: best, share: best / d.user.length };
};
