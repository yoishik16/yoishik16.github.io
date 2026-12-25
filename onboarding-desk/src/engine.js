// Works out where every case stands and what is wrong with it. No page code in here, so it can all be tested.
import { addBusinessDays, addDays, businessDays, daysBetween, isBusinessDay, later, say } from './dates.js';

export const SETTINGS = { holidays: 'us', target: 20, askWithin: 1, reviewWithin: 2 };
const rec = (c, s) => c.steps?.[s.id] || {};
export const applies = (s, c) => s.when === 'always' || !!c[s.when];
export const byRole = (steps, role) => steps.find(s => s.role === role);
const finishedOn = r => r.done || (r.na ? r.naOn : null) || null;
const finished = r => !!(r.done || r.na);

export const liveOn = (c, steps) => { const l = byRole(steps, 'live'); return l ? rec(c, l).done || null : null; };
export const phase = (c, steps) => c.closed ? c.closed.as : liveOn(c, steps) ? 'live' : 'open';

/** Everything the screen needs to know about one step of one case. */
export function stepState(s, c, steps, now, set = SETTINGS) {
  const r = rec(c, s);
  if (!applies(s, c)) return { state: 'skip' };
  if (r.na) return { state: 'na' };
  if (r.done) return { state: 'done', on: r.done };
  const deps = steps.filter(d => s.after.includes(d.id) && applies(d, c));
  const open = deps.filter(d => !finished(rec(c, d)));
  const outside = s.who !== 'us';
  if (open.length && !r.asked && !r.received) return { state: 'blocked', by: open };
  const ready = later(c.opened, ...deps.map(d => finishedOn(rec(c, d))));
  const due = (from, n) => addBusinessDays(from, n, set.holidays);
  let out;
  if (!outside) out = { state: 'todo', ball: 'us', since: ready, due: due(ready, s.days) };
  else if (r.received) out = { state: 'review', ball: 'us', since: r.received, due: due(r.received, set.reviewWithin) };
  else if (r.asked) out = { state: 'waiting', ball: s.who, since: r.asked, due: due(r.asked, s.days) };
  else out = { state: 'ask', ball: 'us', since: ready, due: due(ready, set.askWithin) };
  out.late = now > out.due ? businessDays(out.due, now, set.holidays) : 0;
  return out;
}

/** Who had the next move at the end of day d: us, merchant or partner. Any work open for us makes it our day.
 *  'unknown' means a step was finished without recording when it was asked for, so nobody can be blamed for the day. */
export function ballOn(c, steps, d) {
  let merchant = false, partner = false, unknown = false;
  for (const s of steps) {
    if (!applies(s, c)) continue;
    const r = rec(c, s), end = finishedOn(r);
    if (end && end <= d) continue;
    const wait = r.asked && r.asked <= d && !(r.received && r.received <= d);
    if (s.who !== 'us' && wait) { if (s.who === 'merchant') merchant = true; else partner = true; continue; }
    if (r.received && r.received <= d) return 'us';
    const ready = steps.every(x => {
      if (!s.after.includes(x.id) || !applies(x, c)) return true;
      const e = finishedOn(rec(c, x)); return e && e <= d;
    });
    if (ready && r.done && (r.undated || (s.who !== 'us' && !r.asked))) { unknown = true; continue; }
    if (ready) return 'us';
  }
  return unknown ? 'unknown' : merchant ? 'merchant' : partner ? 'partner' : 'us';
}

/** One entry for each business day from opening to go-live, closing or today. */
export function dayStrip(c, steps, now, set = SETTINGS) {
  const end = c.closed?.on || liveOn(c, steps) || now;
  const out = [];
  for (let d = c.opened; d < end && out.length < 400; d = addDays(d, 1)) {
    const next = addDays(d, 1);
    if (isBusinessDay(next, set.holidays)) out.push({ day: next, ball: ballOn(c, steps, d) });
  }
  return out;
}
export const split = strip => strip.reduce((a, x) => (a[x.ball]++, a), { us: 0, merchant: 0, partner: 0, unknown: 0 });

