// Zoning By-law 569-2013, residential zones, as code. Each check names the regulation
// it applies. The wording of every one is in data/clauses.json.
//
// A check ends in one of three states:
//   pass    the drawing meets the number in the bylaw
//   fail    it doesn't
//   unsure  the answer depends on something the City's map data can't show
import * as g from './geometry.js';

export const CITED = [
  '10.5.30.40(1)', '10.5.30.40(2)', '10.5.40.50(2)', '10.5.40.50(3)', '10.5.40.50(4)', '10.5.40.60(1)', '10.5.40.60(3)', '10.5.40.71(4)',
  '10.5.50.10(3)', '10.5.50.10(6)', '10.5.50.10(7)', '10.5.60.1(2)', '10.5.60.1(3)', '10.5.60.1(4)', '10.5.60.10(1)',
  '10.5.60.20(2)', '10.5.60.20(3)', '10.5.60.20(4)', '10.5.60.20(5)', '10.5.60.20(6)', '10.5.60.20(8)', '10.5.60.20(9)', '10.5.60.20(11)',
  '10.5.60.30(1)', '10.5.60.40(1)', '10.5.60.40(2)', '10.5.60.40(3)', '10.5.60.40(4)', '10.5.60.40(5)', '10.5.60.50(2)', '10.5.60.50(3)',
  '10.5.60.60(1)', '10.5.60.70(1)', '10.5.60.70(2)', '10.10.60.20(1)', '10.10.60.70(1)',
  '10.10.40.70(2)', '10.10.40.70(3)', '10.20.40.70(2)', '10.20.40.70(3)', '10.20.40.70(5)', '10.20.40.70(6)', '10.40.40.70(2)', '10.40.40.70(3)',
  '10.60.40.70(2)', '10.60.40.70(3)', '10.80.40.70(2)', '10.80.40.70(3)',
  '10.20.30.40(1)', '10.40.30.40(1)', '10.60.30.40(1)', '10.80.30.40(1)',
  '150.7.20.1(2)', '150.7.50.10(1)', '150.7.60.20(2)', '150.7.60.20(3)', '150.7.60.20(5)', '150.7.60.20(6)', '150.7.60.30(1)', '150.7.60.40(1)', '150.7.60.40(2)',
  '150.7.60.50(2)', '150.7.60.50(4)', '150.7.60.70(1)', '150.7.80.1(2)',
];
export const ZONES = ['R', 'RD', 'RS', 'RT', 'RM'];
export const TYPES = {
  deck: { name: 'Deck', w: 4, d: 3, floor: 0.6, door: 0.6 },
  shed: { name: 'Shed or gazebo', w: 3, d: 2.4, height: 2.4 },
  garage: { name: 'Detached garage', w: 3.6, d: 6, height: 3.6 },
  pool: { name: 'Pool or hot tub', w: 4, d: 7 },
  suite: { name: 'Garden suite', w: 6, d: 7, height: 4 },
};

const LOT_TOL = 0.15, HOUSE_TOL = 0.3, COVER_TOL = 2, EAVE = 0.4;   // map error allowed for: metres, metres, points of coverage, metres of roof past the walls
const m = n => `${(Math.round(n * 100) / 100).toFixed(2).replace(/0$/, '')} m`;
const m2 = n => `${n.toFixed(1)} m²`;
const pct = n => `${n.toFixed(1)}%`;
const pctBy = (n, limit) => (n > limit && pct(n) === pct(limit) ? `${n.toFixed(2)}%` : pct(n));   // don't show "5.0%, 5% at most" as a fail
const roof = rings => EAVE * rings.flatMap(q => g.edgesOf(q)).reduce((t, [a, b]) => t + g.len(g.sub(a, b)), 0);   // area the eaves could add to a mapped outline
const ZN = { R: 10, RD: 20, RS: 40, RT: 60, RM: 80 };

// ---------- site-specific exceptions ----------
// Splits an exception into its provisions and follows "must comply with exception 900.x.10(n)".
export function readException(table, no, seen = new Set()) {
  if (no == null || seen.has(String(no)) || !table?.[no]) return { provisions: [], prevailing: [], missing: no != null && !seen.has(String(no)) };
  seen.add(String(no));
  const lines = table[no], cutAt = lines.findIndex(l => /^Prevailing By-laws? and Prevailing Sections?\s*:/i.test(l));
  const group = ls => ls.reduce((out, l) => {
    if (/^\([A-Z]{1,2}\)/.test(l) || !out.length) out.push(l); else out[out.length - 1] += '\n' + l;
    return out;
  }, []).filter(l => !/^\[ ?By-laws?:[^\]]*\]$/.test(l));
  const first = lines.findIndex(l => /^Site Specific Provisions/i.test(l));
  const strip = l => l.replace(/^(Site Specific Provisions|Prevailing By-laws? and Prevailing Sections?)\s*:\s*(\(None Apply\))?\s*/i, '');
  const site = lines.slice(Math.max(first, 0), cutAt < 0 ? undefined : cutAt).map(strip).filter(Boolean);
  const prev = cutAt < 0 ? [] : lines.slice(cutAt).map(strip).filter(Boolean);
  let provisions = group(site).filter(l => !/^The lands, or a portion/.test(l)).map(text => ({ no: String(no), text }));
  let prevailing = group(prev).map(text => ({ no: String(no), text }));
  let missing = false;
  for (const { text } of [...provisions]) for (const [, n] of text.matchAll(/exception 900\.\d+\.10\s*\((\d+)\)/gi)) {
    if (seen.has(n)) continue;
    const more = readException(table, n, seen);
    provisions = provisions.concat(more.provisions); prevailing = prevailing.concat(more.prevailing); missing ||= more.missing;
  }
  return { provisions, prevailing, missing };
}

