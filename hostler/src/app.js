import { DEFAULTS, METHODS, COLUMNS, LABELS, checkParts, makeFlows, byFormula } from './plan.js';
import { readParts, partsCSV, toCSV } from './csv.js';
import { TASKS, LOADED, simTimes, balance } from './crew.js';
import { makeLayout, toDXF } from './layout.js';
import { yardView } from './yard.js';
import { H, bars, histogram, lineChart, yamazumi } from './charts.js';

const KEY = 'hostler-1', $ = id => document.getElementById(id), main = $('main');
const example = await (await fetch('data/example.json')).json();
const fresh = () => ({ parts: structuredClone(example.parts), s: { ...DEFAULTS, ...example.size }, buffers: { ...example.buffers }, tasks: structuredClone(TASKS), example: true });
let st = fresh();
try { const old = JSON.parse(localStorage.getItem(KEY)); if (old?.parts?.length && !checkParts(old.parts).length) st = { ...st, ...old, s: { ...DEFAULTS, ...old.s } }; } catch { /* start from the example */ }
let tab = 'Yard', plan, result = null, events = [], hours = 96, view = null, whatif = {}, note = '', job = 0, timer, errors = [];

const COLOR = { JIS: 'var(--jis)', JIT: 'var(--jit)', WOW: 'var(--wow)', MIX: 'var(--mix)' };
const RULES = { metered: 'Metered: dock what runs out first', fifo: 'First come, one trailer per part', push: 'First come, any free door' };
const fix = (x, d = 1) => Number(x).toLocaleString('en-US', { maximumFractionDigits: d, minimumFractionDigits: 0 });
const clock = h => `${String(Math.floor(h) % 24).padStart(2, '0')}:${String(Math.floor(h % 1 * 60 + 1e-6)).padStart(2, '0')}`;
const tag = m => H('span', { class: 'tag' }, H('i', { style: `background:${COLOR[m]}` }), METHODS[m]);

// --- background work
let worker, waiting = new Map();
function ask(kind, extra = {}, onStep) {
  worker ||= Object.assign(new Worker('src/worker.js', { type: 'module' }), { onmessage: ({ data }) => { const w = waiting.get(data.id); if (!w) return; if (data.step) return w.onStep?.(data.step); waiting.delete(data.id); data.error ? w.no(new Error(data.error)) : w.yes(data.out); } });
  const id = ++job;
  return new Promise((yes, no) => { waiting.set(id, { yes, no, onStep }); worker.postMessage({ id, kind, parts: st.parts, s: st.s, buffers: st.buffers, ...extra }); });
}
const stop = () => { worker?.terminate(); worker = null; waiting = new Map(); };

function replan() {
  errors = checkParts(st.parts);
  for (const [k, lo] of [['rate', 1], ['runHours', 1], ['spots', 1], ['doors', 1], ['drivers', 1], ['crew', 1]]) if (!(st.s[k] >= lo)) errors.push(`${{ rate: 'Vehicles an hour', runHours: 'Line hours a day', spots: 'Trailer spots', doors: 'Dock doors', drivers: 'Yard drivers', crew: 'Dock crew' }[k]} must be at least ${lo}.`);
  if (errors.length) { plan = null; result = null; return; }
  Object.assign(st.s, simTimes(st.tasks));
  plan = makeFlows(st.parts, st.s);
  for (const f of plan.flows) { if (st.buffers[f.name] != null) f.buffer = st.buffers[f.name]; if (f.problem) errors.push(`${f.name}: ${f.problem}`); }
}
function changed({ parts = false } = {}) {
  if (parts) { st.buffers = {}; st.example = false; }
  whatif = {}; replan(); stop();
  try { localStorage.setItem(KEY, JSON.stringify(st)); } catch { /* private window */ }
  clearTimeout(timer); result = null; render();
  if (!errors.length) timer = setTimeout(check, 250);
}
async function check() {
  say('Running 20 ten-day trials…');
  try { const o = await ask('check'); result = o.r; events = o.events; hours = o.hours; say(''); render(); } catch (e) { say(e.message); }
}
const say = t => { note = t; if ($('status')) $('status').textContent = t; };
async function solve() {
  clearTimeout(timer); stop(); busy(true); say('Trying yards…');
  try {
    const o = await ask('solve', {}, n => say(`Trying yards… ${n} tried`));
    Object.assign(st.s, o.best); st.buffers = o.buffers; whatif = {}; replan();
    try { localStorage.setItem(KEY, JSON.stringify(st)); } catch { /* private window */ }
    await check();
    say(o.ok ? 'This is the smallest yard that adds less than a minute of stoppage a day over an unlimited one.' : 'No yard up to 250 spots passed. Look at the parts that stop the line most, below.');
  } catch (e) { say(e.message); }
  busy(false);
}
const busy = b => document.querySelectorAll('button.go').forEach(x => { x.disabled = b; });

