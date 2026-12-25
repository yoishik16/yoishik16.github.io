import { suggest, loadLot, blocker, buildSite, CityError } from './city.js';
import { check, findSpot, readException, TYPES } from './rules.js';
import { drawPlan } from './plan.js';
import { sample } from './sample.js';
import * as g from './geometry.js';

const $ = id => document.getElementById(id);
const h = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); for (const k of ['role', 'for']) if (props[k]) e.setAttribute(k, props[k]); e.append(...kids.flat().filter(x => x != null && x !== false)); return e; };
const getJSON = f => fetch(new URL('../data/' + f, import.meta.url)).then(r => { if (!r.ok) throw new Error(f); return r.json(); });
const law = getJSON('clauses.json');
const LABEL = { deck: 'Deck', shed: 'Shed', garage: 'Garage', pool: 'Pool', suite: 'Garden suite' };
const CITY = 'https://www.toronto.ca/zoning/bylaw_amendments/ZBL_NewProvision_Chapter';
const PERMIT = 'https://www.toronto.ca/services-payments/building-construction/building-permit/before-you-apply-for-a-building-permit/when-do-i-need-a-building-permit/';
const clauseLink = ref => { const [a, b] = ref.split('.'); return `${CITY}${a}_${b}.htm#${ref}`; };

let S = null; // { info, site, ctx, p, exc }

// ---------- finding a lot ----------
let hits = [], active = -1, timer, asked = 0;
const list = $('hits'), q = $('q');
function showHits() {
  list.replaceChildren(...hits.map((a, i) => h('li', { id: 'hit' + i, role: 'option', ariaSelected: String(i === active), onmousedown: e => { e.preventDefault(); choose(a); } }, a.address, h('span', {}, a.area ?? ''))));
  list.hidden = !hits.length; q.ariaExpanded = String(!!hits.length);
  active >= 0 ? q.setAttribute('aria-activedescendant', 'hit' + active) : q.removeAttribute('aria-activedescendant');
}
async function look() {
  const n = ++asked, r = await suggest(q.value);
  if (n === asked) { hits = r; active = -1; if (document.activeElement === q) showHits(); }
  return r;
}
q.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => look().catch(() => {}), 220); });
q.addEventListener('blur', () => { hits = []; active = -1; showHits(); });
q.addEventListener('keydown', e => {
  if (e.key === 'Escape') { hits = []; active = -1; showHits(); }
  if (!hits.length || !['ArrowDown', 'ArrowUp'].includes(e.key)) return;
  e.preventDefault(); active = (active + (e.key === 'ArrowDown' ? 1 : -1) + hits.length) % hits.length; showHits();
});
$('find').addEventListener('submit', async e => {
  e.preventDefault(); clearTimeout(timer);
  if (hits[active]) return choose(hits[active]);
  if (!q.value.trim()) return q.focus();
  say('Looking up that address…');
  try {
    const r = await look();
    const exact = r.filter(a => a.address.toLowerCase() === r[0]?.address.toLowerCase());
    if (r.length && (r.length === 1 || exact.length === 1)) return choose(r[0]);
    if (r.length) { q.focus(); showHits(); return say('Pick your address from the list.'); }
    say('No Toronto address matches that. Type the number and the street, like “100 Queen St W”.');
  } catch (err) { fail(err); }
});
async function choose(a, saved) {
  q.value = a.address; hits = []; active = -1; showHits(); q.blur();
  say(`Reading the City’s map for ${a.address}…`);
  try { await open(await loadLot(a), saved); } catch (err) { fail(err); }
}
const say = t => { $('status').textContent = t; };
function fail(err) { console.error(err); $('work').hidden = true; say(err instanceof CityError ? `${err.message} Wait a minute and try again.` : 'Something went wrong while reading this lot. Try another address, or reload for the made-up lot.'); }

async function open(info, saved = {}) {
  const site = buildSite(info.raw, { front: saved.front }), stop = blocker(info, site);
  $('intro').hidden = !info.made;
  if (stop) { $('work').hidden = true; return say(`${info.address}: ${stop}`); }
  const table = info.zone.exception ? await getJSON(`exceptions-${info.zone.zone}.json`) : {};
  const exception = readException(table, info.zone.exception);
  S = { info, site, exc: exception, ctx: { zone: info.zone, coverage: info.coverage, exception, houseType: saved.house ?? (site.touching ? 'semi' : 'detached'), suite: !!saved.unit, removed: new Set(saved.gone ?? []) }, p: null };
  say(''); $('work').hidden = false;
  const type = TYPES[saved.type] ? saved.type : 'deck';
  S.p = { ...fresh(type), ...(saved.p ?? {}), type };
  if (!saved.p) place();
  controls(); lotControls(); render();
}