const clean = t => t.replace(/^\(\w+\)\s*/, '').replace(/\s*\[[^\]]*\]/g, '').replace(/[;.]?\s*(and)?\s*$/i, '').trim();
const plainNumber = (exc, re) => { // a provision that is nothing but one number, with no conditions
  const hits = exc.provisions.map(p => ({ p, hit: clean(p.text).match(re) })).filter(x => x.hit);
  return hits.length === 1 ? { value: +hits[0].hit[1], p: hits[0].p } : null;
};
const TOPIC = {
  rear: /rear yard|rear lot line|(minimum )?building setback/i,
  side: /side yard|side lot line|(minimum )?building setback/i,
  coverage: /coverage|lot covered/i,
  landscaping: /landscap/i,
  height: /height|storey/i,
  floor: /floor area/i,
  place: /located|front yard/i,
};
const FAMILY = {
  ancillary: /ancillary|accessory|detached (private )?garage|\bshed/i,
  deck: /platform|\bdeck|\bporch|10\.5\.40\.(50|60)/i,
  suite: /garden suite|ancillary|accessory/i,
  pool: /pool|ancillary|accessory/i,
};

// ---------- numbers the zone sets for the house ----------
export function houseSetbacks(site, ctx) {
  const { zone, frontage: label } = ctx.zone, z = ZN[zone], ref = n => `10.${z}.40.70(${n})`;
  const rearBase = ['R', 'RT'].includes(zone) ? 7.5 : Math.max(7.5, 0.25 * (site.depth ?? 0));
  const rear = { m: rearBase, ref: ref(2) };
  const semi = ctx.houseType === 'semi', row = ctx.houseType === 'row';
  let side = null, f = label || { R: 6, RD: 12, RS: 15, RT: 6, RM: 12 }[zone];
  if (zone === 'R' || zone === 'RT') side = 0.9;
  if (zone === 'RD') side = [[6, .6], [12, .9], [15, 1.2], [18, 1.5], [24, 1.8], [30, 2.4], [Infinity, 3]].find(([t]) => f < t)[1];
  if (zone === 'RS' && !row) { const r = semi ? f / 2 : f; side = [[6, .6], [12, .9], [15, 1.2], [Infinity, 1.5]].find(([t]) => r < t)[1]; }
  if (zone === 'RM' && !row) side = semi ? 1.5 : 1.2;
  const out = { rear, side: { m: side, ref: ref(3) }, frontage: f };
  const r = plainNumber(ctx.exception, /^The (?:required )?minimum rear yard setback is ([\d.]+) metres$/i);
  const s = plainNumber(ctx.exception, /^The (?:required )?minimum side yard setback is ([\d.]+) metres$/i);
  if (r) Object.assign(out.rear, { m: r.value, from: r.p });
  if (s) Object.assign(out.side, { m: s.value, from: s.p });
  return out;
}
function coverageLimit(ctx) {
  const e = plainNumber(ctx.exception, /^The (?:permitted )?maximum lot coverage is ([\d.]+) ?(?:%|percent)(?: of the lot area)?$/i);
  let max = e ? e.value : ctx.coverage, raised = false;
  if (max != null && max < 45 && ctx.suite) { max = 45; raised = true; }
  return { max: max ?? null, from: raised ? null : e?.p ?? null, raised };
}