// --- sections
const field = (k, label, at = {}) => H('label', {}, label, H('input', { type: 'number', value: st.s[k], min: 1, step: 1, ...at, onchange: e => { st.s[k] = e.target.valueAsNumber * (at.scale || 1); changed(); } }));
const pickRule = () => H('label', { class: 'wide' }, 'Which trailer docks next', H('select', { onchange: e => { st.s.policy = e.target.value; changed(); } }, Object.entries(RULES).map(([k, t]) => H('option', { value: k, selected: st.s.policy === k }, t))));

function verdict() {
  const r = result, s = st.s;
  if (!r) return H('p', { class: 'verdict' }, 'Working it out…');
  const min = r.stop.mean, worst = [...r.flows].sort((a, b) => b.stopMin - a.stopMin)[0];
  const feel = min < 5 ? 'keep the line fed' : min < 30 ? 'mostly keep up' : "can't keep up";
  return H('div', {}, H('p', { class: 'verdict' }, H('b', {}, `${s.spots} spots`), ' and ', H('b', {}, `${s.doors} doors`), ` ${feel}. Missing parts stop it for `, H('b', {}, `${fix(min)} minutes`), ` a day, give or take ${fix(r.stop.half)}.`),
    min >= 1 ? H('p', { class: 'soft' }, `${worst.name} ${worst.stopMin > 0 ? `cause the most, about ${fix(worst.stopMin)} minutes a day.` : ''}`) : null);
}