// ---------- the project ----------
function fresh(type) {
  const { name, ...d } = TYPES[type];
  return { type, x: 0, y: 0, angle: S.site.houseAngle, ...d, ...(type === 'suite' ? { storeys: 1, openings: true, highWindows: false } : {}), ...(type === 'garage' ? { access: S.site.edges.some(e => e.role === 'rear' && e.kind === 'lane') ? 'lane' : 'front', spaces: 1, units: 1 } : {}), paving: S.p?.paving ?? null };
}
function place() {
  const { site, p } = S, xs = site.houseRing.map(r => r[0]), top = Math.max(...site.houseRing.map(r => r[1]));
  p.x = (Math.min(...xs) + Math.max(...xs)) / 2;
  if (p.type === 'deck') { p.w = Math.min(p.w, Math.round((Math.max(...xs) - Math.min(...xs)) * 0.8 * 10) / 10); p.y = top + p.d / 2 + 0.5; hug(); }
  else { p.y = (top + (site.depth ?? top + 10)) / 2; let b = findSpot(site, S.ctx, p, 0.5);
    if (!b) { p.w = Math.max(2, Math.floor((site.frontage - 3) * 10) / 10); b = findSpot(site, S.ctx, p, 0.5); } // narrow lots: start narrower
    if (b) S.p = round(b.p); }
}
const round = p => ({ ...p, x: Math.round(p.x * 100) / 100, y: Math.round(p.y * 100) / 100 });
// Slide a deck up against the back of the house.
function hug() {
  const { site, p } = S;
  for (let i = 0; i < 400; i++) { const d = g.ringRing(g.rect(p), site.houseRing); if (d <= 0.02) break; p.y -= Math.min(d, 0.5) * 0.9; if (p.y < 0) break; }
  S.p = { ...p, y: Math.round(p.y * 1000) / 1000 };
}

function field(label, key, unit, o = {}) {
  const input = h('input', { type: 'number', id: 'f-' + key, value: S.p[key] ?? '', min: o.min ?? 0.1, max: o.max ?? 40, step: o.step ?? 0.1, inputMode: 'decimal', placeholder: o.placeholder ?? '' });
  input.addEventListener('input', () => {
    const v = input.value === '' ? null : +input.value;
    if (v == null && !o.empty) return;
    if (v != null && (!(v >= (o.min ?? 0.1)) || v > (o.max ?? 40))) return;
    S.p[key] = v;
    if (S.p.type === 'deck' && (key === 'd' || key === 'w') && check(S.site, S.ctx, S.p).facts.houseD < 0.6) { S.p.y += 1; hug(); }
    render();
  });
  return h('div', { className: 'f' }, h('label', { htmlFor: 'f-' + key }, label), h('div', { className: 'box' }, input, h('span', {}, unit)));
}
const pick = (label, value, options, set) => {
  const id = 's-' + label.replace(/\W+/g, '');
  return h('div', { className: 'f' }, h('label', { htmlFor: id }, label), h('select', { id, onchange: e => { set(e.target.value); render(); } }, options.map(([v, t]) => h('option', { value: v, selected: v === value }, t))));
};
const tick = (label, on, set) => h('label', { className: 'tick' }, h('input', { type: 'checkbox', checked: on, onchange: e => { set(e.target.checked); render(); } }), h('span', {}, label));

