// Reads and writes the CSV files Notion, Attio, Sheets and Excel use.
import { parseDate, usDate, isDate } from './dates.js';
import { applies, audit, nextUp, phase, secretIn, dayStrip } from './engine.js';

export function parseCsv(text) {
  text = String(text).replace(/^\uFEFF/, '');
  const first = text.split(/\r?\n/, 1)[0].replace(/"[^"]*"/g, '');
  const sep = [',', ';', '\t'].map(s => [first.split(s).length, s]).sort((a, b) => b[0] - a[0])[0][1];
  const rows = [[]]; let cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) { if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false; } else cell += ch; }
    else if (ch === '"' && !cell) quoted = true;
    else if (ch === sep) { rows.at(-1).push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; rows.at(-1).push(cell); cell = ''; rows.push([]); }
    else cell += ch;
  }
  rows.at(-1).push(cell);
  const full = rows.filter(r => r.some(x => x.trim()));
  return { head: (full[0] || []).map(h => h.trim()), rows: full.slice(1).map(r => r.map(x => x.trim())) };
}
// A cell that starts with = + - or @ runs as a formula in Excel, so it gets a leading apostrophe.
const cell = v => { let t = String(v ?? ''); if (/^[=+\-@\t\r]/.test(t)) t = "'" + t; return /[",\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
export const toCsv = rows => '\uFEFF' + rows.map(r => r.map(cell).join(',')).join('\r\n') + '\r\n';

export const FIELDS = [
  ['name', 'Merchant name', /^(merchant|merchant name|name|company|account|business|client|customer|record|title|dba|trading name)$/],
  ['legalName', 'Legal name', /legal|registered name|entity name/], ['opened', 'Date opened', /opened|created|start|applied|submitted|date added/],
  ['owner', 'Handled by', /owner|assignee|assigned|handled|analyst|rep\b/], ['contact', 'Contact name', /contact(?!.*mail)/], ['email', 'Contact email', /e-?mail/],
  ['online', 'Sells online', /online|e-?com/], ['history', 'Has processed before', /processed before|existing processor|history/], ['high', 'High risk', /high.?risk|^risk/], ['notes', 'Notes', /note|comment/],
];
const HINTS = { application: /applicat/, fit: /mcc|prohibit|restricted|category code/, registration: /registration|articles|incorporat/, tax: /\btax|ein\b/, address: /address/, owners: /beneficial|ubo|ownership|owners/, ids: /\bids?\b|identity|kyc/, sanctions: /sanction|ofac|screen/, terminated: /match\b|terminated|vmss|tmf/, bank: /bank|void/, statements: /statement/, website: /website|site review/, license: /licen[cs]e/, pci: /\bpci\b|saq/, decision: /decision|underwrit|approv|risk review/, second: /second/, agreement: /agreement|contract/, setup: /set ?up|provision/, test: /\btest/, live: /\blive\b|launch/ };

/** First guess at what each column means. The person can change every one. */
export function guessMap(head, steps) {
  const used = new Set();
  const take = k => used.has(k) ? null : (used.add(k), k);
  const exact = head.map(h => { const s = steps.find(x => x.name.toLowerCase() === h.toLowerCase()); return s ? take('step:' + s.id) : null; });
  return head.map((h, i) => {
    if (exact[i]) return exact[i];
    const t = h.toLowerCase();
    if (/^(waiting on|next step|due|business days open|problems found|status)$/.test(t)) return '';
    for (const [k, , re] of FIELDS) if (re.test(t) && !(k === 'owner' && /owners|ownership|beneficial/.test(t)) && take(k)) return k;
    for (const s of [...steps].reverse()) if (HINTS[s.id]?.test(t) && take('step:' + s.id)) return 'step:' + s.id;
    return '';
  });
}
/** Works out from the data whether 03/04/2026 is March or April. Null means either could be right. */
export function dayFirst(rows) {
  let a = 0, b = 0, any = 0;
  for (const r of rows) for (const v of r) { const m = v.match(/^(\d{1,2})[/.-](\d{1,2})[/.-]\d{2,4}\b/); if (m) { any++; if (+m[1] > 12) a++; if (+m[2] > 12) b++; } }
  return a && !b ? true : b && !a ? false : any ? null : false;
}
const YES = /^(yes|y|true|done|complete|completed|received|approved|verified|x|✓|✔|☑|1|ok|passed|signed|live)$/i, NA = /^(n\/?a|not needed|not applicable|not required)$/i, HIGH = /^(high|elevated|high risk)$/i;
const NO = /^(|no|n|false|0|-|pending|todo|to do|not started|open|in progress|missing|requested|waiting)$/i;

/** Turns rows into cases without saving them, and reports every value it couldn't read.
 *  With `source`, merchants already live don't get blamed for steps the old tracker had no column for. */
export function readRows({ head, rows }, map, steps, now, isDayFirst = false, source = '') {
  const live = steps.find(s => s.role === 'live'), untracked = steps.filter(s => !map.includes('step:' + s.id));
  const cases = [], skipped = [], notes = [];
  rows.forEach((row, i) => {
    const line = i + 2, c = { steps: {} };
    head.forEach((h, j) => {
      const to = map[j]; let v = (row[j] ?? '').replace(/^'(?=[=+\-@])/, '');
      if (!to) return;
      const secret = secretIn(v);
      if (secret) { notes.push(`Row ${line}, ${h}: looked like ${secret}, so it was left out.`); return; }
      if (to.startsWith('step:')) {
        const id = to.slice(5), d = parseDate(v, isDayFirst);
        if (d) c.steps[id] = { done: d };
        else if (YES.test(v)) c.steps[id] = { done: now, undated: true };
        else if (NA.test(v)) c.steps[id] = { na: true, naOn: now, naReason: '' };
        else if (!NO.test(v)) notes.push(`Row ${line}, ${h}: “${v.slice(0, 40)}” isn’t a date or a yes, so the step stays open.`);
      } else if (to === 'opened') { const d = parseDate(v, isDayFirst); if (d) c.opened = d; else if (v) notes.push(`Row ${line}, ${h}: “${v.slice(0, 40)}” isn’t a date.`); }
      else if (['online', 'history', 'high'].includes(to)) { if (v) c[to] = YES.test(v) || (to === 'high' && HIGH.test(v)); }
      else if (v) c[to] = v;
    });
    if (!c.name) { skipped.push(line); return; }
    if (!c.opened) {
      c.opened = Object.values(c.steps).filter(s => s.done && !s.undated).map(s => s.done).sort()[0] || now;
      notes.push(`Row ${line}: no opening date for ${c.name}, so ${c.opened === now ? 'today' : 'its earliest finished step'} was used.`);
    }
    if (source && live && c.steps[live.id]?.done) for (const s of untracked) c.steps[s.id] = { na: true, naOn: c.opened, naReason: `Not tracked in ${source}` };
    cases.push(c);
  });
  return { cases, skipped, notes };
}
/** Adds new merchants and fills in existing ones by name. Details already in the desk are kept; imported dates win. */
export function mergeCases(existing, incoming, makeId) {
  const out = structuredClone(existing); let added = 0, updated = 0;
  const key = n => n.trim().toLowerCase();
  for (const c of incoming) {
    const hit = out.find(x => key(x.name) === key(c.name));
    if (!hit) { out.push({ legalName: '', owner: '', contact: '', email: '', online: true, history: false, high: false, notes: '', owners: [], log: [], ...structuredClone(c), id: makeId() }); added++; continue; }
    const { steps, ...rest } = structuredClone(c);
    Object.assign(hit, rest);
    for (const [id, r] of Object.entries(steps)) if (!(r.undated && hit.steps[id]?.done) && !(r.na && (hit.steps[id]?.na || hit.steps[id]?.done))) hit.steps[id] = { ...hit.steps[id], ...(r.done && !r.undated ? { undated: undefined } : {}), ...r };
    updated++;
  }
  return { cases: out, added, updated };
}
export function casesCsv(cases, steps, now, set) {
  const yes = b => b ? 'Yes' : 'No', who = { us: 'Us', merchant: 'Merchant', partner: 'Partner' };
  return toCsv([['Merchant', 'Legal name', 'Status', 'Date opened', 'Handled by', 'Contact name', 'Contact email', 'Sells online', 'Has processed before', 'High risk', 'Waiting on', 'Next step', 'Due', 'Business days open', 'Problems found', ...steps.map(s => s.name)],
    ...cases.map(c => { const n = phase(c, steps) === 'open' ? nextUp(c, steps, now, set)[0] : null; return [c.name, c.legalName, { open: 'Open', live: 'Live', declined: 'Declined', withdrawn: 'Withdrawn' }[phase(c, steps)], usDate(c.opened), c.owner, c.contact, c.email, yes(c.online), yes(c.history), yes(c.high), n ? who[n.ball] : '', n?.step.name, usDate(n?.due), dayStrip(c, steps, now, set).length, audit(c, steps, now, set).length,
      ...steps.map(s => { const r = c.steps[s.id] || {}; return r.done ? (r.undated ? 'Yes' : usDate(r.done)) : r.na || !applies(s, c) ? 'N/A' : ''; })]; })]);
}
export const issuesCsv = issues => toCsv([['Problem', 'Merchant', 'Found', 'Fix owner', 'Deadline', 'Closed', 'Cause', 'What changed'], ...issues.map(i => [i.title, i.merchant, usDate(i.found), i.owner, usDate(i.due), usDate(i.closed), i.cause, i.fix])]);
export { isDate };