function yardTab() {
  const s = st.s, canvas = H('canvas', { role: 'img', 'aria-label': 'Yard drawing with trailers parked in spots and at doors' });
  const range = H('input', { type: 'range', min: 24, max: 96, step: 0.1, value: 34, 'aria-label': 'Time', oninput: e => { view?.go(+e.target.value); } });
  const read = H('p', { style: 'margin:0;max-width:none', id: 'read' }), play = H('button', { onclick: () => { if (!view) return; if (view.playing) { view.pause(); play.textContent = 'Play'; } else { view.play(); play.textContent = 'Pause'; } } }, 'Play');
  const r = result, f = plan && byFormula(plan.flows, s);
  const row = (a, b) => [H('dt', {}, a), H('dd', {}, b)];
  const out = H('section', {},
    st.example ? H('p', { class: 'soft' }, 'This is an invented car plant with 22 parts. Put in your own on the Parts tab.') : null,
    H('div', { class: 'yard' },
      H('div', { class: 'lot' }, canvas, H('div', { class: 'bar' }, play, range), read,
        H('ul', { class: 'key' }, Object.entries(METHODS).map(([k, t]) => H('li', {}, H('i', { style: `background:${COLOR[k]}` }), `${{ JIS: 'S', JIT: 'J', WOW: 'W', MIX: 'M' }[k]}: ${t}`)), H('li', {}, H('i', { style: 'border:1px solid #cfd3d5' }), 'Empty'))),
      H('div', {}, verdict(),
        H('div', { class: 'bar' }, H('button', { class: 'go', onclick: solve }, 'Find the smallest yard')), H('p', { id: 'status', role: 'status' }, note),
        r ? H('dl', { class: 'nums' }, row('Trailers a day', fix(r.perDay, 0)), row('Spots in use, usual / busiest', `${r.spotsUsed.p50} / ${r.spotsUsed.p99}`), row('Wait from gate to door', `${fix(r.dwellMean)} h`), row('Slowest tenth wait over', `${fix(r.dwell90)} h`), row('Turns per door a day', fix(r.turns)), row('Doors occupied', `${fix(r.doorUse * 100, 0)}%`), row('Yard drivers moving trailers', `${fix(r.driverUse * 100, 0)}%`), row('Dock crew unloading', `${fix(r.crewUse * 100, 0)}%`), row('Trailers that wait outside', `${fix(r.heldPct)}%`), row('Emergency dock swaps a day', fix(r.swaps))) : null)),
    H('div', { class: 'knobs' }, field('rate', 'Vehicles an hour'), field('runHours', 'Line hours a day', { max: 24 }), field('spots', 'Trailer spots', { max: 400 }), field('doors', 'Dock doors', { max: 100 }), field('drivers', 'Yard drivers', { max: 40 }), field('crew', 'Dock crew', { max: 60 }), pickRule()),
    r ? H('div', { class: 'pair' },
      H('div', {}, H('h3', {}, 'How full the yard gets'), histogram(r.spotShare, s.spots, 'Share of time each number of spots is in use'), H('p', { class: 'soft' }, 'Taller bars mean the yard spends more time at that level. Empties waiting for pickup are counted.')),
      H('div', {}, H('h3', {}, 'Against a quick formula'), H('p', {}, `A spreadsheet estimate gives ${f.spots} spots and ${fix(f.doors)} busy doors on average. It multiplies arrivals by time on site, so it can't see trailers blocking each other, or what happens when the wrong one is at the door.`),
        H('h3', {}, 'Parts that stop the line most'), H('div', { class: 'scroll' }, H('table', {}, H('tbody', {}, [...r.flows].sort((a, b) => b.stopMin - a.stopMin).slice(0, 5).map(x => H('tr', {}, H('td', {}, x.name), H('td', { class: 'n' }, `${fix(x.stopMin, 2)} min a day`)))))))) : null);
  requestAnimationFrame(() => {
    if (!canvas.isConnected || !plan || !events.length || !r) return;
    view = yardView(canvas, { s, flows: plan.flows, events, hours, onTime: o => { range.value = o.T; read.textContent = `Day ${Math.floor(o.T / 24)}, ${clock(o.T)}. ${o.loaded} loaded and ${o.empty} empty in spots, ${o.door} at doors${o.gate ? `, ${o.gate} at the gate` : ''}.${o.down ? ' Line stopped: a part ran out.' : ''}`; if (view && !view.playing && play.textContent === 'Pause' && o.T >= hours - 0.1) play.textContent = 'Play'; } });
  });
  return out;
}