/** The most urgent thing to do next on a case, and who has to do it. */
export function nextUp(c, steps, now, set = SETTINGS) {
  const live = steps.map(s => ({ step: s, ...stepState(s, c, steps, now, set) })).filter(x => x.ball);
  live.sort((a, b) => a.due.localeCompare(b.due) || (a.ball === 'us' ? -1 : 1));
  return live;
}

const FORMS = [[/\blimited liability (company|co)\b/g, 'llc'], [/\blimited\b/g, 'ltd'], [/\bincorporated\b/g, 'inc'], [/\bcorporation\b/g, 'corp'], [/\bcompany\b/g, 'co']];
/** Two spellings of the same legal name come out equal; a different company type does not. */
export function plainName(n) {
  let t = String(n || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/&/g, ' and ').replace(/['’.]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/^the /, '');
  for (const [a, b] of FORMS) t = t.replace(a, b);
  return t.replace(/\b(l l c)\b/g, 'llc');
}

const people = list => list.map(o => o.name || 'someone without a name').join(' and ');
export const RULES = {
  'live-early': ['stop', 'Went live with steps still open'],
  'decided-early': ['stop', 'Signed off before the file was complete'],
  'same-approver': ['stop', 'Both approvals came from one person'],
  'name-mismatch': ['stop', 'A document shows a different business name'],
  'owner-gap': ['stop', 'Ownership doesn’t add up'],
  'owner-unchecked': ['stop', 'An owner’s ID wasn’t checked'],
  'expired': ['stop', 'A document has expired or is too old'],
  'no-proof': ['fix', 'Ticked off with nothing to back it up'],
  'no-reason': ['fix', 'Skipped without a reason'],
  'odd-dates': ['fix', 'The dates can’t be right'],
  'late-us': ['late', 'Late on our side'],
  'late-them': ['late', 'Late reply, needs a chase'],
};

/** Reads one case and returns every problem with the facts that prove it. */
export function audit(c, steps, now, set = SETTINGS) {
  const out = [];
  const add = (rule, step, facts, fix) => out.push({ rule, level: RULES[rule][0], caseId: c.id, step: step?.id || null, facts, fix });
  if (c.closed) return out;
  const use = steps.filter(s => applies(s, c));
  const decision = byRole(use, 'decision'), second = byRole(use, 'second'), live = byRole(use, 'live');
  const decidedOn = decision && rec(c, decision).done, wentLive = live && rec(c, live).done;

  for (const s of use) {
    const r = rec(c, s);
    if (r.na) {
      if (!String(r.naReason || '').trim()) add('no-reason', s, [`${s.name} is marked not needed, and the reason is blank.`], 'Write why it isn’t needed, or put the step back.');
      continue;
    }
    // Order: the step is done, but something it depends on wasn't.
    if (r.done && !r.undated) {
      const early = (s === live ? use.filter(x => x !== s) : use.filter(x => s.after.includes(x.id)))
        .filter(d => { const x = rec(c, d); return !finished(x) || (x.done && !x.undated && x.done > r.done); });
      if (early.length) {
        const facts = [`${s.name} was finished on ${say(r.done)}.`, ...early.map(d => { const x = rec(c, d); return x.done ? `${d.name} wasn’t finished until ${say(x.done)}.` : `${d.name} is still open.`; })];
        if (s === live) add('live-early', s, facts, 'Pause payouts or finish the open steps today, then log why it happened.');
        else if (s === decision || s === second) add('decided-early', s, facts, 'Finish the open steps, then have the decision confirmed again.');
        else add('odd-dates', s, facts, 'Correct the dates, or note why the order changed.');
      }
    }
    // Proof
    if (r.done) {
      const gaps = [];
      if (s.proof && !String(r.evidence || '').trim()) gaps.push('no proof is recorded');
      if (s.maxAge && s.who !== 'us' && !r.docDate) gaps.push('the document has no date');
      if (s.name_on && !String(r.nameOn || '').trim()) gaps.push('the name on the document wasn’t typed in');
      if (s.expires && !r.expires) gaps.push('the expiry date is blank');
      if ((s === decision || s === second) && !String(r.by || '').trim()) gaps.push('nobody is named as the approver');
      if (r.undated) gaps.push('it was imported as a tick with no date');
      if (gaps.length) add('no-proof', s, [`${s.name} is marked done, but ${gaps.join(', and ')}.`], s.proof ? `Add: ${s.proof[0].toLowerCase()}${s.proof.slice(1)}.` : 'Fill in the missing details.');
    }
    // Impossible dates
    const odd = [];
    if (r.asked && r.received && r.received < r.asked) odd.push(`received ${say(r.received)}, before it was asked for on ${say(r.asked)}`);
    if (r.done && !r.undated && r.received && r.done < r.received) odd.push(`finished ${say(r.done)}, before it was received on ${say(r.received)}`);
    if (r.done && !r.undated && !r.received && r.asked && r.done < r.asked) odd.push(`finished ${say(r.done)}, before it was asked for on ${say(r.asked)}`);
    if (r.done && !r.undated && r.done < c.opened) odd.push(`finished ${say(r.done)}, before the case was opened on ${say(c.opened)}`);
    for (const [k, w] of [['asked', 'asked for'], ['received', 'received'], ['done', 'finished'], ['docDate', 'dated']]) if (r[k] && r[k] > now) odd.push(`${w} on ${say(r[k], true)}, which hasn’t happened yet`);
    if (odd.length) add('odd-dates', s, odd.map(o => `${s.name}: ${o}.`), 'Correct the dates.');
    // Age and expiry
    const anchor = s.ageAt === 'live' ? wentLive : decidedOn;
    const from = s.who === 'us' ? (r.undated ? null : r.done) : r.docDate;
    if (s.maxAge && r.done && from) {
      const at = anchor || now, age = daysBetween(from, at);
      if (age > s.maxAge) add('expired', s, [`${s.name}: ${s.who === 'us' ? 'last done' : 'the document is dated'} ${say(from, true)}.`, `That was ${age} days old ${anchor ? `at ${s.ageAt === 'live' ? 'go-live' : 'the decision'} on ${say(at)}` : 'today'}. The limit is ${s.maxAge}.`], s.who === 'us' ? 'Run it again and record the new result.' : 'Ask for a newer copy.');
    }
    if (s.expires && r.done && r.expires && r.expires < now) add('expired', s, [`${s.name} expired on ${say(r.expires, true)}.`], 'Ask for the renewed document.');
    // Names
    if (s.name_on && r.nameOn && c.legalName && plainName(r.nameOn) !== plainName(c.legalName))
      add('name-mismatch', s, [`The application says “${c.legalName}”.`, `The ${s.name[0].toLowerCase()}${s.name.slice(1)} says “${r.nameOn}”.`], 'Ask the merchant which is right, and get a document that links the two names.');
    // Late. Once a merchant is live, an open step is reported above as going live early, not as late.
    const st = stepState(s, c, steps, now, set);
    if (st.late && !wentLive) {
      const n = `${st.late} business day${st.late > 1 ? 's' : ''}`;
      const what = { todo: `could have started on ${say(st.since)}`, review: `has been waiting for our review since ${say(st.since)}`, ask: `hasn’t been asked for. It could have been requested on ${say(st.since)}`, waiting: `was asked for on ${say(st.since)}` }[st.state];
      add(st.ball === 'us' ? 'late-us' : 'late-them', s, [`${s.name} ${what}.`, `It was due ${say(st.due)}, ${n} ago.`], st.ball === 'us' ? (st.state === 'ask' ? 'Send the request today.' : 'Do it today, or say what is blocking it.') : `Chase ${st.ball === 'merchant' ? 'the merchant' : 'the partner'}.`);
    }
  }

  // People
  const ownStep = byRole(use, 'owners'), idStep = byRole(use, 'ids'), own = c.owners || [];
  if (ownStep && !rec(c, ownStep).na) {
    const total = own.reduce((a, o) => a + (+o.pct || 0), 0), listed = !!rec(c, ownStep).done, gaps = [];
    if (total > 100.01) gaps.push(`The listed shares add up to ${+total.toFixed(1)}%.`);
    if (listed && !own.length) gaps.push('The step is done, but no owners are listed.');
    if (listed && own.length && 100 - total >= 25) gaps.push(`The listed shares add up to ${+total.toFixed(1)}%. The other ${+(100 - total).toFixed(1)}% could hide someone who owns 25% or more.`);
    if (listed && own.length && !own.some(o => o.control)) gaps.push('Nobody is marked as the person in control.');
    if (gaps.length) add('owner-gap', ownStep, gaps, 'Ask for a corrected ownership form.');
  }
  if (idStep && rec(c, idStep).done) {
    const miss = own.filter(o => (+o.pct >= 25 || o.control) && !o.checked);
    if (miss.length) add('owner-unchecked', idStep, [`${idStep.name} is marked done, but ${people(miss)} ${miss.length > 1 ? 'aren’t' : 'isn’t'} marked as checked.`], 'Check the ID, or reopen the step.');
  }
  if (decision && second) {
    const a = String(rec(c, decision).by || '').trim().toLowerCase(), b = String(rec(c, second).by || '').trim().toLowerCase();
    if (a && a === b) add('same-approver', second, [`${rec(c, second).by} is down for both ${decision.name.toLowerCase()} and ${second.name.toLowerCase()}.`], 'Have a different person review the case.');
  }
  return out;
}

export const median = a => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

/** Numbers for the health page: speed, who the days went to, and which steps run over. */
export function health(cases, steps, now, set = SETTINGS, window = 90) {
  const from = addDays(now, -window), before = addDays(from, -window);
  const length = c => businessDays(c.opened, liveOn(c, steps), set.holidays);
  const dated = c => { const l = byRole(steps, 'live'); return l && !rec(c, l).undated && liveOn(c, steps) >= c.opened; };
  const live = cases.filter(c => phase(c, steps) === 'live' && dated(c));
  const recent = live.filter(c => liveOn(c, steps) > from && liveOn(c, steps) <= now), prior = live.filter(c => liveOn(c, steps) > before && liveOn(c, steps) <= from);
  const guessy = c => steps.some(s => { const r = rec(c, s); return applies(s, c) && r.done && (r.undated || (s.who !== 'us' && !r.asked)); });
  const days = { us: 0, merchant: 0, partner: 0 }; let unclear = 0;
  for (const c of recent) { if (guessy(c)) { unclear++; continue; } const s = split(dayStrip(c, steps, now, set)); for (const k in days) days[k] += s[k]; }
  const perStep = steps.map(s => {
    const took = [], over = [];
    for (const c of cases) {
      const r = rec(c, s);
      if (!applies(s, c) || !r.done || r.undated || r.done <= from || r.done > now) continue;
      const deps = steps.filter(d => s.after.includes(d.id) && applies(d, c));
      const start = s.who === 'us' ? later(c.opened, ...deps.map(d => finishedOn(rec(c, d)))) : r.asked;
      const end = s.who === 'us' ? r.done : r.received || r.done;
      if (!start || end < start) continue;
      const n = businessDays(start, end, set.holidays);
      took.push(n); over.push(n > s.days);
    }
    return { step: s, n: took.length, median: median(took), onTime: took.length ? over.filter(x => !x).length / took.length : null };
  });
  const open = cases.filter(c => phase(c, steps) === 'open');
  return {
    median: median(recent.map(length)), prior: median(prior.map(length)), wentLive: recent.length, priorLive: prior.length,
    within: recent.length ? recent.filter(c => length(c) <= set.target).length / recent.length : null, days, unclear, perStep, open: open.length,
    slowest: recent.map(c => ({ c, n: length(c) })).sort((a, b) => b.n - a.n).slice(0, 3),
  };
}

/** Every outstanding request for one merchant in a single message. */
export function chaseMessage(c, steps, now, set = SETTINGS) {
  const items = nextUp(c, steps, now, set).filter(x => x.step.who === 'merchant' && (x.state === 'ask' || x.state === 'waiting'));
  if (!items.length) return null;
  const line = x => `- ${x.step.name}${x.state === 'waiting' ? ` (asked ${say(x.since)}${x.late ? ', now overdue' : ''})` : ''}`;
  return { ids: items.filter(x => x.state === 'ask').map(x => x.step.id), subject: `${c.name}: ${items.length} thing${items.length > 1 ? 's' : ''} we need to get you live`,
    body: `Hi${c.contact ? ' ' + c.contact.split(' ')[0] : ''},\n\nTo keep ${c.name} moving, we still need:\n\n${items.map(line).join('\n')}\n\nPlease send everything through our secure upload link rather than by email. If something doesn’t apply to you, reply and say why.\n\nThanks` };
}

export function weeklyUpdate(cases, issues, steps, now, set = SETTINGS) {
  const wk = addDays(now, -7), open = cases.filter(c => phase(c, steps) === 'open');
  const found = open.flatMap(c => audit(c, steps, now, set).map(f => ({ ...f, c })));
  const live = cases.filter(c => phase(c, steps) === 'live' && liveOn(c, steps) > wk && liveOn(c, steps) <= now);
  const opened = cases.filter(c => c.opened > wk && c.opened <= now), h = health(cases, steps, now, set), total = h.days.us + h.days.merchant + h.days.partner;
  const lateUs = found.filter(f => f.rule === 'late-us'), lateThem = found.filter(f => f.rule === 'late-them'), stop = found.filter(f => f.level === 'stop');
  const name = id => steps.find(s => s.id === id)?.name, overdue = issues.filter(i => !i.closed && i.due && i.due < now);
  const list = (a, f) => a.length ? a.map(f).join('\n') : '- None';
  return `# Merchant onboarding, week to ${say(now, true)}

- Went live: ${live.length}${live.length ? ` (${live.map(c => c.name).join(', ')})` : ''}
- New cases: ${opened.length}
- Open now: ${open.length}
- Typical time to live, last 90 days: ${h.median === null ? 'not enough data' : `${h.median} business days (target ${set.target})`}
${total ? `- Of those days, ${Math.round(h.days.us / total * 100)}% were waiting on us\n` : ''}
## Must be fixed before go-live
${list(stop, f => `- ${f.c.name}: ${RULES[f.rule][1]}. ${f.facts.join(' ')}`)}

## Late on our side
${list(lateUs, f => `- ${f.c.name}: ${name(f.step)}. ${f.facts.at(-1)}`)}

## Waiting on a late reply
${list(lateThem, f => `- ${f.c.name}: ${name(f.step)}. ${f.facts.at(-1)}`)}

## Fixes past their deadline
${list(overdue, i => `- ${i.title}: ${i.owner || 'no owner'}, due ${say(i.due)}`)}
`;
}

const luhn = d => { let s = 0; for (let i = 0; i < d.length; i++) { let n = +d[d.length - 1 - i]; if (i % 2) { n *= 2; if (n > 9) n -= 9; } s += n; } return s % 10 === 0; };
/** Social security and card numbers don't belong in a tracker. */
export function secretIn(text) {
  const t = String(text || '');
  if (/(?<![\d-])\d{3}-\d{2}-\d{4}(?![\d-])/.test(t)) return 'a social security number';
  for (const m of t.matchAll(/(?<!\d)\d(?:[ -]?\d){12,18}(?!\d)/g)) if (/^[3-6]/.test(m[0]) && luhn(m[0].replace(/\D/g, ''))) return 'a card number';
  return null;
}