function controls() {
  const p = S.p, t = p.type;
  $('types').replaceChildren(...Object.keys(TYPES).map(k => h('button', { type: 'button', role: 'radio', ariaChecked: String(k === t), tabIndex: k === t ? 0 : -1, onclick: () => swap(k),
    onkeydown: e => { const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]; if (!d) return; e.preventDefault(); const ks = Object.keys(TYPES); swap(ks[(ks.indexOf(k) + d + ks.length) % ks.length]); $('types').querySelector('[aria-checked=true]').focus(); } }, LABEL[k])));
  const f = [field(t === 'pool' ? 'Water width' : 'Width', 'w', 'm'), field(t === 'pool' ? 'Water length' : 'Depth', 'd', 'm')];
  if (t === 'deck') f.push(field('Deck floor above the ground, at the lowest point', 'floor', 'm', { min: 0, max: 8 }), field('Floor inside the back door, above the ground', 'door', 'm', { min: 0, max: 8 }));
  else if (t !== 'pool') f.push(field('Height to the top of the roof', 'height', 'm', { max: 12 }));
  if (t === 'garage') f.push(pick('You drive in from', p.access, [['front', 'The front street'], ['lane', 'The lane'], ['side', 'The side street']], v => { p.access = v; }), field('Parking spaces in it', 'spaces', '', { min: 1, max: 6, step: 1 }), field('Homes on the lot', 'units', '', { min: 1, max: 8, step: 1 }));
  if (t === 'suite') f.push(pick('Storeys', String(p.storeys), [['1', 'One'], ['2', 'Two'], ['3', 'Three']], v => { p.storeys = +v; }), tick('Doors or windows on a side wall', p.openings, v => { p.openings = v; }), tick('Rear windows higher than 4 m', p.highWindows, v => { p.highWindows = v; }));
  f.push(field('Patios and paths behind the house', 'paving', 'm²', { min: 0, max: 2000, step: 1, empty: true, placeholder: 'Not sure' }));
  $('inputs').replaceChildren(...f);
}
function swap(k) { S.p = fresh(k); place(); $('moved').textContent = ''; controls(); render(); }

function lotControls() {
  const { site, ctx, info } = S, rows = [
    pick('The house is', ctx.houseType, [['detached', 'Detached'], ['semi', 'Semi-detached'], ['row', 'A townhouse']], v => { ctx.houseType = v; }),
    tick('The house has a second unit, such as a basement apartment', ctx.suite, v => { ctx.suite = v; }),
    ...site.others.map(b => tick(`Taking down the ${b.type === 'Garage' ? 'garage' : 'small building'} already there (${b.area.toFixed(0)} m²)`, ctx.removed.has(b.id), v => { v ? ctx.removed.add(b.id) : ctx.removed.delete(b.id); })),
  ];
  const streets = new Map(site.edges.map((e, i) => [e.name, i, e]).filter(([, , e]) => e.kind === 'street').map(([n, i]) => [n, i]));
  if (streets.size > 1) rows.push(pick('The front faces', String(streets.get(site.frontStreet)), [...streets].map(([n, i]) => [String(i), n ?? 'Unnamed street']), v => open(info, { type: S.p.type, front: +v, house: ctx.houseType, unit: ctx.suite, gone: [...ctx.removed] })));
  $('lotinputs').replaceChildren(...rows);
}