function partsTab() {
  const s = st.s, rows = plan?.rows;
  const cellFor = (p, k, i) => k === 'canSequence' ? H('select', { 'aria-label': `${LABELS[k]}, ${p.name}`, onchange: e => { p[k] = e.target.value === 'yes'; changed({ parts: true }); } }, ['no', 'yes'].map(v => H('option', { selected: p[k] === (v === 'yes') }, v)))
    : k === 'method' ? H('select', { 'aria-label': `${LABELS[k]}, ${p.name}`, onchange: e => { p[k] = e.target.value; changed({ parts: true }); } }, [['auto', 'Pick for me'], ...Object.entries(METHODS)].map(([v, t]) => H('option', { value: v, selected: p[k] === v }, t)))
    : H('input', { class: k, type: k === 'name' ? 'text' : 'number', min: 0, step: 'any', value: p[k], 'aria-label': `${LABELS[k]}, row ${i + 1}`, onchange: e => { p[k] = k === 'name' ? e.target.value.trim() : e.target.valueAsNumber; changed({ parts: true }); } });
  const load = async e => {
    const file = e.target.files[0]; if (!file) return;
    const { parts, missing } = readParts(await file.text());
    if (missing.length) { errors = [`That file is missing: ${missing.join(', ')}. Download the example to see the layout.`]; render(); return; }
    st.parts = parts; changed({ parts: true });
  };
  return H('section', {}, H('h2', {}, 'Parts'), H('p', {}, 'One row per part. The plan picks how each should be delivered from how long a full trailer lasts, how many variants there are and how far away the supplier is.'),
    H('div', { class: 'bar' }, H('label', { class: 'file' }, 'Load a CSV', H('input', { type: 'file', accept: '.csv,text/csv,.txt', onchange: load })), H('button', { onclick: () => save('parts.csv', partsCSV(st.parts)) }, 'Download this list'), H('button', { onclick: () => { st.parts.push({ name: `Part ${st.parts.length + 1}`, perVehicle: 1, packQty: 10, packsPerTrailer: 24, variants: 1, transit: 4, late: 0.5, orderMultiple: 1, canSequence: false, method: 'auto' }); changed({ parts: true }); } }, 'Add a part'), H('button', { onclick: () => { st = fresh(); changed(); } }, 'Back to the example')),
    H('div', { class: 'knobs' }, field('lineCap', 'Hours of parts allowed beside the line', { step: 0.5, min: 0.5 }), field('sequenceAt', 'Sequence from this many variants'), field('sequenceReach', 'Longest drive for sequencing (h)'), field('wowMax', 'Longest a trailer may feed the line (h)'),
      H('label', {}, 'Delivering driver', H('select', { onchange: e => { st.s.live = e.target.value === 'live'; changed(); } }, H('option', { value: 'drop', selected: !s.live }, 'Drops the trailer and goes'), H('option', { value: 'live', selected: s.live }, 'Waits if it empties in one go'))),
      H('label', {}, 'Delivery windows', H('select', { onchange: e => { st.s.level = e.target.value === 'level'; changed(); } }, H('option', { value: 'level', selected: s.level }, 'Spread over the day'), H('option', { value: 'start', selected: !s.level }, 'All start with the shift')))),
    rows ? [H('h3', {}, 'What the plan chose'), H('div', { class: 'scroll' }, H('table', {}, H('thead', {}, H('tr', {}, ['Part', 'Method', 'Why'].map(t => H('th', {}, t)))), H('tbody', {}, rows.map(r => H('tr', {}, H('td', {}, r.p.name), H('td', {}, tag(r.method)), H('td', {}, r.why)))))),
      H('h3', {}, 'Delivery schedule'), H('p', { class: 'soft' }, 'Slow parts share a mixed trailer. “Arrive early” is the safety time the yard holds for each load.'), H('div', { class: 'scroll' }, scheduleTable())] : null,
    H('h3', {}, 'Edit the list'), H('div', { class: 'scroll' }, H('table', { class: 'edit' }, H('thead', {}, H('tr', {}, COLUMNS.map(k => H('th', {}, LABELS[k])), H('th', {}, ''))), H('tbody', {}, st.parts.map((p, i) => H('tr', {}, COLUMNS.map(k => H('td', {}, cellFor(p, k, i))), H('td', {}, H('button', { 'aria-label': `Remove ${p.name}`, onclick: () => { st.parts.splice(i, 1); changed({ parts: true }); } }, 'Remove'))))))));
}
const scheduleTable = () => H('table', {}, H('thead', {}, H('tr', {}, ['Load', 'Method', 'First window', 'Then every', 'Trailers a day', 'Arrive early'].map((t, i) => H('th', { class: i > 1 ? 'n' : '' }, t)))), H('tbody', {}, plan.flows.map(f => H('tr', {}, H('td', {}, f.name, f.method === 'MIX' ? H('div', { class: 'soft' }, f.parts.map((p, i) => `${f.packs[i]} × ${p.name}`).join(', ')) : null), H('td', {}, tag(f.method)), H('td', { class: 'n' }, clock(f.phase)), H('td', { class: 'n' }, `${fix(f.cover)} h`), H('td', { class: 'n' }, fix(f.perDay)), H('td', { class: 'n' }, `${fix(f.buffer)} h`)))));

