// Invented merchants for the practice desk and the tests. The same simulator feeds both.
import { addBusinessDays, addDays, later } from './dates.js';
import { applies } from './engine.js';

export function rng(seed) { return () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

const SHOPS = ['Moth & Lantern Books', 'Tidewrack Surf Supply', 'Paperclip Weddings', 'Nine Kettles Tea', 'Gravel Bee Honey', 'Odd Sock Outlet', 'Pocket Orchard', 'Velvet Anvil Tattoo', 'Second Breakfast Diner', 'Lumen & Loaf', 'Quiet Drum Studio', 'Pixel Ferret Games', 'Cobblestone Vapes', 'Hollow Pine Outfitters', 'Marmalade Cycles', 'Blue Heron Tickets', 'Tin Whistle Toys', 'Fennel Street Pharmacy', 'North Dock Remittance', 'Saltbox Rentals', 'Juniper Night Market', 'Brass Turtle Pawn', 'Copper Kite Travel', 'Dandelion Tutors'];
const PEOPLE = ['Ines Calder', 'Theo Marsh', 'Priya Lund', 'Owen Tallis', 'Mara Quill', 'Jonah Reyes', 'Sefa Brandt', 'Lucy Okoro', 'Emil Hart', 'Nadia Voss'];
export const TEAM = ['Rowan', 'Amina', 'Felix'];

/** Plays one merchant through the playbook up to `now`, with every step done properly. */
export function simulate(rand, steps, { id, name, opened, now, pace = 1, high = false, set }) {
  const pick = a => a[Math.floor(rand() * a.length)], add = (d, n) => addBusinessDays(d, n, set?.holidays ?? 'us');
  const legalName = `${name} ${pick(['LLC', 'Inc.', 'Ltd.'])}`, a = pick(PEOPLE), b = pick(PEOPLE.filter(p => p !== a)), solo = rand() < .5;
  const c = { id, name, legalName, opened, owner: pick(TEAM), contact: a, email: `${a.split(' ')[0].toLowerCase()}@example.com`, online: rand() < .8, history: rand() < .55, high, notes: '', steps: {}, log: [],
    owners: solo ? [{ name: a, pct: 100, control: true, checked: false }] : [{ name: a, pct: 60, control: true, checked: false }, { name: b, pct: 40, control: false, checked: false }] };
  const wait = days => Math.max(0, Math.round(days * pace * (.3 + rand() * .9)));
  const reviewer = pick(TEAM);
  for (const s of steps) {
    if (!applies(s, c)) continue;
    const deps = steps.filter(d => s.after.includes(d.id) && applies(d, c));
    if (deps.some(d => !c.steps[d.id]?.done)) continue;
    const ready = later(opened, ...deps.map(d => c.steps[d.id].done)), r = {};
    let done;
    if (s.who === 'us') done = add(ready, wait(s.days));
    else {
      const asked = add(ready, rand() < .75 * (2 - pace) ? 0 : 1), received = add(asked, Math.max(1, wait(s.days)));
      if (asked > now) continue;
      r.asked = asked; if (received <= now) r.received = received;
      done = add(received, rand() < .6 ? 0 : 1);
    }
    if (done <= now) {
      Object.assign(r, { done, by: s.role === 'second' ? pick(TEAM.filter(t => t !== reviewer)) : s.role === 'decision' ? reviewer : c.owner, evidence: `Practice folder / ${s.name}` });
      if (s.name_on) r.nameOn = legalName;
      if (s.maxAge && s.who !== 'us') r.docDate = addDays(r.received, -Math.floor(rand() * 40) - 1);
      if (s.expires) r.expires = addDays(done, 200 + Math.floor(rand() * 400));
      if (s.role === 'ids') c.owners.forEach(o => { o.checked = true; });
    }
    if (Object.keys(r).length) c.steps[s.id] = r;
  }
  return c;
}

export function practiceDesk(steps, now, set) {
  const rand = rng(41), cases = [], back = [160, 148, 139, 126, 117, 104, 92, 81, 74, 66, 60, 52, 47, 41, 36, 15, 12, 10, 8, 6, 5, 3, 1, 27];
  SHOPS.forEach((name, i) => {
    let opened = addDays(now, -back[i]);
    opened = addBusinessDays(addDays(opened, -1), 1, set?.holidays);
    if (opened > now) opened = now;
    cases.push(simulate(rand, steps, { id: `p${i + 1}`, name, opened, now, set, pace: i < 8 ? 1.5 : i < 15 ? 1.15 : 1.1, high: ['Cobblestone Vapes', 'Fennel Street Pharmacy', 'North Dock Remittance', 'Brass Turtle Pawn', 'Pixel Ferret Games'].includes(name) }));
  });
  const get = n => cases.find(c => c.name.startsWith(n)), done = (c, id) => c.steps[id]?.done && c.steps[id];
  // Mistakes for the checks to find
  const marmalade = get('Marmalade'); if (done(marmalade, 'bank')) marmalade.steps.bank.nameOn = 'Marmalade Holdings LLC';
  const heron = get('Blue Heron'); heron.owners = [{ name: 'Mara Quill', pct: 45, control: true, checked: true }, { name: 'Jonah Reyes', pct: 20, control: false, checked: false }];
  const pocket = get('Hollow Pine'); if (done(pocket, 'sanctions')) delete pocket.steps.sanctions.evidence;
  const dandy = get('Tin Whistle'); if (done(dandy, 'registration')) dandy.steps.registration.nameOn = dandy.legalName.toUpperCase().replace('LLC', 'L.L.C.');
  const kite = get('Dandelion'); kite.closed = { on: addBusinessDays(kite.opened, 9, set?.holidays), as: 'declined', why: 'Sells a product our acquiring bank doesn’t allow.' };
  for (const id of Object.keys(kite.steps)) if (['decision', 'agreement', 'setup', 'test', 'live', 'second'].includes(id)) delete kite.steps[id];
  // Work that has fallen behind, and one sign-off that came too soon
  const reopen = (c, id, from) => { const r = c.steps[id]; if (!r) return; delete r.done; delete r.received; delete r.by; delete r.evidence; if (from) r.asked = from; else if (steps.find(s => s.id === id).who === 'us') delete c.steps[id]; };
  const tin = get('Tin Whistle'), north = get('North Dock'), fennel = get('Fennel Street');
  tin.online = true; reopen(tin, 'website'); reopen(tin, 'pci', tin.opened); delete tin.steps.decision;
  reopen(north, 'registration', north.opened);
  delete fennel.steps.license; fennel.steps.decision = { done: addBusinessDays(fennel.opened, 5, set?.holidays), by: 'Rowan', evidence: 'Approved, 20,000 a month, 10% reserve for 90 days' };
  if (fennel.steps.decision.done > now) delete fennel.steps.decision;
  const issues = [
    { id: 'i1', title: 'Bank letters keep arriving in a holding company’s name', caseId: marmalade.id, merchant: marmalade.name, rule: 'name-mismatch', found: addDays(now, -6), due: addDays(now, 5), owner: 'Amina', cause: 'The request doesn’t say whose name must be on the account.', fix: '', closed: null },
    { id: 'i2', title: 'Bank asks us twice for the same terminated merchant lookup', caseId: null, merchant: '', rule: null, found: addDays(now, -20), due: addDays(now, -3), owner: 'Felix', cause: 'We send the owner list as a second message.', fix: '', closed: null },
    { id: 'i3', title: 'Website review started only after documents arrived', caseId: null, merchant: '', rule: 'late-us', found: addDays(now, -48), due: addDays(now, -34), owner: 'Rowan', cause: 'The old checklist listed it after the bank letter, so people waited.', fix: 'Website review now depends only on the application, and starts the same day.', closed: addDays(now, -36) },
  ];
  return { cases, issues };
}