// ---------- output ----------
const ICON = { pass: 'M2 7.5 5.5 11 12 3.5', fail: 'M3 3l8 8M11 3l-8 8', unsure: 'M4.4 4.6C4.6 1.6 9.6 1.700 9.600 4.700 9.600 6.700 7 6.800 7 8.900M7 12.200v.1' };
const SAYS = { pass: 'Passes', fail: 'Fails', unsure: 'Can’t tell' };
let busy = false;
function render() { if (busy) return; busy = true; requestAnimationFrame(() => { busy = false; paint(); }); }
async function paint() {
  if (!S) return;
  const { site, ctx, p, info } = S, r = check(site, ctx, p), n = s => r.checks.filter(c => c.status === s).length;
  drawPlan($('plan'), { site, p, result: r, removed: ctx.removed, name: TYPES[p.type].name, short: LABEL[p.type] }, {
    move: (x, y) => { p.x = x; p.y = y; render(); },
    drop: () => { if (p.type === 'deck') { const d = r && check(S.site, S.ctx, S.p).facts; if (d.houseD > 0 && d.houseD < 0.45 && d.yard === 'rear') hug(); } $('moved').textContent = ''; render(); },
  });
  $('block').replaceChildren(...[['Address', info.address], ['Zone', info.zone.label], ['Lot', `${site.area.toFixed(0)} m²`], ['Frontage and depth', `${site.frontage.toFixed(1)} × ${site.depth.toFixed(1)} m`]].map(([a, b]) => h('div', {}, h('dt', {}, a), h('dd', {}, b))));

  const f = n('fail'), u = n('unsure'), rules = k => `${k} rule${k === 1 ? '' : 's'}`;
  const v = f ? `As drawn, this breaks ${f === 1 ? 'one rule' : rules(f)}.` : u ? `Nothing breaks a rule so far. ${u === 1 ? 'One' : u} still need${u === 1 ? 's' : ''} an answer.` : `This passes all ${r.checks.length} rules checked.`;
  if ($('verdict').textContent !== v) $('verdict').textContent = v;
  const { clauses, version } = await law; $('version').textContent = version.replace(/, including.*to /, ', with amendments to ');
  const opened = new Set([...$('checks').querySelectorAll('details[open]')].map(d => d.dataset.k));
  $('checks').replaceChildren(...r.checks.map(c => row(c, clauses, opened)));
  special(info, S.exc); other(r, p, info, clauses);
  remember();
}
function wording(ref, clauses) {
  const c = clauses[ref];
  return [h('h4', {}, h('a', { href: clauseLink(ref), target: '_blank', rel: 'noopener' }, ref), ` ${c.title}`), h('blockquote', {}, c.text.map(t => h('p', { className: /^\([A-Z]\)/.test(t) ? 'in1' : /^\([ivx]+\)/.test(t) ? 'in2' : '' }, t)))];
}
function row(c, clauses, opened) {
  const k = (c.ref ?? '') + c.title, d = h('details', { className: `c ${c.status}` });
  d.dataset.k = k; d.open = opened.has(k);
  const mark = h('span', { className: 'mark' }); mark.innerHTML = `<svg viewBox="0 0 14 14" role="img" aria-label="${SAYS[c.status]}"><path d="${ICON[c.status]}"/></svg>`;
  const act = c.status === 'fail' ? c.fix : c.status === 'unsure' ? (c.exception ? 'A special rule on your lot covers this. Read it below.' : c.note) : c.tight ? 'This is close. Get a survey before you count on it.' : null;
  d.append(h('summary', {}, mark, h('b', {}, c.title), h('span', { className: 'have' }, c.have), h('span', { className: 'need' }, `Rule: ${c.need}`), h('span', { className: 'ref' }, c.ref ?? ''), act && h('span', { className: 'do' }, act)));
  const notes = [c.status !== 'unsure' || c.exception ? c.note : null, c.status === 'fail' && c.tight ? 'It’s close enough that a survey could change the answer.' : null,
    ...(c.exception ?? []).map(e => `Exception x${e.no}: ${e.text}`), ...(c.aside ?? []).map(e => `Exception x${e.no} on your lot also says: “${e.text}” The tool reads that as being about the house. Check with the City if you’re near the limit.`)];
  d.append(h('div', { className: 'law' }, notes.filter(Boolean).map(t => h('p', {}, t)), c.ref ? wording(c.ref, clauses) : h('p', {}, 'This is about the drawing itself, not a bylaw rule.')));
  return d;
}
function special(info, e) {
  if (!info.zone.exception) return $('special').replaceChildren();
  const no = info.zone.exception, n = { R: 2, RD: 3, RS: 4, RT: 5, RM: 6 }[info.zone.zone], url = `${CITY}900_${n}.htm#900.${n}.10(${no})`;
  const out = [h('h2', {}, `Your lot has a special rule, x${no}`)];
  if (e.provisions.length) out.push(h('p', {}, 'It beats the general rules wherever the two disagree. Where it covers the same thing as a check above, the tool says so.'), h('blockquote', {}, e.provisions.map(p => h('p', {}, p.no === String(no) ? p.text : `x${p.no}: ${p.text}`))));
  if (e.prevailing.length) out.push(h('p', {}, 'It also keeps older bylaws alive. They can allow something the current rules don’t, but they don’t stop a project that meets the current rules (900.1.10(4)). The tool can’t read them.'), h('blockquote', {}, e.prevailing.map(p => h('p', {}, p.text))));
  out.push(h('p', { className: 'small' }, h('a', { href: url, target: '_blank', rel: 'noopener' }, 'Read it on the City’s site')));
  $('special').replaceChildren(...out);
}
function other(r, p, info, clauses) {
  const size = p.w * p.d, L = [], f = info.flags;
  if (p.type === 'shed') L.push(size < 15 ? 'A shed under 15 m² usually doesn’t need a building permit. It still has to follow the zoning rules. A gazebo or other structure needs one over 10 m².' : 'A shed of 15 m² or more needs a building permit.');
  if (p.type === 'deck') L.push(p.floor > 0.6 ? 'A deck more than 0.6 m above the ground needs a building permit.' : 'A deck 0.6 m or lower may not need a building permit. It still has to follow the zoning rules.');
  if (p.type === 'garage' || p.type === 'suite') L.push('You need a building permit for this.');
  if (p.type === 'pool') L.push('Pools have fence and permit rules of their own, outside the zoning bylaw.');
  if (p.type === 'suite') L.push('A garden suite also has to meet Ontario Building Code rules, including access for firefighters.');
  if (f.ravine) L.push('Part of your lot is in a protected ravine area, so you may need a ravine permit.');
  if (f.heritage) L.push('Your property is on the City’s heritage register.');
  if (f.district) L.push(`Your lot is in a heritage conservation district: ${f.district}.`);
  if (info.zone.holding) L.push('Your zone has a holding symbol (h), which can block building until the City lifts it.');
  L.push('Digging near a tree can need a permit. Toronto’s tree bylaws changed on September 1, 2026.');
  $('other').replaceChildren(h('h2', {}, 'What this can’t see'),
    ...(r.confirm.length ? [h('h3', {}, 'Check these yourself'), h('ul', {}, r.confirm.map(([ref, t]) => h('li', {}, `${t} `, h('a', { href: clauseLink(ref), target: '_blank', rel: 'noopener', className: 'small', title: clauses[ref].title }, ref))))] : []),
    h('h3', {}, 'Other approvals'), h('ul', {}, L.map(t => h('li', {}, t))), h('p', { className: 'small', style: 'margin-top:14px' }, h('a', { href: PERMIT, target: '_blank', rel: 'noopener' }, 'When the City asks for a building permit')));
}