function whatTab() {
  const go = async (k, kind, word) => { busy(true); const p = $('p-' + k); try { whatif[k] = await ask(kind, {}, n => { if ($('p-' + k)) $('p-' + k).textContent = `${word} ${n} done`; }); } catch (e) { if (p) p.textContent = e.message; } busy(false); if (tab === 'What if') render(); };
  const u = whatif.rules, v = whatif.rates, short = { metered: 'Metered', fifo: 'First come, one per part', push: 'First come, any door' };
  const sizeRow = x => H('tr', {}, H('td', {}, short[x.policy]), ...['doors', 'spots', 'drivers', 'crew'].map(k => H('td', { class: 'n' }, String(x[k]))), H('td', { class: 'n' }, `${fix(x.stop)} min`));
  const breaks = v?.find(p => p.rate > st.s.rate && p.stop > 15);
  return H('section', {}, H('h2', {}, 'What if'), H('div', { class: 'pair' },
    H('div', {}, H('h3', {}, 'You change which trailer docks next?'), H('p', {}, 'Finds the smallest yard for each of three rules, all held to the same standard for keeping the line running.'),
      u ? [bars(u.map(x => ({ name: short[x.policy], value: x.doors, text: `${x.doors} doors`, on: x.policy === 'metered' })), 'Doors needed under each rule'), H('div', { class: 'scroll' }, H('table', {}, H('thead', {}, H('tr', {}, ['Rule', 'Doors', 'Spots', 'Yard drivers', 'Dock crew', 'Line stopped a day'].map((t, i) => H('th', { class: i ? 'n' : '' }, t)))), H('tbody', {}, u.map(sizeRow)))), u.some(x => !x.ok) ? H('p', { class: 'soft' }, 'At least one rule never reached the standard, so its row shows the best yard tried.') : null] : null,
      H('div', { class: 'bar' }, H('button', { class: 'go', onclick: () => go('rules', 'rules', 'Comparing rules…') }, u ? 'Run again' : 'Compare the three rules')), H('p', { class: 'soft', id: 'p-rules', role: 'status' })),
    H('div', {}, H('h3', {}, 'The line speeds up?'), H('p', {}, `Keeps today's ${st.s.spots} spots, ${st.s.doors} doors and people, and changes the line rate.`),
      v ? [lineChart(v.map(p => ({ x: p.rate, y: p.stop, half: p.half })), { now: st.s.rate, label: 'Minutes the line is stopped each day at different line rates' }), H('p', {}, H('b', {}, breaks ? `At ${fix(breaks.rate, 0)} vehicles an hour, the line is stopped ${fix(breaks.stop, 0)} minutes a day.` : 'This yard holds up across the whole range.'), ' The chart shows minutes stopped a day, and the shaded band is the margin of error.')] : null,
      H('div', { class: 'bar' }, H('button', { class: 'go', onclick: () => go('rates', 'rates', 'Changing the rate…') }, v ? 'Run again' : 'Test faster and slower')), H('p', { class: 'soft', id: 'p-rates', role: 'status' }))));
}

const work = () => { const r = result, hrs = st.s.runHours; return balance(st.tasks, { loadsPerHour: (r?.perDay ?? plan.flows.reduce((a, f) => a + f.perDay, 0)) / hrs, movesPerHour: (r?.moves ?? 0) / hrs, driveMin: driveMin() }); };
const driveMin = () => { const L = makeLayout(st.s.spots, st.s.doors); return L.spots.reduce((a, p) => a + p.dist, 0) / L.spots.length * 2 / (st.s.speed * 88); };
function crewTab() {
  if (!result) return H('section', {}, H('h2', {}, 'Crew'), H('p', { role: 'status', id: 'status' }, note));
  const groups = work();
  return H('section', {}, H('h2', {}, 'Crew'), H('p', { class: 'verdict' }, `${groups.reduce((a, g) => a + g.people.length, 0)} people while the line runs: ${groups.map(g => `${g.people.length} ${({ Gate: 'at the gate', 'Yard driver': g.people.length > 1 ? 'yard drivers' : 'yard driver', Dock: 'on the dock' })[g.role]}`).join(', ')}.`),
    H('p', {}, 'Each column is one person’s work in an average hour, balanced so nobody is planned past 51 minutes. This style of chart is called a Yamazumi.'),
    H('div', { class: 'scroll' }, yamazumi(groups, 60 * LOADED)),
    H('p', { class: 'soft' }, 'The chart covers an average hour. The simulation also has to get through busy ones, so its crew can be larger. Plan to the bigger number.'),
    H('h3', {}, 'Task times'), H('p', {}, 'These are starting guesses. Replace them with your own time study, and the yard is run again with them.'),
    H('div', { class: 'scroll' }, H('table', {}, H('thead', {}, H('tr', {}, ['Who', 'Task', 'Minutes each', 'Times an hour', 'Minutes an hour'].map((t, i) => H('th', { class: i > 2 ? 'n' : '' }, t)))), H('tbody', {}, groups.flatMap(g => g.tasks.map((t, i) => H('tr', {}, H('td', {}, g.role), H('td', { class: 'tag-cell' }, H('span', { class: 'tag' }, H('i', { style: `background:var(--s${i + 1})` }), t.name)), H('td', {}, t.id === 'drive' ? `${fix(t.min)} (from the layout)` : H('input', { type: 'number', min: 0.1, step: 0.5, value: t.min, 'aria-label': `Minutes for ${t.name}`, style: 'width:90px', onchange: e => { const v = e.target.valueAsNumber; if (v > 0) { st.tasks.find(x => x.id === t.id).min = v; changed(); } } })), H('td', { class: 'n' }, fix(t.count)), H('td', { class: 'n' }, fix(t.total)))))))));
}