// ---------- the checks ----------
export function check(site, ctx, p) {
  const checks = [], ring = g.ccw(g.rect(p)), shp = g.shape(ring), size = p.w * p.d;
  const add = (ref, title, o) => checks.push({ ref, title, status: 'unsure', topics: [], ...o });
  const least = (have, need, tol) => ({ status: have >= need - 5e-4 ? 'pass' : 'fail', tight: Math.abs(have - need) < tol - 5e-4 });
  const most = (have, need, tol = 0) => ({ status: have <= need + 5e-4 ? 'pass' : 'fail', tight: tol > 0 && Math.abs(have - need) < tol });

  const segs = f => site.edges.filter(f).map(e => e.seg), to = (r, s) => g.ringSegments(r, s);
  const isRear = e => e.role === 'rear', isSide = e => e.role === 'side', plain = e => e.kind === 'lot' || e.kind === 'unknown';
  const rearD = to(ring, segs(isRear));
  const sideLotD = to(ring, segs(e => isSide(e) && plain(e)));
  const sideStreetD = to(ring, segs(e => isSide(e) && e.kind === 'street'));
  const sideLaneD = to(ring, segs(e => isSide(e) && e.kind === 'lane'));
  const houseD = g.ringRing(ring, site.houseRing);
  const outside = size - g.area(g.clip(shp, site.lotShape));
  const overHouse = g.area(g.clip(shp, site.house.shape));
  const inFront = g.area(g.clip(shp, site.frontYard)), inRear = g.area(g.clip(shp, site.rearYard));
  const yard = inFront > 0.05 ? 'front' : inRear > (size - outside) * 0.97 - overHouse ? 'rear' : 'side';
  const house = houseSetbacks(site, ctx), cover = coverageLimit(ctx);
  const kept = site.others.filter(b => !ctx.removed?.has(b.id)), keptArea = kept.reduce((s, b) => s + b.area, 0);
  const attached = p.type === 'deck' && houseD < 0.3;
  const family = { deck: attached ? 'deck' : 'ancillary', shed: 'ancillary', garage: 'ancillary', pool: 'pool', suite: 'suite' }[p.type];
  const deckTop = p.type === 'deck' ? p.floor + 1.07 : null;   // floor plus a guard
  const height = p.type === 'deck' ? deckTop : p.height ?? 0;
  const narrow = site.frontageRange[0], wide = site.frontageRange[1];
  const fromNote = x => (x.from ? { from: x.from } : {});

  // The drawing itself
  if (outside > 0.02) add(null, 'Inside your lot', { status: 'fail', need: 'all of it on your lot', have: `${m2(outside)} is over the line`, fix: 'Move it back inside the lot lines.' });
  if (!attached && overHouse > 0.02) add(null, 'Clear of the house', { status: 'fail', need: 'no overlap', have: `${m2(overHouse)} overlaps`, fix: 'Move it off the house.' });
  const hit = kept.find(b => g.area(g.clip(shp, b.shape)) > 0.05);
  if (hit) add(null, 'Clear of what’s already there', { status: 'fail', need: 'no overlap', have: 'overlaps a building already on the lot', fix: 'Move it, or mark that building as coming down.' });

  // Front yard
  if (!attached) add('10.5.60.10(1)', 'Not in the front yard', { ...(yard === 'front' ? { status: 'fail', fix: 'Move it behind the front wall of the house.' } : { status: 'pass' }), need: 'behind the front wall', have: yard === 'front' ? 'partly in the front yard' : `in the ${yard} yard`, topics: ['place'] });

  const lane = () => {
    if (!site.lanes.length) return;
    const d = Math.min(...site.lanes.map(l => to(ring, l.slice(1).map((b, i) => [l[i], b]))));
    if (site.laneEdges.length || d < 5) add('10.5.60.20(4)', 'Distance from the middle of the lane', { ...least(d, 2.5, HOUSE_TOL), need: 'at least 2.5 m', have: m(d), fix: `Move it ${m(2.5 - d)} away from the lane.` });
  };
  const houseSide = (d, ref, title) => {
    if (house.side.m == null) return add(ref, title, { need: 'the side setback for the house', have: m(d), note: 'The side setback depends on the type of building on the lot.', topics: ['side'], principal: true });
    add(ref, title, { ...least(d, house.side.m, LOT_TOL), need: `at least ${m(house.side.m)}`, have: m(d), fix: `Move it ${m(house.side.m - d)} from the side lot line.`, note: `The side setback set for the house applies here (${house.side.ref}).`, topics: ['side'], principal: true, ...fromNote(house.side) });
    wideLot(d);
  };
  const wideLot = d => {
    if (ctx.zone.zone === 'RD' && house.frontage > 18) add('10.20.40.70(5)', 'Wider side setback on large lots', { need: '7.5 m past a certain depth', have: m(d), note: 'Your zone asks for lots over 18 m wide. Past a set depth, the house’s side setback grows to 7.5 m. Ask the City if that applies.', topics: ['side'] });
  };

  // Rear and side setbacks for sheds, garages, pools and standalone decks
  const h = height, big = h > 2.5 || size > 10;
  const ancillaryRear = () => {
    if (p.type === 'pool') {
      const ref = '10.5.60.20(8)';
      if (size <= 1) return add(ref, 'Distance from the rear lot line', { status: 'pass', need: 'none at 1 m² of water or less', have: m(rearD), topics: ['rear'] });
      if (site.through || site.corner) return add(ref, 'Distance from the rear lot line', { ...(rearD < 1.2 ? { status: 'fail', fix: `Move it at least ${m(1.2 - rearD)} from the rear lot line.` } : {}), need: site.through ? '1.2 m, or 25 m if a neighbour fronts on the rear street' : '1.2 m, or 3 m if a neighbour fronts on the side street', have: m(rearD), note: 'It depends which way the houses beside you face.', topics: ['rear'] });
      return add(ref, 'Distance from the rear lot line', { ...least(rearD, 1.2, LOT_TOL), need: 'at least 1.2 m', have: m(rearD), fix: `Move it ${m(1.2 - rearD)} from the rear lot line.`, topics: ['rear'] });
    }
    if (p.type === 'deck') {
      const need = Math.max(0.3, p.floor);
      return add('10.5.60.20(11)', 'Distance from the rear lot line', { ...least(rearD, need, LOT_TOL), need: `at least ${m(need)}`, have: m(rearD), fix: `Move it ${m(need - rearD)} from the rear lot line, or lower the floor.`, note: 'A standalone deck has to be as far from the line as its floor is high.', topics: ['rear'] });
    }
    const rearLane = site.edges.some(e => isRear(e) && e.kind === 'lane');
    if (p.type === 'garage' && ctx.zone.zone === 'R' && !site.through) {
      const need = rearLane ? 1 : 0;
      return add('10.10.60.20(1)', 'Distance from the rear lot line', { ...least(rearD, need, need ? LOT_TOL : 0), need: need ? 'at least 1 m from a lane' : 'none', have: m(rearD), fix: `Move it ${m(need - rearD)} from the lane.`, topics: ['rear'] });
    }
    if (p.type === 'garage' && rearLane && p.access === 'lane')
      return add('10.5.60.20(5)', 'Distance from the rear lot line', { ...least(rearD, 1, LOT_TOL), need: 'at least 1 m when you drive in from the lane', have: m(rearD), fix: `Move it ${m(1 - rearD)} from the lane.`, topics: ['rear'] });
    if (site.through) return add(p.type === 'garage' ? '10.5.60.20(5)' : '10.5.60.20(2)', 'Distance from the rear lot line', { ...(rearD < 0.3 ? { status: 'fail', fix: 'Move it away from the rear lot line.' } : {}), need: 'depends on the houses beside you', have: m(rearD), note: 'Your lot runs from street to street. If a neighbour’s house faces the rear street, your setback matches their front yard.', topics: ['rear'] });
    const deep = site.depth > 45, need = deep && big ? h / 2 : 0.3;
    const edge = big && Math.abs(site.depth - 45) < 0.5 && rearD < h / 2 && rearD >= 0.3;
    add('10.5.60.20(2)', 'Distance from the rear lot line', { ...least(rearD, need, LOT_TOL), ...(edge ? { status: 'unsure', tight: false } : {}), need: `at least ${m(need)}`, have: m(rearD), fix: `Move it ${m(need - rearD)} from the rear lot line.`,
      note: edge ? 'Your lot measures almost exactly 45 m deep, where a stricter setback starts. A survey will settle it.' : deep && big ? 'On lots deeper than 45 m, a taller or larger building needs half its own height.' : undefined, topics: ['rear'] });
  };
  const ancillarySide = () => {
    const isPool = p.type === 'pool', near = yard === 'side' || houseD < 1.8;
    const ref = isPool ? '10.5.60.20(9)' : p.type === 'deck' ? '10.5.60.20(11)' : '10.5.60.20(3)';
    const title = 'Distance from the side lot line', topics = ['side'];
    if (isPool && size <= 1) return add(ref, title, { status: 'pass', need: 'none at 1 m² of water or less', have: m(sideLotD), topics });
    if (p.type === 'deck') {
      const need = Math.max(0.3, p.floor), d = Math.min(sideLotD, sideStreetD, sideLaneD);
      return add(ref, title, { ...least(d, need, LOT_TOL), need: `at least ${m(need)}`, have: m(d), fix: `Move it ${m(need - d)} from the side lot line, or lower the floor.`, topics });
    }
    if (p.type === 'garage' && ctx.zone.zone === 'R') {
      const sd = Math.min(sideStreetD, sideLaneD);
      if (sd < Infinity) add('10.10.60.20(1)', 'Distance from the street or lane at the side', { ...least(sd, 1, LOT_TOL), need: 'at least 1 m', have: m(sd), fix: `Move it ${m(1 - sd)} from that line.`, topics });
      if (sideLotD < Infinity) add('10.10.60.20(1)', title, { status: 'pass', need: 'none beside a neighbour', have: m(sideLotD), topics });
      return;
    }
    if (sideLotD < Infinity) {
      if (near && !isPool) houseSide(sideLotD, ref, title);
      else {
        const wideZone = house.frontage >= 21 && big && !isPool;
        const base = wideZone ? h / 2 : 0.3, need = isPool ? Math.max(1.2, near ? house.side.m ?? 1.2 : 0.3) : base;
        add(ref, title, { ...least(sideLotD, need, LOT_TOL), need: `at least ${m(need)}`, have: m(sideLotD), fix: `Move it ${m(need - sideLotD)} from the side lot line.`, note: wideZone ? 'Where the zone asks for lots of 21 m or wider, it’s half the building’s height.' : undefined, topics });
      }
    }
    if (sideLaneD < Infinity) {
      const need = p.type === 'garage' && p.access === 'lane' ? 1 : isPool ? 1.2 : near ? house.side.m ?? 0.3 : 0.3;
      add(p.type === 'garage' ? '10.5.60.20(6)' : ref, 'Distance from the lane at the side', { ...least(sideLaneD, need, LOT_TOL), need: `at least ${m(need)}`, have: m(sideLaneD), fix: `Move it ${m(need - sideLaneD)} from the lane.`, topics });
    }
    if (sideStreetD < Infinity && site.corner) {
      if (p.type === 'garage' && p.access === 'side') add('10.5.60.20(6)', 'Distance from the side street', { ...least(sideStreetD, 6, LOT_TOL), need: 'at least 6 m when you drive in from the side street', have: m(sideStreetD), fix: `Move it ${m(6 - sideStreetD)} from the side street.`, topics });
      else if (isPool) { const need = (house.side.m ?? 0.9) + 1.5; add(ref, 'Distance from the side street', { ...least(sideStreetD, need, LOT_TOL), need: `at least ${m(need)}`, have: m(sideStreetD), fix: `Move it ${m(need - sideStreetD)} from the side street.`, note: 'The house’s side setback plus 1.5 m. A corner lot in an RD zone can need more.', topics, principal: true, ...fromNote(house.side) }); }
      else add(ref, 'Distance from the side street', { ...(sideStreetD < 0.3 ? { status: 'fail', fix: 'Move it away from the side street.' } : {}), need: 'often the front setback of the house around the corner', have: m(sideStreetD), note: 'If the house around the corner faces the side street, you have to match its required front yard.', topics });
    }
  };

  // Floor area, coverage, soft landscaping.
  // The City's outlines are traced from air photos, so they follow the roof. Only call a fail if it still fails with the eaves taken off.
  const keptEaves = kept.reduce((t, b) => t + roof(g.outer(b.shape)), 0), houseEaves = roof([site.houseRing]);
  const EAVES = 'Too close to call. The outlines on the City’s map follow the roof, so eaves can make a building look bigger than it is.';
  const floorTotal = () => {
    const total = keptArea + size, need = site.frontage >= 12 ? 60 : 40;
    const border = narrow < 12 && wide >= 12 && total > 40 && total <= 60;
    const eaves = total > need && total - keptEaves <= need;
    const deckOnly = p.type === 'deck' && total > need && keptArea <= need;
    add('10.5.60.50(2)', 'Floor area of all outbuildings', { ...most(total, need), ...(border || deckOnly || eaves ? { status: 'unsure' } : {}), need: `${need} m² at most`, have: m2(total), fix: `Make it ${m2(total - need)} smaller${keptArea > 1 ? ', or take down something that’s there' : ''}.`,
      note: border ? 'The limit is 40 m² under 12 m of frontage and 60 m² from 12 m up, and your lot is close to 12 m.' : deckOnly ? 'The bylaw doesn’t say if an open deck has “floor area”. Ask the City.' : eaves ? EAVES : keptArea > 1 ? `Includes ${m2(keptArea)} already on the lot.` : undefined, topics: ['floor'] });
  };
  const ancillaryCover = () => {
    const isR = ctx.zone.zone === 'R', limit = isR ? 5 : 10, total = (keptArea + size) / site.area * 100;
    const all = (site.house.area + keptArea + size) / site.area * 100;
    const garages = kept.filter(b => b.type === 'Garage').length + (p.type === 'garage' ? 1 : 0);
    const notGarage = (kept.filter(b => b.type !== 'Garage').reduce((s, b) => s + b.area, 0) + (p.type === 'garage' ? 0 : size)) / site.area * 100;
    const ref = isR ? '10.10.60.70(1)' : '10.5.60.70(1)';
    let o = most(total, limit), have = pctBy(total, limit), note = keptArea > 1 ? `Includes ${m2(keptArea)} already on the lot.` : undefined;
    if (o.status === 'fail' && ctx.suite) {
      o = { status: all <= 45 - COVER_TOL ? 'pass' : all - Math.max(COVER_TOL, (houseEaves + keptEaves) / site.area * 100) > 45 ? 'fail' : 'unsure' };
      note = `With a second unit in the house, the ${limit}% cap is lifted if everything together stays within 45%. You’re at ${pct(all)}.`;
    } else if (o.status === 'fail' && isR && garages && notGarage <= limit) {
      const fine = garages === 1 && (p.type !== 'garage' || (p.spaces ?? 1) <= (p.units ?? 1));
      o = { status: fine ? 'pass' : 'unsure' };
      if (fine) have = `${pct(notGarage)}, not counting the garage`;
      note = fine ? 'In the R zone, a garage with one parking space for each home doesn’t count.' : 'In the R zone, only one parking space for each home is left out of this total.';
    } else if (o.status === 'fail' && total - keptEaves / site.area * 100 <= limit) { o = { status: 'unsure' }; note = EAVES; }
    add(ref, 'Share of the lot under outbuildings', { ...o, need: `${limit}% at most`, have, fix: `Make it ${m2((total - limit) / 100 * site.area)} smaller.`, note, topics: ['coverage'] });
  };
  const totalCover = extra => {
    const ref = `10.${ZN[ctx.zone.zone]}.30.40(1)`;
    if (ctx.zone.zone === 'R') return;
    const total = (site.house.area + keptArea + extra) / site.area * 100;
    if (cover.max == null) return add(ref, 'Share of the lot under all buildings', { status: 'pass', need: 'no limit mapped here', have: pct(total), topics: ['coverage'], principal: true });
    const eaves = (houseEaves + keptEaves) / site.area * 100, close = total > cover.max - COVER_TOL && total - Math.max(COVER_TOL, eaves) <= cover.max, over = (total - cover.max) / 100 * site.area;
    const already = (site.house.area + keptArea) / site.area * 100 - eaves > cover.max;
    add(ref, 'Share of the lot under all buildings', { ...most(total, cover.max), ...(close ? { status: 'unsure' } : {}), need: `${cover.max}% at most`, have: pctBy(total, cover.max),
      fix: already ? 'The buildings already there use up the limit, so anything more needs a variance.' : `Make it ${m2(over)} smaller.`,
      note: close ? EAVES : cover.raised ? 'The limit is 45% because the house has a second unit.' : undefined, topics: ['coverage'], principal: true, ...(cover.from ? { from: cover.from } : {}) });
  };
  const softRear = (excluded, water = false) => {
    const ref = p.type === 'suite' ? '150.7.50.10(1)' : '10.5.50.10(3)', RY = site.rearYardArea - excluded;
    if (RY < 1) return;
    const need = narrow > 6 ? 50 : 25, border = narrow <= 6 && wide > 6;
    const taken = kept.reduce((s, b) => s + g.area(g.clip(b.shape, site.rearYard)), 0) + (water ? 0 : inRear - excluded);
    const room = RY - taken - RY * need / 100, paving = p.paving;
    const left = (RY - taken - (paving ?? 0)) / RY * 100;
    const o = room < 0 ? { status: 'fail' } : paving == null ? { status: 'unsure' } : most(paving, room);
    add(ref, 'Soft landscaping in the rear yard', { ...o, ...(border && o.status !== 'fail' && paving != null && left < 50 ? { status: 'unsure' } : {}), need: `at least ${need}%`, have: paving == null ? `${pct(left)} at best` : pct(left),
      fix: room < 0 ? `Make it ${m2(-room)} smaller, or take something else out of the yard.` : `Replace ${m2((paving ?? 0) - room)} of hard surface with planting or lawn.`,
      note: room >= 0 && paving == null ? `Passes if patios, paths and other decks behind the house add up to ${m2(room)} or less.` : water ? 'Pool water counts as soft landscaping.' : undefined, topics: ['landscaping'] });
  };
  const waterArea = () => add('10.5.60.70(2)', 'Share of the lot that is water', { ...most(size / site.area * 100, 15), need: '15% at most', have: pct(size / site.area * 100), fix: `Make it ${m2(size - site.area * 0.15)} smaller.`, topics: ['coverage'] });

  if (attached) attachedDeck();
  else if (p.type === 'suite') gardenSuite();
  else {
    ancillaryRear(); ancillarySide(); lane();
    if (p.type !== 'pool') {
      if (big && p.type !== 'deck') add('10.5.60.30(1)', 'Distance from the house', { ...least(houseD, 1.8, HOUSE_TOL), need: 'at least 1.8 m', have: m(houseD), fix: `Move it ${m(1.8 - houseD)} from the house, or keep it to 10 m² and 2.5 m tall.`, topics: [] });
      const maxH = houseD < 1.8 ? 2.5 : 4;
      add('10.5.60.40(2)', p.type === 'deck' ? 'Height, with a railing' : 'Height', { ...most(h, maxH), need: `${maxH} m at most`, have: m(h), fix: `Lower it by ${m(h - maxH)}.`, tight: maxH === 2.5 ? Math.abs(houseD - 1.8) < HOUSE_TOL : false, topics: ['height'] });
      if (houseD < 1.8) add('10.5.60.50(3)', 'Size this close to the house', { ...most(size, 10), ...(p.type === 'deck' && size > 10 ? { status: 'unsure' } : {}), need: '10 m² at most within 1.8 m', have: m2(size), fix: 'Shrink it to 10 m², or move it 1.8 m from the house.', note: p.type === 'deck' && size > 10 ? 'The bylaw doesn’t say if an open deck has “floor area”. Ask the City.' : undefined, topics: ['floor'] });
      floorTotal(); ancillaryCover(); totalCover(size);
    } else waterArea();
    softRear(0, p.type === 'pool');
  }

  function attachedDeck() {
    const R = house.rear.m, into = Math.min(2.5, R / 2), door = p.door ?? p.floor;
    if (p.floor > door + 0.2) add('10.5.40.50(3)', 'Upper-storey decks', { need: 'a deck at ground-floor level', have: `floor at ${m(p.floor)}`, note: 'Decks above the ground floor follow other rules that this tool doesn’t check.' });
    if (yard === 'front') return add('10.5.40.60(1)', 'Decks in the front yard', { need: 'depends on the neighbours’ front yards', have: 'in the front yard', note: 'The front setback is the average of the houses beside you, so this one needs a survey.', topics: ['place'], principal: true });
    if (yard === 'side') {
      const d = Math.min(sideLotD, sideLaneD);
      if (house.side.m != null && d < Infinity) { const need = Math.max(0.3, house.side.m - 1.5); add('10.5.40.60(1)', 'Distance from the side lot line', { ...least(d, need, LOT_TOL), need: `at least ${m(need)}`, have: m(d), fix: `Pull it in ${m(need - d)} from the side.`, topics: ['side'], principal: true, ...fromNote(house.side) }); }
      add('10.5.40.50(4)', 'Deck height', { ...most(p.floor, door), need: `no higher than the door, ${m(door)}`, have: m(p.floor), fix: `Lower it by ${m(p.floor - door)}.`, topics: ['height'] });
    } else {
      add('10.5.40.60(1)', 'Distance from the rear lot line', { ...least(rearD, R - into, LOT_TOL), need: `at least ${m(R - into)}`, have: m(rearD), fix: `Pull it in ${m(R - into - rearD)} from the rear.`, note: `The house has to be ${m(R)} from the rear lot line (${house.rear.ref}). A deck at ground-floor level can go ${m(into)} into that.`, topics: ['rear'], principal: true, ...fromNote(house.rear) });
      const strips = segs(isRear).map(([a, b]) => {   // the part of the lot within R of the rear lot line
        const l = g.len(g.sub(b, a)), t = [(b[0] - a[0]) / l, (b[1] - a[1]) / l], n = [-t[1], t[0]], at = (q, s, u) => [q[0] + t[0] * s + n[0] * u, q[1] + t[1] * s + n[1] * u];
        return g.shape([at(a, -200, 0), at(b, 200, 0), at(b, 200, R), at(a, -200, R)]);
      });
      const enc = g.clip(shp, g.join(...strips)), main = g.cut(shp, enc);
      const sd = mp => (g.area(mp) > 0.02 ? Math.min(...g.outer(mp).map(r => to(r, segs(e => isSide(e) && plain(e))))) : Infinity);
      const encD = sd(enc), mainD = sd(main), low = Math.max(0.3, p.floor);
      if (encD < Infinity) add('10.5.40.60(1)', 'Side distance near the back of the lot', { ...least(encD, low, LOT_TOL), need: `at least ${m(low)}`, have: m(encD), fix: `Pull it in ${m(low - encD)} from the side, or lower the floor.`, note: 'Inside the rear setback, a deck has to be as far from the side line as its floor is high.', topics: ['side'] });
      if (mainD < Infinity) {
        const own = to(site.houseRing, segs(e => isSide(e) && plain(e))), need = house.side.m;
        const relief = need == null || mainD >= need ? false : narrow < 9 ? mainD >= own - 0.1 : site.frontage <= 12.2 && mainD >= Math.max(need / 2, own) - 0.1;
        add('10.5.40.50(2)', 'Side distance beside the house', { ...(need == null || relief ? { status: 'unsure' } : least(mainD, need, LOT_TOL)), need: need == null ? 'the side setback for the house' : `at least ${m(need)}`, have: m(mainD), fix: `Pull it in ${m(need - mainD)} from the side.`,
          note: relief ? 'Under the usual number, but on a narrow lot an addition can sometimes line up with the existing house (10.5.40.71(4)). Ask the City if that covers your deck.' : `The house’s side setback applies here (${house.side.ref}).`, topics: ['side'], principal: true, ...fromNote(house.side) });
        wideLot(mainD);
      }
      const out = g.reach(ring, site.houseRing), far = out > 2.5 + 0.05;
      add('10.5.40.50(4)', 'Deck height by the house', { ...most(p.floor, door), need: `no higher than the door, ${m(door)}`, have: m(p.floor), fix: `Lower it by ${m(p.floor - door)}.`, topics: ['height'] });
      if (far) add('10.5.40.50(4)', 'Deck height past 2.5 m from the house', { ...most(p.floor, 1.2), need: '1.2 m at most', have: m(p.floor), fix: 'Step the deck down to 1.2 m, or keep it within 2.5 m of the rear wall.', topics: ['height'] });
      const mainA = g.area(g.cut(main, site.house.shape));
      totalCover(mainA / site.area > 0.05 ? mainA : 0);
      softRear(g.area(g.clip(enc, site.rearYard)));
    }
    if (sideStreetD < Infinity && sideStreetD < 6) add('10.5.40.50(2)', 'Distance from the side street', { need: 'depends on the corner', have: m(sideStreetD), note: 'Corner lots can need 3 m or more beside a street.', topics: ['side'], principal: true });
  }

  function gardenSuite() {
    const st = p.storeys ?? 1, gfa = size * st;
    if (site.laneEdges.length) add('150.7.20.1(2)', 'Garden suite or laneway suite', { need: 'a lot that doesn’t touch a lane', have: 'your lot touches a lane', note: 'Next to a lane this is a laneway suite, which has its own rules (150.8). The checks below don’t cover it.' });
    if (site.through) add('150.7.60.20(3)', 'Distance from the rear lot line', { ...(rearD < 1.5 ? { status: 'fail', fix: `Move it ${m(1.5 - rearD)} from the rear lot line.` } : {}), need: '1.5 m, or a neighbour’s front setback', have: m(rearD), note: 'Your lot runs from street to street. If a neighbour’s house faces the rear street, you have to match its front setback.', topics: ['rear'] });
    else {
      const deep = site.depth > 45, win = p.highWindows && h > 4 && site.edges.some(e => isRear(e) && plain(e));
      const need = Math.max(deep ? Math.max(1.5, h / 2) : 1.5, win ? 3 : 0);
      add('150.7.60.20(2)', 'Distance from the rear lot line', { ...least(rearD, need, LOT_TOL), need: `at least ${m(need)}`, have: m(rearD), fix: `Move it ${m(need - rearD)} from the rear lot line.`, note: win ? 'Rear windows above 4 m add 1.5 m.' : deep ? 'On lots deeper than 45 m, it’s half the height or 1.5 m, whichever is more.' : undefined, topics: ['rear'] });
    }
    const f = Math.min(3, site.frontage * 0.1), need = Math.max(p.openings ? 1.5 : 0.6, f), d = Math.min(sideLotD, sideLaneD);
    if (d < Infinity) add('150.7.60.20(5)', 'Distance from the side lot line', { ...least(d, need, LOT_TOL), need: `at least ${m(need)}`, have: m(d), fix: `Move it ${m(need - d)} from the side lot line.`, note: p.openings ? 'Doors or windows on a side wall raise this to 1.5 m or more.' : 'With no doors or windows on the side walls.', topics: ['side'] });
    if (sideStreetD < Infinity && site.corner) { const s = Math.max(1.5, house.side.m ?? 1.5); add('150.7.60.20(6)', 'Distance from the side street', { ...(sideStreetD < s ? { status: 'fail', fix: `Move it ${m(s - sideStreetD)} from the side street.` } : {}), need: `${m(s)}, or more if a house faces that street`, have: m(sideStreetD), note: 'If the house around the corner faces the side street, its front yard counts too.', topics: ['side'] }); }
    if (h <= 4) add('150.7.60.30(1)', 'Distance from the house', { ...least(houseD, 4, HOUSE_TOL), need: 'at least 4 m', have: m(houseD), fix: `Move it ${m(4 - houseD)} from the house.` });
    else add('150.7.60.30(1)', 'Distance from the house', { ...least(houseD, 7.5, HOUSE_TOL), ...(houseD >= 5 && houseD < 7.5 ? { status: 'unsure' } : {}), need: 'at least 7.5 m above 4 m tall', have: m(houseD), fix: `Move it ${m(7.5 - houseD)} from the house, or keep it to 4 m tall.`, note: houseD >= 5 && houseD < 7.5 ? 'It’s 5 m in one part of East York and the Beaches, between Coxwell and Victoria Park.' : undefined });
    const maxH = houseD < 7.5 ? 4 : 6.3;
    add('150.7.60.40(1)', 'Height', { ...most(h, maxH), need: `${maxH} m at most`, have: m(h), fix: maxH === 4 ? `Lower it by ${m(h - 4)}, or move it 7.5 m from the house.` : `Lower it by ${m(h - 6.3)}.`, tight: Math.abs(houseD - 7.5) < HOUSE_TOL && h > 4, topics: ['height'] });
    add('150.7.60.40(2)', 'Storeys', { ...most(st, 2), need: '2 at most', have: String(st), fix: 'Drop to two storeys.', topics: ['height'] });
    const maxG = st === 1 ? 60 : 120;
    add('150.7.60.50(4)', 'Floor area', { ...most(gfa, maxG), need: `${maxG} m² at most`, have: m2(gfa), fix: `Make it ${m2(gfa - maxG)} smaller.`, topics: ['floor'] });
    add('150.7.60.50(2)', 'Smaller than the house', { status: gfa < site.house.area ? 'pass' : 'unsure', need: 'less floor area than the house', have: `${m2(gfa)}, house covers ${m2(site.house.area)}`, note: gfa < site.house.area ? undefined : 'The City’s map shows the house’s footprint and not its floors. Compare with all its floors added up.', topics: ['floor'] });
    const all = (site.house.area + keptArea + size) / site.area * 100, anc = (keptArea + size) / site.area * 100, hs = site.house.area / site.area * 100;
    const fits = (a, o, w) => a <= 45 || (o <= 20 && (cover.max == null || w <= cover.max)), per = 100 / site.area;
    const sure = fits(all + COVER_TOL, anc + 0.5, hs + COVER_TOL), could = fits(all - Math.max(COVER_TOL, (houseEaves + keptEaves) * per), anc - Math.max(0.5, keptEaves * per), hs - Math.max(COVER_TOL, houseEaves * per)), close = !sure && could;
    add('150.7.60.70(1)', 'Share of the lot covered', { status: sure ? 'pass' : could ? 'unsure' : 'fail', need: '45% in total, or 20% for outbuildings', have: `${pct(all)} in total, ${pct(anc)} outbuildings`, fix: `Make it ${m2(Math.min((all - 45), Math.max(anc - 20, 0) || Infinity) / 100 * site.area)} smaller.`, note: close ? EAVES : undefined, topics: ['coverage'] });
    softRear(0);
  }

  applyException(checks, ctx, family, site);
  const order = { fail: 0, unsure: 1, pass: 2 };
  checks.sort((a, b) => order[a.status] - order[b.status]);
  return { checks, ring, facts: { rearD, sideLotD, sideStreetD, sideLaneD, houseD, yard, attached, size }, confirm: confirmList(p, attached, ctx) };
}

