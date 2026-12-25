// Saves two separate desks in this browser: the practice one and the person's own. Nothing is sent anywhere.
import { SETTINGS } from './engine.js';
import { PLAYBOOK, cleanPlaybook } from './playbook.js';
import { isDate } from './dates.js';

const KEY = 'onboarding-desk:v1:';
export const emptyDesk = () => ({ cases: [], issues: [], steps: cleanPlaybook(PLAYBOOK), changes: [], set: { ...SETTINGS }, edited: false, backup: null });

const text = (v, n = 400) => typeof v === 'string' ? v.slice(0, n) : typeof v === 'number' ? String(v) : '';
const date = v => isDate(v) ? v : null;
const list = v => Array.isArray(v) ? v.filter(x => x && typeof x === 'object') : [];
const within = (v, lo, hi, d) => Number.isFinite(+v) && v !== null && v !== '' ? Math.min(hi, Math.max(lo, Math.round(+v))) : d;

/** Checks every value in a saved or uploaded desk, so a damaged file can't break the page. */
export function cleanDesk(raw, now) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.cases) || !Array.isArray(raw.steps)) throw new Error('This file isn’t an Onboarding desk backup.');
  const steps = cleanPlaybook(raw.steps), ids = new Set(), s = raw.set || {};
  if (!steps.length) throw new Error('The playbook in this file is empty.');
  const id = (v, p) => { let x = /^[\w-]{1,40}$/.test(v) && !ids.has(v) ? v : null; for (let i = 1; !x; i++) if (!ids.has(p + i)) x = p + i; ids.add(x); return x; };
  return {
    cases: list(raw.cases).filter(c => text(c.name).trim()).map(c => {
      const st = {};
      for (const step of steps) {
        const r = c.steps?.[step.id]; if (!r || typeof r !== 'object') continue;
        const o = {};
        for (const k of ['asked', 'received', 'done', 'docDate', 'expires', 'naOn']) if (date(r[k])) o[k] = r[k];
        for (const k of ['evidence', 'nameOn', 'by', 'naReason']) if (r[k]) o[k] = text(r[k], 1000);
        if (r.na) { o.na = true; o.naOn ||= now; } if (r.undated && o.done) o.undated = true;
        if (Object.keys(o).length) st[step.id] = o;
      }
      return { id: id(c.id, 'c'), name: text(c.name, 120).trim(), legalName: text(c.legalName, 160), opened: date(c.opened) || now, owner: text(c.owner, 60), contact: text(c.contact, 80), email: text(c.email, 120), online: !!c.online, history: !!c.history, high: !!c.high, notes: text(c.notes, 4000), steps: st,
        owners: list(c.owners).map(o => ({ name: text(o.name, 80), pct: Math.min(1000, Math.max(0, +o.pct || 0)), control: !!o.control, checked: !!o.checked })),
        log: list(c.log).filter(l => date(l.on)).map(l => ({ on: l.on, what: text(l.what) })).slice(-200),
        ...(c.closed && date(c.closed.on) ? { closed: { on: c.closed.on, as: c.closed.as === 'withdrawn' ? 'withdrawn' : 'declined', why: text(c.closed.why) } } : {}) };
    }),
    issues: list(raw.issues).filter(i => text(i.title).trim()).map(i => ({ id: id(i.id, 'i'), title: text(i.title, 200), merchant: text(i.merchant, 120), caseId: text(i.caseId, 40) || null, rule: text(i.rule, 40) || null, found: date(i.found) || now, due: date(i.due), owner: text(i.owner, 60), cause: text(i.cause, 1000), fix: text(i.fix, 1000), closed: date(i.closed) })),
    steps, changes: list(raw.changes).filter(x => date(x.on)).map(x => ({ on: x.on, what: text(x.what) })).slice(-200),
    set: { holidays: s.holidays === 'none' ? 'none' : 'us', target: within(s.target, 1, 250, SETTINGS.target), askWithin: within(s.askWithin, 1, 30, SETTINGS.askWithin), reviewWithin: within(s.reviewWithin, 1, 30, SETTINGS.reviewWithin) },
    edited: !!raw.edited, backup: date(raw.backup), made: date(raw.made),
  };
}
export function load(which, now, storage = localStorage) {
  const t = storage.getItem(KEY + which);
  return t ? cleanDesk(JSON.parse(t), now) : null;
}
export const save = (which, desk, storage = localStorage) => storage.setItem(KEY + which, JSON.stringify(desk));
export const lastUsed = (storage = localStorage) => storage.getItem(KEY + 'which') === 'mine' ? 'mine' : 'practice';
export const setLastUsed = (w, storage = localStorage) => storage.setItem(KEY + 'which', w);