function steps() {
  const s = st.s, hot = plan.flows.filter(f => f.method !== 'MIX');
  return [
    ['Check in', `Match the trailer number to the delivery schedule. Check the seal and look for damage. Aim for ${fix(s.checkIn)} minutes.`],
    ['Spot', `Park sequenced and just-in-time trailers in the lowest free spot number, closest to the doors. Start warehouse-on-wheels trailers from spot ${Math.floor(s.spots * 0.35) + 1}. Put empties in the highest free number.`],
    ['Meter', s.policy === 'metered' ? `Call a trailer to the dock only when its part drops to its call point: ${[...new Set(hot.map(f => `${fix(f.cap - f.batch + 0.75)} h`))].slice(0, 4).join(', ')} or less, depending on the part (see the schedule file). If two are due, take the one that runs out first.` : `Dock trailers in the order they parked. ${s.policy === 'fifo' ? 'Never dock two trailers of the same part.' : ''}`],
    ['Dock swap', 'If a part has half an hour left and every door is taken, pull an empty first. If there are none, pull the loaded trailer needed least, and note it as a swap.'],
    ['Receive', 'Chock the wheels and open the doors. Unload only what fits beside the line, scan each container, and leave the rest on the trailer.'],
    ['Hand off', 'Move containers to the handoff lane for the line delivery team. Close the trailer when it is empty and release it for pickup.'],
  ];
}
function takeTab() {
  const s = st.s, flows = plan.flows;
  const schedule = () => toCSV(['load', 'method', 'parts', 'window', 'hours_of_parts', 'arrive_early_h', 'call_to_dock_at_h', 'drop_or_wait'], flows.flatMap(f => { const o = []; for (let t = f.phase; t < s.runHours; t += f.cover) o.push([t, f]); return o; }).sort((a, b) => a[0] - b[0]).map(([t, f]) => [f.name, METHODS[f.method], f.parts.map((p, i) => f.packs ? `${f.packs[i]} x ${p.name}` : p.name).join('; '), clock(t), +f.cover.toFixed(2), +f.buffer.toFixed(2), +(f.cap - f.batch + 0.75).toFixed(2), f.live ? 'wait' : 'drop']));
  const logCSV = () => toCSV(['hour', 'trailer', 'load', 'method', 'event', 'place'], events.map(e => [+e.t.toFixed(4), e.id, flows[e.flow].name, e.id ? flows[e.flow].method : '', e.ev, e.place]));
  const get = (t, d, name, make, type) => H('tr', {}, H('td', {}, H('b', {}, t)), H('td', {}, d), H('td', {}, H('button', { disabled: !result, onclick: () => save(name, make(), type) }, 'Download')));
  return H('section', {}, H('div', { class: 'noprint' }, H('h2', {}, 'Take it with you'), H('div', { class: 'scroll' }, H('table', {}, H('tbody', {},
    get('Yard drawing', 'Spots, doors, aisles and numbers on separate layers, in feet. Saved as DXF, a format AutoCAD reads.', 'yard.dxf', () => toDXF(makeLayout(s.spots, s.doors), `${s.spots} spots, ${s.doors} doors`), 'application/dxf'),
    get('Delivery schedule', 'One row per window, with when to call each trailer to the dock.', 'delivery-schedule.csv', schedule),
    get('Yard log', 'Every move in a four-day run, ready to load into a database.', 'yard-log.csv', logCSV),
    H('tr', {}, H('td', {}, H('b', {}, 'SQL for the log')), H('td', {}, 'Queries for dwell, door turns, and any trailer whose record skips a step.'), H('td', {}, H('a', { href: 'data/yard.sql', download: 'yard.sql' }, 'Download')))))),
    H('p', { class: 'soft' }, 'The drawing uses 12 by 55 foot spots, 65 foot aisles and a 130 foot apron. Check truck turning paths and local rules before anyone paints a line.')),
    H('h2', {}, 'Standard work'), H('ol', { class: 'work' }, steps().map(([a, b]) => H('li', {}, H('b', {}, a + '. '), b))), H('button', { class: 'noprint', onclick: () => print() }, 'Print this sheet'));
}