// ---------- buttons, link and start ----------
$('spot').onclick = () => {
  const before = check(S.site, S.ctx, S.p).checks.filter(c => c.status === 'fail').length, b = findSpot(S.site, S.ctx, S.p);
  if (!b) { $('moved').textContent = 'It doesn’t fit behind the house at this size. Make it smaller.'; return; }
  const after = check(S.site, S.ctx, round(b.p)).checks.filter(c => c.status === 'fail').length;
  if (after < before || (before === 0 && b.fails === 0)) S.p = round(b.p);
  $('moved').textContent = after === 0 ? (before ? 'Moved to a spot that breaks no rules.' : 'This is the best spot it found.') : after < before ? `Moved to the best spot it found. ${after} still fail${after === 1 ? 's' : ''}, because of its size or what’s already on the lot.` : 'No spot does better at this size. Try making it smaller.';
  controls(); render();
};
$('turn').onclick = () => { [S.p.w, S.p.d] = [S.p.d, S.p.w]; if (S.p.type === 'deck') { S.p.y += 3; hug(); } controls(); render(); };
function remember() {
  const { info, p, ctx, site } = S, { type, ...rest } = p;
  const o = { a: info.made ? null : info.address, type, p: rest, house: ctx.houseType, unit: ctx.suite, gone: [...ctx.removed], front: site.front };
  history.replaceState(null, '', '#' + encodeURIComponent(JSON.stringify(o)));
}
$('share').onclick = async () => { try { await navigator.clipboard.writeText(location.href); $('share').textContent = 'Link copied'; } catch { $('share').textContent = 'Copy it from the address bar'; } setTimeout(() => { $('share').textContent = 'Copy a link to this drawing'; }, 2500); };
$('print').onclick = () => { $('checks').querySelectorAll('.fail,.unsure').forEach(d => { d.open = true; }); print(); };
new ResizeObserver(render).observe($('plan'));

(async () => {
  let o; try { o = JSON.parse(decodeURIComponent(location.hash.slice(1))); } catch { /* no drawing in the link */ }
  if (!o || typeof o !== 'object') return open(sample).catch(fail);
  const num = v => (typeof v === 'number' && isFinite(v) ? v : undefined), p = {};
  for (const k of ['x', 'y', 'w', 'd', 'angle', 'height', 'floor', 'door', 'storeys', 'spaces', 'units', 'paving']) if (num(o.p?.[k]) !== undefined) p[k] = o.p[k];
  for (const k of ['openings', 'highWindows']) if (typeof o.p?.[k] === 'boolean') p[k] = o.p[k];
  if (['front', 'lane', 'side'].includes(o.p?.access)) p.access = o.p.access;
  const saved = { type: o.type, p: 'x' in p && 'y' in p && p.w > 0 && p.d > 0 ? p : undefined, house: ['detached', 'semi', 'row'].includes(o.house) ? o.house : undefined, unit: o.unit === true, gone: Array.isArray(o.gone) ? o.gone.map(String) : [], front: num(o.front) };
  try {
    if (!o.a) return await open(sample, saved);
    say(`Reading the City’s map for ${o.a}…`);
    const [a] = await suggest(String(o.a)); a ? await choose(a, saved) : say('The address in that link wasn’t found.');
  } catch (e) { fail(e); }
})();