// An exception on the lot beats the general rule. If one of its provisions talks about
// the same thing as a check, the check can't be called a pass or a fail.
function applyException(checks, ctx, family, site) {
  const { missing } = ctx.exception;
  // Rules about a side line on a street only matter on a corner lot.
  const provisions = ctx.exception.provisions.filter(p => site.corner || p.text.includes('\n') || !/side (lot line|yard)[^;]*abut\w* a (street|road)/i.test(p.text));
  for (const c of checks) {
    if (c.from) { c.note = [`Your lot’s exception x${c.from.no} sets this number.`, c.note].filter(Boolean).join(' '); }
    if (missing) { c.status = 'unsure'; c.note = 'Your lot has an exception this tool couldn’t find in the bylaw.'; continue; }
    const about = provisions.filter(p => p !== c.from && c.topics.some(t => TOPIC[t].test(p.text)));
    if (!about.length) continue;
    const direct = about.filter(p => FAMILY[family].test(p.text) || (c.principal && !/front yard setback|front lot line/i.test(p.text.split('\n')[0])));
    if (direct.length) { c.status = 'unsure'; c.exception = direct; }
    else c.aside = about;
  }
}

// Rules that need a tape measure or a decision instead of a map.
function confirmList(p, attached, ctx) {
  const L = [];
  if (p.type === 'shed' || p.type === 'garage') {
    L.push(['10.5.60.40(4)', 'The top of any door is 2.5 m or lower.'], ['10.5.60.40(3)', 'It has one storey.'], ['10.5.60.1(2)', 'Nobody lives in it.'], ['10.5.60.1(3)', 'It has a kitchen or a washroom, but not both.'], ['10.5.60.60(1)', 'Eaves reach 0.3 m past the setback at most, and stay 0.15 m from the lot line.'], ['10.5.60.40(1)', 'Height is measured from the average ground level around it to its highest point.']);
  }
  if (p.type === 'deck' && !attached) L.push(['10.5.60.20(11)', 'At least half of its sides above the floor are open.'], ['10.5.60.40(5)', 'It isn’t on top of an outbuilding.']);
  if (attached) L.push(['10.5.40.60(3)', 'Stairs are 2 m wide or less and stay 0.6 m from every lot line.'], ['10.5.40.50(4)', 'You measured the floor height at the lowest ground under the deck.']);
  if (p.type === 'suite') L.push(['150.7.20.1(2)', 'It’s the only garden or laneway suite on the lot.'], ['150.7.80.1(2)', 'There’s room for two bicycles.']);
  return L;
}