function methodTab() {
  return H('section', {}, H('h2', {}, 'How it works'),
    H('p', {}, 'Each part gets a delivery method from a short list of rules you can change or overrule. Mixed trailers are filled in whole order multiples. Delivery windows are then spread so arrivals stay level through the day.'),
    H('p', {}, 'The yard is then run event by event: trucks arrive early or late, check in, park, get moved, wait for a door and are unloaded in batches as space opens beside the line. Line breakdowns, serious supplier delays and empties waiting for pickup are all included. If any part runs out, the whole line stops.'),
    H('p', {}, '“Find the smallest yard” first works out how early each load has to be planned, then removes doors, people and spots until the line would stop more than a minute a day longer than it would with an unlimited yard. The answer is checked again on new random days.'),
    H('h3', {}, 'What it leaves out'), H('ul', {}, ['Truck turning paths, weather, snow and trailers out of service.', 'Driver breaks and shift changes.', 'Sequence mistakes. If sequenced trailers arrive out of order, it still uses them.', 'Money. It counts spots, doors, people and stopped minutes, and leaves the prices to you.'].map(t => H('li', {}, t))),
    H('h3', {}, 'How it was checked'), H('p', {}, 'The event engine matches the Erlang C queueing formula, average yard counts match arrivals multiplied by time on site, and every trailer is accounted for under all three release rules. With randomness switched off and no limits, the line never stops. It has not been compared with a real yard.'),
    H('p', {}, 'The example plant, its parts and the task times are made up.'));
}

function save(name, text, type = 'text/csv') {
  const a = H('a', { href: URL.createObjectURL(new Blob([text], { type })), download: name }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

const TABS = { Yard: yardTab, Parts: partsTab, 'What if': whatTab, Crew: crewTab, 'Take it with you': takeTab, 'How it works': methodTab };
function render() {
  view?.pause(); view = null; $('tip').hidden = true;
  $('tabs').replaceChildren(...Object.keys(TABS).map(t => H('button', { role: 'tab', 'aria-selected': String(t === tab), onclick: () => { tab = t; render(); } }, t)));
  const bad = errors.length ? H('div', { class: 'bad', role: 'alert' }, H('ul', {}, errors.slice(0, 8).map(e => H('li', {}, e)), errors.length > 8 ? H('li', {}, `And ${errors.length - 8} more.`) : null)) : null;
  const needs = !plan && !['Parts', 'How it works'].includes(tab);
  main.replaceChildren(...[bad, needs ? (tab === 'Yard' ? H('div', { class: 'knobs' }, field('rate', 'Vehicles an hour'), field('runHours', 'Line hours a day'), field('spots', 'Trailer spots'), field('doors', 'Dock doors'), field('drivers', 'Yard drivers'), field('crew', 'Dock crew')) : H('p', {}, 'Fix the list on the Parts tab first.')) : TABS[tab]()].filter(Boolean));
}
let rz; addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => view?.resize(), 120); });
replan(); render(); if (!errors.length) check();
document.fonts?.ready.then(() => view?.resize());