// Moves the drawing to the nearest place where the fewest rules break.
export function findSpot(site, ctx, p, step = 0.25) {
  const xs = site.lot.map(q => q[0]), ys = site.lot.map(q => q[1]), rearFrom = Math.min(...g.outer(site.rearYard).flat().map(q => q[1]));
  let best = null;
  const angles = p.type === 'deck' ? [p.angle] : [...new Set([p.angle, site.houseAngle ?? 0])];
  const spin = [[p.w, p.d], ...(p.type === 'suite' || p.type === 'pool' || p.type === 'shed' ? [[p.d, p.w]] : [])];
  for (const [w, d] of spin) for (const angle of angles)
    for (let y = Math.max(rearFrom, Math.min(...ys)); y <= Math.max(...ys); y += step)
      for (let x = Math.min(...xs); x <= Math.max(...xs); x += step) {
        if (!g.inside([x, y], site.lot)) continue;
        const q = { ...p, x, y, w, d, angle }, ring = g.rect(q);
        if (!ring.every(c => g.inside(c, site.lot))) continue;
        if (g.ringRing(ring, site.houseRing) === 0 && p.type !== 'deck') continue;
        const r = check(site, ctx, q);
        const count = s => r.checks.filter(c => c.status === s).length;
        const score = count('fail') * 100 + count('unsure') * 10 + r.checks.filter(c => c.tight).length * 3 + Math.hypot(x - p.x, y - p.y) * 0.05 + (w === p.w ? 0 : 0.5);
        if (!best || score < best.score) best = { score, p: q, fails: count('fail') };
      }
  return best;
}
