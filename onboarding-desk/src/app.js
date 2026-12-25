import { addDays, isDate, say, today } from './dates.js';
import { STAGES, PLAYBOOK, cleanPlaybook, playbookMarkdown } from './playbook.js';
import { RULES, applies, audit, chaseMessage, dayStrip, health, liveOn, nextUp, phase, secretIn, split, stepState, weeklyUpdate } from './engine.js';
import { FIELDS, casesCsv, dayFirst, guessMap, issuesCsv, mergeCases, parseCsv, readRows } from './csv.js';
import { cleanDesk, emptyDesk, lastUsed, load, save, setLastUsed } from './store.js';
import { practiceDesk } from './practice.js';

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const plural = (n, w, many = w + 's') => `${n} ${n === 1 ? w : many}`;
const WHO = { us: 'us', merchant: 'the merchant', partner: 'our partner', unknown: 'someone, not recorded' };
const uid = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
let now = today(), which = 'practice', desk, undo = [], show = 'open', query = '', picked = null, openSteps = new Set(), broken = false;

function makePractice() {
  const d = emptyDesk(); Object.assign(d, practiceDesk(d.steps, now, d.set), { made: now }); return d;
}
function openDesk(w) {
  which = w; undo = []; openSteps.clear();
  try { desk = load(w, now); } catch { desk = null; broken = w === 'mine'; }
  if (w === 'practice' && (!desk || (!desk.edited && desk.made !== now))) desk = makePractice();
  desk ||= emptyDesk();
  try { setLastUsed(w); } catch { /* private window: the desk still works until the tab closes */ }
}
function keep() {
  desk.edited = true;
  try { if (broken) { const k = 'onboarding-desk:v1:mine'; localStorage.setItem(k + ':damaged', localStorage.getItem(k)); broken = false; } save(which, desk); }
  catch { toast('This browser won’t save the desk. Download a backup before you close the tab.'); }
}
/** Every edit goes through here, so every edit can be undone. */
function change(msg, fn) {
  undo.push({ which, was: JSON.stringify(desk) }); if (undo.length > 25) undo.shift();
  const r = fn(); if (r === false) { undo.pop(); return; }
  keep(); render(); if (msg) toast(msg, true);
}
let timer;
function toast(msg, canUndo) {
  $('#toast').innerHTML = `<span>${esc(msg)}</span>${canUndo ? '<button data-act="undo">Undo</button>' : ''}`;
  $('#toast').classList.add('on'); clearTimeout(timer); timer = setTimeout(() => $('#toast').classList.remove('on'), 7000);
}
const caseOf = id => desk.cases.find(c => c.id === id);
const stepOf = id => desk.steps.find(s => s.id === id);
const log = (c, what) => { c.log = [...(c.log || []), { on: now, what }].slice(-200); };
const ORDER = { stop: 0, late: 1, fix: 2 };
const findings = c => audit(c, desk.steps, now, desk.set).sort((a, b) => ORDER[a.level] - ORDER[b.level]);
/** One entry for each kind of problem on a case, so ten missing links read as one thing to do. */
const grouped = c => Object.values(Object.groupBy(findings(c), f => f.rule));
const inPlay = () => desk.cases.filter(c => !c.closed && (phase(c, desk.steps) === 'open' || liveOn(c, desk.steps) >= addDays(now, -90)));

const strip = c => { const s = dayStrip(c, desk.steps, now, desk.set), n = split(s), end = c.closed ? 'closed' : liveOn(c, desk.steps) ? 'live' : 'open';
  return `<div class="strip" role="img" aria-label="${plural(s.length, 'business day')} ${end}: ${n.us} waiting on us, ${n.merchant} on the merchant, ${n.partner} on a partner${n.unknown ? `, ${n.unknown} not recorded` : ''}">${s.map(x => `<i class="${x.ball}" title="${say(x.day)}: waiting on ${WHO[x.ball]}"></i>`).join('')}</div>`; };
const key = '<div class="key"><b>Each bar is one business day, waiting on:</b><span><i></i>us</span><span><i class="merchant"></i>the merchant</span><span><i class="partner"></i>a partner</span><span><i class="unknown"></i>not recorded</span></div>';
const dueText = x => x.late ? `<span class="late">${plural(x.late, 'day')} late</span>` : `due ${say(x.due)}`;
const verb = { todo: 'Do', review: 'Review', ask: 'Ask for', waiting: 'Waiting on' };
const nextText = x => `${verb[x.state]}${x.state === 'waiting' ? ` ${WHO[x.ball]}:` : ':'} <b>${esc(x.step.name)}</b>`;

const pages = {
  '': () => {
    const st = c => phase(c, desk.steps), q = query.trim().toLowerCase();
    const count = k => desk.cases.filter(c => k === 'open' ? st(c) === 'open' : k === 'live' ? st(c) === 'live' : c.closed).length;
    const rows = desk.cases.filter(c => (show === 'open' ? st(c) === 'open' : show === 'live' ? st(c) === 'live' : !!c.closed) && (!q || `${c.name} ${c.legalName} ${c.owner}`.toLowerCase().includes(q)))
      .map(c => ({ c, n: st(c) === 'open' ? nextUp(c, desk.steps, now, desk.set)[0] : null, f: grouped(c).map(g => g[0]) }))
      .sort((a, b) => show === 'open' ? (b.f.filter(x => x.level === 'stop').length - a.f.filter(x => x.level === 'stop').length) || (b.n?.late || 0) - (a.n?.late || 0) || (a.n?.due || '').localeCompare(b.n?.due || '') : (liveOn(b.c, desk.steps) || b.c.closed?.on || '').localeCompare(liveOn(a.c, desk.steps) || a.c.closed?.on || ''));
    return `<div class="top"><h1>Merchants</h1><div class="row"><button class="main" data-act="toggle" data-id="new">Add a merchant</button><a class="btn" href="#/files">Import a tracker</a></div></div>
    <form id="new" class="box gap" data-form="case" hidden><h2>New merchant</h2><div class="fields"><label>Merchant name<input name="name" required maxlength="120"></label><label>Legal name<input name="legalName" maxlength="160"></label><label>Contact name<input name="contact"></label><label>Contact email<input name="email" type="email"></label><label>Handled by<input name="owner"></label><label>Opened<input name="opened" type="date" value="${now}" max="${now}" required></label></div>
    <div class="row"><label class="tick"><input type="checkbox" name="online" checked>Sells online</label><label class="tick"><input type="checkbox" name="history">Has processed cards before</label><label class="tick"><input type="checkbox" name="high">High risk</label></div><div><button class="main">Add merchant</button></div></form>
    <div class="top" style="margin-top:18px"><div class="row" role="group" aria-label="Show">${[['open', 'Open'], ['live', 'Live'], ['closed', 'Closed']].map(([k, t]) => `<button data-act="show" data-id="${k}" aria-pressed="${show === k}" class="${show === k ? 'main' : ''}">${t} (${count(k)})</button>`).join('')}</div><label style="width:230px">Find a merchant<input type="search" data-query value="${esc(query)}"></label></div>
    ${rows.length ? `${key}<table class="list"><thead><tr><th>Merchant<th>Days so far<th class="n">Days<th>${show === 'open' ? 'Next' : show === 'live' ? 'Went live' : 'Closed'}<th class="n">Problems</thead><tbody>${rows.map(({ c, n, f }) => `<tr><td><a href="#/case/${esc(c.id)}">${esc(c.name)}</a><div class="small soft">${esc(c.owner || 'Nobody assigned')}${c.high ? ', high risk' : ''}</div><td class="full" style="width:240px">${strip(c)}<td class="n">${dayStrip(c, desk.steps, now, desk.set).length}<span class="narrow"> business days</span><td class="full">${n ? `${nextText(n)}<div class="small">${dueText(n)}</div>` : show === 'live' ? say(liveOn(c, desk.steps), true) : c.closed ? `${say(c.closed.on, true)}, ${c.closed.as}` : 'Every step is finished'}<td class="n">${f.length ? `<span class="${f.some(x => x.level === 'stop') ? 'late' : ''}">${f.length}<span class="soft small" style="font-weight:400"> ${f.length > 1 ? 'problems' : 'problem'}</span></span>` : '<span class="soft">0</span>'}`).join('')}</tbody></table>`
      : `<p class="box">${q ? 'No merchant matches that search.' : show === 'open' && !desk.cases.length ? 'Your desk is empty. Add a merchant, or import the spreadsheet or Notion table you use now.' : 'Nothing here yet.'}</p>`}`;
  },

  case: id => {
    const c = caseOf(id); if (!c) return '<h1>That merchant isn’t on this desk</h1><p><a href="#/">Back to merchants</a></p>';
    const f = grouped(c), next = c.closed ? [] : nextUp(c, desk.steps, now, desk.set), days = split(dayStrip(c, desk.steps, now, desk.set)), ph = phase(c, desk.steps), chase = c.closed ? null : chaseMessage(c, desk.steps, now, desk.set);
    const total = days.us + days.merchant + days.partner + days.unknown, at = `data-case="${esc(c.id)}"`;
    const field = (k, t, type = 'text', more = '') => `<label>${t}<input ${at} data-f="${k}" type="${type}" value="${esc(c[k])}" ${more}></label>`;
    return `<p><a href="#/">All merchants</a></p><section class="case"><div class="top" style="margin:6px 0 0"><div><h1>${esc(c.name)}</h1><p>${ph === 'live' ? `Live since ${say(liveOn(c, desk.steps), true)}` : c.closed ? `${c.closed.as === 'declined' ? 'Declined' : 'Withdrawn'} ${say(c.closed.on, true)}${c.closed.why ? `: ${esc(c.closed.why)}` : ''}` : next[0] ? `${nextText(next[0])}, ${dueText(next[0])}` : 'Every step is finished'}</p></div>
    <div class="row">${chase ? `<button class="main" data-act="chase" data-id="${esc(c.id)}">Write the request email</button>` : ''}${c.closed ? `<button data-act="reopen" data-id="${esc(c.id)}">Reopen</button>` : ph === 'open' ? '<button data-act="toggle" data-id="close">Close without going live</button>' : ''}</div></div>
    <div id="mail"></div>
    <form id="close" class="box gap" data-form="close" data-id="${esc(c.id)}" hidden><div class="fields"><label>What happened<select name="as"><option value="declined">We declined them<option value="withdrawn">They withdrew</select></label><label class="wide">Why<input name="why" required maxlength="300"></label></div><div><button class="main">Close the case</button></div></form>
    ${strip(c)}<div class="top" style="margin:8px 0 0">${key}<span class="small">${total ? `${plural(total, 'business day')}: ${days.us} on us, ${days.merchant} on the merchant, ${days.partner} on partners${days.unknown ? `, ${days.unknown} not recorded` : ''}` : 'Opened today'}</span></div></section>
    ${f.length ? `<section><h2>Problems found (${f.length})</h2><ul>${f.map(x => finding(x)).join('')}</ul></section>` : ''}
    <section><h2>Steps</h2>${STAGES.map((st, i) => { const list = desk.steps.filter(s => s.stage === i && applies(s, c)); return list.length ? `<h3 style="margin-top:20px">${st}</h3><ul class="steps">${list.map(s => stepRow(s, c)).join('')}</ul>` : ''; }).join('')}</section>
    <section class="gap"><h2>Owners</h2><p class="soft">List everyone with 25% or more, and one person in control. Don’t type ID numbers here.</p>${(c.owners || []).map((o, i) => `<div class="fields"><label>Name<input ${at} data-o="${i}.name" value="${esc(o.name)}"></label><label>Owns, %<input ${at} data-o="${i}.pct" type="number" min="0" max="100" step="any" value="${esc(o.pct)}"></label><label class="tick"><input type="checkbox" ${at} data-o="${i}.control" ${o.control ? 'checked' : ''}>In control</label><label class="tick"><input type="checkbox" ${at} data-o="${i}.checked" ${o.checked ? 'checked' : ''}>ID checked</label><button class="link" data-act="drop-owner" data-id="${esc(c.id)}" data-i="${i}">Remove ${esc(o.name || 'this person')}</button></div>`).join('')}<div><button data-act="add-owner" data-id="${esc(c.id)}">Add a person</button></div></section>
    <section class="gap"><h2>Details</h2><div class="fields">${field('name', 'Merchant name')}${field('legalName', 'Legal name')}${field('contact', 'Contact name')}${field('email', 'Contact email', 'email')}${field('owner', 'Handled by')}${field('opened', 'Opened', 'date', `max="${now}"`)}</div>
    <div class="row">${[['online', 'Sells online'], ['history', 'Has processed cards before'], ['high', 'High risk']].map(([k, t]) => `<label class="tick"><input type="checkbox" ${at} data-f="${k}" ${c[k] ? 'checked' : ''}>${t}</label>`).join('')}</div><label>Notes<textarea ${at} data-f="notes">${esc(c.notes)}</textarea></label></section>
    ${c.log?.length ? `<section><h2>History</h2><ul>${[...c.log].reverse().slice(0, 40).map(l => `<li><span class="soft">${say(l.on, true)}</span> ${esc(l.what)}</li>`).join('')}</ul></section>` : ''}
    <section><button data-act="delete-case" data-id="${esc(c.id)}">Delete this merchant</button></section>`;
  },

  checks: () => {
    const all = inPlay().flatMap(grouped), rules = Object.entries(RULES).map(([k, [level, t]]) => ({ k, level, t, list: all.filter(g => g[0].rule === k) })).filter(r => r.list.length);
    const part = (level, t, sub) => { const r = rules.filter(x => x.level === level); return r.length ? `<section class="${level === 'stop' ? 'bad' : ''}"><h2>${t}</h2><p class="soft">${sub}</p>${r.map(x => `<h3 style="margin-top:20px">${x.t}${x.list.length > 1 ? `, ${x.list.length} merchants` : ''}</h3><ul>${x.list.map(f => finding(f, true)).join('')}</ul>`).join('')}</section>` : ''; };
    return `<div class="top"><div><h1>Checks</h1><p>Every open case, and everything that went live in the last 90 days, is read again each time something changes.</p></div></div>
    ${all.length ? part('stop', 'Stop and sort out', 'These should be settled before anyone goes live, or straight away if they already have.') + part('late', 'Running late', 'Past the days the playbook allows.') + part('fix', 'Paperwork gaps', 'The work may be fine, but the record can’t prove it.') : '<p class="box">Nothing to flag. Every finished step has proof, and nothing is late.</p>'}`;
  },

  health: () => {
    const h = health(desk.cases, desk.steps, now, desk.set), t = h.days.us + h.days.merchant + h.days.partner, pct = k => Math.round(h.days[k] / t * 100);
    const top = Math.max(1, ...h.perStep.map(x => Math.max(x.median || 0, x.step.days)));
    const worst = h.perStep.filter(x => x.n >= 3 && x.onTime < .8).sort((a, b) => a.onTime - b.onTime)[0];
    return `<div class="top"><div><h1>Health</h1><p>Merchants that went live in the last 90 days.</p></div><button class="main" data-act="weekly">Write this week’s update</button></div><div id="weekly"></div>
    ${h.wentLive ? `<section class="nums"><div><b class="big">${h.median}</b>business days to go live, typically<div class="soft small">${h.prior === null ? 'No earlier cases to compare with' : `${h.prior} in the 90 days before`}</div></div><div><b class="big">${Math.round(h.within * 100)}%</b>went live within ${desk.set.target} business days</div><div><b class="big">${h.wentLive}</b>${h.wentLive === 1 ? 'merchant' : 'merchants'} went live<div class="soft small">${h.priorLive} in the 90 days before</div></div><div><b class="big">${h.open}</b>open now</div></section>
    ${t ? `<section><h2>${pct('us')}% of the days were waiting on us</h2><div class="stack">${['us', 'merchant', 'partner'].filter(k => h.days[k]).map(k => `<i class="${k}" style="flex:${h.days[k]}" title="${h.days[k]} days waiting on ${WHO[k]}"></i>`).join('')}</div><div class="key">${['us', 'merchant', 'partner'].map(k => `<span><i class="${k}"></i>${WHO[k]}: ${plural(h.days[k], 'day')}, ${pct(k)}%</span>`).join('')}</div><p class="soft small" style="margin-top:8px">A day counts as ours if there was anything we could have been doing, even while a document was outstanding.${h.unclear ? ` ${plural(h.unclear, 'merchant is', 'merchants are')} left out because request dates weren’t recorded.` : ''}</p></section>` : h.unclear ? '<section><h2>Whose days were they?</h2><p class="soft">None of these merchants have request dates, so the desk can’t say who the days were spent on. Record when each document was asked for and this fills in.</p></section>' : ''}
    <section><h2>Slowest to go live</h2><ul>${h.slowest.map(x => `<li style="margin-top:6px"><a href="#/case/${esc(x.c.id)}">${esc(x.c.name)}</a>, ${plural(x.n, 'business day')}</li>`).join('')}</ul></section>`
      : '<p class="box">Nobody has gone live in the last 90 days, so there’s nothing to measure yet. Steps finished in open cases still count below.</p>'}
    <section><h2>${worst ? `Runs over most often: ${esc(worst.step.name)}` : 'Steps against their allowance'}</h2><p class="soft">Typical business days for each step finished in the last 90 days. The upright line is what the playbook allows. Merchant and partner steps are timed from the request to the reply.</p><div class="scroll"><table style="margin-top:10px"><thead><tr><th>Step<th>Done by<th style="width:26%">Typical days<th class="n">Typical<th class="n">Allowed<th class="n">On time<th class="n">Times done</thead><tbody>${h.perStep.map(x => `<tr><td>${esc(x.step.name)}<td>${WHO[x.step.who]}<td>${x.n ? `<div class="meter" title="${x.median} days, ${x.step.days} allowed"><i class="${x.median > x.step.days ? 'over' : ''}" style="width:${x.median / top * 100}%"></i><u style="left:calc(${x.step.days / top * 100}% - 1px)"></u></div>` : ''}<td class="n">${x.n ? x.median : ''}<td class="n">${x.step.days}<td class="n">${x.n >= 3 ? `<span class="${x.onTime < .7 ? 'late' : ''}">${Math.round(x.onTime * 100)}%</span>` : '<span class="soft small">too few</span>'}<td class="n">${x.n}`).join('')}</tbody></table></div></section>`;
  },

  fixes: () => {
    const open = desk.issues.filter(i => !i.closed).sort((a, b) => (a.due || '9').localeCompare(b.due || '9')), shut = desk.issues.filter(i => i.closed).sort((a, b) => b.closed.localeCompare(a.closed)), seen = inPlay().flatMap(findings);
    const again = i => i.rule && i.closed ? seen.filter(f => f.rule === i.rule).length : 0;
    const p = picked; picked = null;
    return `<div class="top"><div><h1>Fix log</h1><p>Problems worth fixing for good, each with one owner and a deadline.</p></div><div class="row"><button data-act="toggle" data-id="newfix">Log a problem</button>${desk.issues.length ? '<button data-act="fix-csv">Download as CSV</button>' : ''}</div></div>
    <form id="newfix" class="box gap" data-form="fix" data-case="${esc(p?.caseId || '')}" data-rule="${esc(p?.rule || '')}" ${p ? '' : 'hidden'}><div class="fields"><label class="wide">What keeps going wrong<input name="title" required maxlength="200" value="${esc(p?.title)}"></label><label class="wide">Cause, if you know it<input name="cause" value="${esc(p?.cause)}"></label><label>Who will fix it<input name="owner" required></label><label>Deadline<input name="due" type="date" min="${now}" value="${addDays(now, 14)}" required></label></div><div><button class="main">Add to the log</button></div></form>
    <section><h2>Open (${open.length})</h2>${open.length ? open.map(i => `<div class="find"><div><h3>${esc(i.title)}</h3><p>${esc(i.owner)}, ${i.due && i.due < now ? `<span class="late">deadline was ${say(i.due)}</span>` : `due ${say(i.due)}`}${i.merchant ? `. First seen with ${esc(i.merchant)}` : ''}. Found ${say(i.found)}.</p>${i.cause ? `<p class="fix">Cause: ${esc(i.cause)}</p>` : ''}</div><button data-act="toggle" data-id="fix-${esc(i.id)}">Close it</button><form id="fix-${esc(i.id)}" class="box gap wide" data-form="fixed" data-id="${esc(i.id)}" hidden><label>What changed so it won’t happen again<textarea name="fix" required></textarea></label><div><button class="main">Mark as fixed</button></div></form></div>`).join('') : '<p class="soft">Nothing open.</p>'}</section>
    ${shut.length ? `<section><h2>Fixed (${shut.length})</h2>${shut.map(i => { const n = again(i), late = i.due && i.closed > i.due; return `<div class="find"><div><h3>${esc(i.title)}</h3><p>${esc(i.fix)}</p><p class="fix">${esc(i.owner)}, closed ${say(i.closed)}${late ? ', after the deadline' : ''}.${n ? ` The checks still see this kind of problem ${plural(n, 'time')}.` : ''}</p></div><button class="link" data-act="unfix" data-id="${esc(i.id)}">Reopen</button></div>`; }).join('')}</section>` : ''}`;
  },

  playbook: () => `<div class="top"><div><h1>Playbook</h1><p>The steps every merchant goes through. Edit them to match how your team works. Changes apply to open cases straight away.</p></div><div class="row"><button data-act="copy-book">Copy as Markdown</button><button data-act="toggle" data-id="newstep">Add a step</button></div></div>
    <form id="newstep" class="box gap" data-form="step" hidden><div class="fields"><label>Step name<input name="name" required maxlength="80"></label><label>Stage<select name="stage">${STAGES.map((s, i) => `<option value="${i}">${s}`).join('')}</select></label>${stepFields({ who: 'us', days: 2, when: 'always' })}</div><div><button class="main">Add step</button></div></form>
    ${STAGES.map((st, i) => `<section><h2>${st}</h2><ul class="steps">${desk.steps.filter(s => s.stage === i).map(s => `<li><details data-step="book:${esc(s.id)}" ${openSteps.has('book:' + s.id) ? 'open' : ''}><summary><span class="mark ${s.who}"></span><b>${esc(s.name)}</b><span class="soft">${s.who === 'us' ? 'Our team' : s.who === 'merchant' ? 'Merchant' : 'Partner'}, ${plural(s.days, 'business day')}</span><span class="soft small">${{ always: '', online: 'If they sell online', history: 'If they’ve processed before', high: 'If high risk' }[s.when]}</span></summary><form class="open" data-form="edit-step" data-id="${esc(s.id)}"><div class="fields"><label>Step name<input name="name" required maxlength="80" value="${esc(s.name)}"></label>${stepFields(s)}<label class="wide">How to do it, one line for each check<textarea name="sop" rows="5">${esc(s.sop)}</textarea></label></div>
      <fieldset style="border:0;padding:0;margin:0"><legend class="small soft">Can’t start until these are finished</legend><div class="row">${desk.steps.slice(0, desk.steps.indexOf(s)).map(d => `<label class="tick small"><input type="checkbox" name="after" value="${esc(d.id)}" ${s.after.includes(d.id) ? 'checked' : ''}>${esc(d.name)}</label>`).join('') || '<span>This is the first step.</span>'}</div></fieldset><div class="row"><button class="main">Save step</button>${s.role === 'live' ? '' : `<button type="button" data-act="drop-step" data-id="${esc(s.id)}">Remove step</button>`}</div></form></details></li>`).join('')}</ul></section>`).join('')}
    <section class="gap"><h2>Changes</h2>${desk.changes.length ? `<ul>${[...desk.changes].reverse().slice(0, 30).map(x => `<li><span class="soft">${say(x.on, true)}</span> ${esc(x.what)}</li>`).join('')}</ul>` : '<p class="soft">This is still the starting playbook. It’s based on public checklists from payment companies and Visa’s acquirer standards. Your bank’s rules come first.</p>'}<div><button data-act="reset-book">Go back to the starting playbook</button></div></section>`,

  files: () => `<h1>Files and settings</h1>
    <section class="gap"><h2>Import a tracker</h2><p style="max-width:75ch">Bring the table you already use from Notion, Attio, Google Sheets or Excel, saved as CSV. You’ll choose what each column means and see what was read before anything is added. The checks then run on your past cases too.</p><div class="row"><label class="btn main" style="color:inherit;font-size:16px;cursor:pointer">Choose a CSV file<input type="file" accept=".csv,.tsv,.txt,text/csv" data-file="csv" style="position:absolute;opacity:0;width:1px;height:1px;min-height:0"></label><button data-act="sample">Try it with a messy sample</button></div><div id="import"></div></section>
    <section class="gap"><h2>Take it with you</h2><p style="max-width:75ch">The CSV opens in Sheets or Excel and imports into Notion as a new table. Notion’s “Merge with CSV” adds rows but never updates old ones, so import a fresh table each time. Only the backup file holds everything, including proof links, owners and the playbook.</p><div class="row"><button data-act="cases-csv">Download merchants as CSV</button><button data-act="backup">Download a backup</button><label class="btn" style="color:inherit;font-size:16px;cursor:pointer">Restore a backup<input type="file" accept=".json,application/json" data-file="backup" style="position:absolute;opacity:0;width:1px;height:1px;min-height:0"></label></div></section>
    <section class="gap"><h2>Settings</h2><div class="fields"><label>Days off<select data-set="holidays"><option value="us" ${desk.set.holidays === 'us' ? 'selected' : ''}>Weekends and US bank holidays<option value="none" ${desk.set.holidays === 'none' ? 'selected' : ''}>Weekends only</select></label>${[['target', 'Go-live target, business days'], ['askWithin', 'Days to send a request'], ['reviewWithin', 'Days to review a reply']].map(([k, t]) => `<label>${t}<input type="number" min="1" max="250" data-set="${k}" value="${desk.set[k]}"></label>`).join('')}</div></section>
    <section class="gap"><h2>Where this is kept</h2><p style="max-width:75ch">Everything stays in this browser on this computer. There’s no account and nothing is uploaded, so a teammate won’t see your changes unless you send them a backup. Clearing your browser data erases the desk. Keep documents, ID numbers and bank numbers in your approved store, and only link to them here. The desk refuses US social security numbers and card numbers, but it can’t recognize every kind.</p><p style="max-width:75ch">It’s an organizer. It doesn’t run identity, sanctions or MATCH checks, and a clean page here isn’t a compliance approval.</p><div><button data-act="wipe">${which === 'mine' ? 'Clear my desk' : 'Reset the practice desk'}</button></div></section>`,
};

const stepFields = s => `<label>Done by<select name="who">${[['us', 'Our team'], ['merchant', 'The merchant'], ['partner', 'A partner']].map(([v, t]) => `<option value="${v}" ${s.who === v ? 'selected' : ''}>${t}`).join('')}</select></label><label>Business days allowed<input name="days" type="number" min="1" max="60" required value="${s.days}"></label><label>Needed<select name="when">${[['always', 'Always'], ['online', 'If they sell online'], ['history', 'If they’ve processed before'], ['high', 'If high risk']].map(([v, t]) => `<option value="${v}" ${s.when === v ? 'selected' : ''}>${t}`).join('')}</select></label><label>Good for, calendar days<input name="maxAge" type="number" min="1" max="3650" value="${s.maxAge || ''}" placeholder="No limit"></label><label class="wide">Proof to keep<input name="proof" value="${esc(s.proof)}"></label>`;

function finding(g, named) {
  const f = g[0], c = caseOf(f.caseId), more = g.length > 1;
  const steps = g.map(x => esc(stepOf(x.step)?.name));
  const body = more ? `<p>${plural(g.length, 'step')}: ${steps.slice(0, 4).join(', ')}${g.length > 4 ? ` and ${g.length - 4} more` : ''}.</p><details class="small"><summary>Show the facts</summary><ul class="sop">${g.map(x => `<li>${x.facts.map(esc).join(' ')} <span class="soft">${esc(x.fix)}</span></li>`).join('')}</ul></details>` : `<p>${f.facts.map(esc).join(' ')}</p><p class="fix">${esc(f.fix)}</p>`;
  return `<li class="find"><div>${named ? `<a href="#/case/${esc(c.id)}"><b>${esc(c.name)}</b></a>` : `<b>${RULES[f.rule][1]}</b>`}${body}</div><button data-act="log-fix" data-id="${esc(c.id)}" data-rule="${f.rule}" data-step="${esc(f.step)}">Log for a lasting fix</button></li>`;
}

function stepRow(s, c) {
  const r = c.steps[s.id] || {}, st = stepState(s, c, desk.steps, now, desk.set), k = `${c.id}:${s.id}`, at = `data-case="${esc(c.id)}" data-s="${esc(s.id)}"`;
  const status = { done: () => `${r.undated ? 'Done, date unknown' : `Done ${say(r.done)}`}${r.by ? `, ${esc(r.by)}` : ''}`, na: () => `Not needed${r.naReason ? `: ${esc(r.naReason)}` : ''}`, blocked: () => `After ${st.by.length > 2 ? plural(st.by.length, 'other step') : st.by.map(x => esc(x.name.toLowerCase())).join(' and ')}`, todo: () => `Ours, ${dueText(st)}`, review: () => `Ours to review, ${dueText(st)}`, ask: () => `Not asked for yet, ${dueText(st)}`, waiting: () => `Asked ${say(st.since)}, ${dueText(st)}` }[st.state]();
  const act = { todo: ['done', 'Mark done'], review: ['done', 'Mark done'], ask: ['asked', 'Mark as asked'], waiting: ['received', 'Mark as received'] }[st.state];
  const d = (f, t, max = now) => `<label>${t}<input type="date" ${at} data-r="${f}" value="${esc(r[f])}" ${max ? `max="${max}"` : ''}></label>`;
  return `<li><details data-step="${esc(k)}" ${openSteps.has(k) ? 'open' : ''}><summary><span class="mark ${st.state === 'done' || st.state === 'na' || st.state === 'blocked' ? st.state : st.ball}"></span><b>${esc(s.name)}</b><span>${status}</span><span>${act && !c.closed ? `<button data-act="step" ${at} data-to="${act[0]}">${act[1]}</button>` : ''}</span></summary>
  <div class="open"><ul class="sop">${s.sop.split('\n').filter(Boolean).map(l => `<li>${esc(l)}</li>`).join('')}</ul>
  <div class="fields">${s.who === 'us' ? '' : d('asked', 'Asked for') + d('received', 'Received')}${d('done', 'Finished')}${s.maxAge && s.who !== 'us' ? d('docDate', 'Date on the document') : ''}${s.expires ? d('expires', 'Expires', '') : ''}${s.name_on ? `<label>Name on the document<input ${at} data-r="nameOn" value="${esc(r.nameOn)}"></label>` : ''}<label>${s.role === 'decision' || s.role === 'second' ? 'Approved by' : 'Finished by'}<input ${at} data-r="by" value="${esc(r.by)}"></label>${s.proof ? `<label class="wide">Proof: ${esc(s.proof)}<input ${at} data-r="evidence" value="${esc(r.evidence)}"></label>` : ''}</div>
  <div class="row"><label class="tick"><input type="checkbox" ${at} data-r="na" ${r.na ? 'checked' : ''}>Not needed for this merchant</label>${r.na ? `<label style="flex:1 1 260px">Why not<input ${at} data-r="naReason" value="${esc(r.naReason)}"></label>` : ''}</div></div></details></li>`;
}

function setStep(c, s, f, v) {
  const r = c.steps[s.id] ||= {};
  if (f === 'na') { if (v) { r.na = true; r.naOn = now; } else { delete r.na; delete r.naOn; delete r.naReason; } }
  else if (v) r[f] = v; else delete r[f];
  if (f === 'done') { delete r.undated; if (v && !r.by && c.owner && !['decision', 'second'].includes(s.role)) r.by = c.owner; }
  if (f === 'done' && !v) delete r.undated;
  if (!Object.keys(r).length) delete c.steps[s.id];
  const words = { asked: 'asked for', received: 'received', done: 'finished', na: 'marked not needed' };
  if (words[f]) log(c, `${s.name} ${v ? words[f] : f === 'na' ? 'put back' : `no longer marked ${words[f]}`}${v && isDate(v) && v !== now ? ` on ${say(v)}` : ''}`);
}

const route = () => { const [p = '', id] = location.hash.replace(/^#\/?/, '').split('/'); return [pages[p] ? p : '', id && decodeURIComponent(id)]; };
let last;
function render() {
  const [p, id] = route(), a = document.activeElement, spot = a?.dataset && (a.dataset.r || a.dataset.f || a.dataset.o || a.dataset.set) ? ['r', 'f', 'o', 'set', 's'].filter(k => a.dataset[k]).map(k => `[data-${k}="${a.dataset[k]}"]`).join('') : null;
  const n = inPlay().flatMap(grouped).length, bad = desk.issues.filter(i => !i.closed && i.due && i.due < now).length;
  $('#nav').innerHTML = [['', 'Merchants'], ['checks', 'Checks', n], ['health', 'Health'], ['fixes', 'Fix log', bad], ['playbook', 'Playbook'], ['files', 'Files and settings']].map(([k, t, b]) => `<a href="#/${k}" ${p === k || (p === 'case' && !k) ? 'aria-current="page"' : ''}>${t}${b ? `<b>${b}</b>` : ''}</a>`).join('');
  $('#which').innerHTML = which === 'practice' ? '<span><b>Practice desk.</b> Every merchant and person here is invented.</span><button class="link" data-act="desk" data-id="mine">Open my own desk</button>'
    : `<span><b>Your desk.</b> Saved only in this browser. ${broken ? '<span class="late">The saved copy couldn’t be read. It’s kept aside if you change anything.</span>' : desk.backup ? `Last backup ${say(desk.backup, true)}.` : desk.cases.length ? 'No backup yet.' : ''}</span><button class="link" data-act="desk" data-id="practice">Open the practice desk</button>`;
  $('#main').innerHTML = pages[p](id);
  document.title = `${p === 'case' ? caseOf(id)?.name || 'Merchant' : { '': 'Merchants', checks: 'Checks', health: 'Health', fixes: 'Fix log', playbook: 'Playbook', files: 'Files' }[p]} | Onboarding desk`;
  const here = p + id; if (here !== last && last !== undefined) { scrollTo(0, 0); $('#main').focus({ preventScroll: true }); } last = here;
  if (spot) document.querySelector(`#main ${spot}`)?.focus({ preventScroll: true });
}

const download = (name, text, type) => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); };
async function copy(text, msg) { try { await navigator.clipboard.writeText(text); toast(msg); } catch { toast('The browser blocked copying. Select the text and copy it yourself.'); } }
const toggle = id => { const el = document.getElementById(id); el.hidden = !el.hidden; if (!el.hidden) el.querySelector('input,textarea,select')?.focus(); };

const acts = {
  undo() { const u = undo.pop(); if (!u) return; if (u.which !== which) openDesk(u.which); desk = JSON.parse(u.was); keep(); $('#toast').classList.remove('on'); render(); },
  toggle: d => toggle(d.id), show(d) { show = d.id; render(); },
  desk(d) { openDesk(d.id); $('#toast').classList.remove('on'); if (route()[0] === 'case') location.hash = '#/'; render(); },
  step(d) { change(`${stepOf(d.s).name}: ${d.to === 'done' ? 'done' : d.to}`, () => setStep(caseOf(d.case), stepOf(d.s), d.to, now)); },
  'add-owner': d => change('', () => { (caseOf(d.id).owners ||= []).push({ name: '', pct: 0, control: false, checked: false }); }),
  'drop-owner': d => change('Person removed', () => { caseOf(d.id).owners.splice(+d.i, 1); }),
  'delete-case': d => { change('Merchant deleted', () => { desk.cases = desk.cases.filter(c => c.id !== d.id); }); location.hash = '#/'; },
  reopen: d => change('Case reopened', () => { const c = caseOf(d.id); delete c.closed; log(c, 'Case reopened'); }),
  chase(d) {
    const c = caseOf(d.id), m = chaseMessage(c, desk.steps, now, desk.set), box = $('#mail');
    box.innerHTML = `<div class="box gap" style="margin-top:14px"><label>Subject<input id="ms" value="${esc(m.subject)}"></label><label>Message<textarea id="mb" rows="12">${esc(m.body)}</textarea></label><div class="row"><button class="main" data-act="copy-mail">Copy the message</button><button data-act="open-mail" data-to="${esc(c.email)}">Open in my email app</button>${m.ids.length ? `<button data-act="asked-all" data-id="${esc(c.id)}" data-ids="${esc(m.ids.join(','))}">I sent it, mark ${plural(m.ids.length, 'step')} as asked</button>` : ''}</div></div>`; $('#ms').focus();
  },
  'copy-mail': () => copy($('#mb').value, 'Message copied'),
  'open-mail': d => { location.href = `mailto:${encodeURIComponent(d.to)}?subject=${encodeURIComponent($('#ms').value)}&body=${encodeURIComponent($('#mb').value)}`; },
  'asked-all': d => change('Marked as asked', () => { const c = caseOf(d.id); for (const s of d.ids.split(',')) setStep(c, stepOf(s), 'asked', now); }),
  weekly() { $('#weekly').innerHTML = `<div class="box gap" style="margin-bottom:28px"><pre id="wk" tabindex="0">${esc(weeklyUpdate(desk.cases, desk.issues, desk.steps, now, desk.set))}</pre><div><button class="main" data-act="copy-week">Copy for Notion or Slack</button></div></div>`; },
  'copy-week': () => copy($('#wk').textContent, 'Update copied'),
  'log-fix'(d) { const c = caseOf(d.id); picked = { caseId: c.id, rule: d.rule, title: `${RULES[d.rule][1]}: ${stepOf(d.step)?.name || ''}`, cause: '' }; location.hash = '#/fixes'; },
  unfix: d => change('Problem reopened', () => { const i = desk.issues.find(x => x.id === d.id); i.closed = null; }),
  'fix-csv': () => download('fix-log.csv', issuesCsv(desk.issues), 'text/csv'),
  'copy-book': () => copy(playbookMarkdown(desk.steps), 'Playbook copied. Paste it into Notion.'),
  'reset-book': () => change('Starting playbook restored', () => { desk.steps = cleanPlaybook(PLAYBOOK); desk.changes.push({ on: now, what: 'Went back to the starting playbook' }); }),
  'drop-step': d => change('Step removed', () => { const s = stepOf(d.id); desk.steps = cleanPlaybook(desk.steps.filter(x => x !== s).map(x => x.after.includes(s.id) ? { ...x, after: [...new Set([...x.after.filter(a => a !== s.id), ...s.after])] } : x)); desk.changes.push({ on: now, what: `Removed “${s.name}”` }); }),
  'cases-csv': () => download('merchants.csv', casesCsv(desk.cases, desk.steps, now, desk.set), 'text/csv'),
  backup() { desk.backup = now; download(`onboarding-desk-${now}.json`, JSON.stringify(desk, null, 1), 'application/json'); keep(); render(); },
  wipe() { change(which === 'mine' ? 'Desk cleared' : 'Practice desk reset', () => { desk = which === 'mine' ? emptyDesk() : makePractice(); }); },
  async sample() { startImport(await (await fetch('sample/messy-tracker.csv')).text(), 'messy-tracker.csv'); },
  'do-import'() {
    const r = imp.read; if (which !== 'mine') openDesk('mine');
    let m; change('', () => { m = mergeCases(desk.cases, r.cases, () => uid('c')); desk.cases = m.cases; for (const c of desk.cases) if (r.cases.some(x => x.name.toLowerCase() === c.name.toLowerCase())) log(c, `Imported from ${imp.name}`); });
    imp = null; show = 'open'; location.hash = '#/checks'; toast(`${plural(m.added, 'merchant')} added, ${m.updated} updated`, true);
  },
};

let imp = null;
function startImport(text, name) {
  const t = parseCsv(text); if (!t.head.length || !t.rows.length) { toast('That file has no rows to read.'); return; }
  if (t.rows.length > 5000) { toast('That file has more than 5,000 rows. Split it first.'); return; }
  const steps = which === 'mine' ? desk.steps : load('mine', now)?.steps || emptyDesk().steps, df = dayFirst(t.rows);
  imp = { t, name, steps, map: guessMap(t.head, steps), df: df === true, unsure: df === null }; drawImport();
}
function drawImport() {
  const { t, steps, map } = imp, r = imp.read = readRows(t, map, steps, now, imp.df, imp.name), named = map.includes('name');
  const blank = steps.filter(s => !map.includes('step:' + s.id));
  const opts = m => `<option value="">Leave out</option><optgroup label="Details">${FIELDS.map(([k, n]) => `<option value="${k}" ${m === k ? 'selected' : ''}>${n}`).join('')}</optgroup><optgroup label="Steps">${steps.map(s => `<option value="step:${esc(s.id)}" ${m === 'step:' + s.id ? 'selected' : ''}>${esc(s.name)}`).join('')}</optgroup>`;
  $('#import').innerHTML = `<div class="box gap"><h3>${esc(imp.name)}: ${plural(t.rows.length, 'row')}, ${plural(t.head.length, 'column')}</h3><p>Check what each column means. ${which === 'practice' ? 'This goes into your own desk, not the practice one.' : 'A merchant with the same name is updated, not added twice.'}</p>
  <div class="scroll" style="max-height:420px"><table><thead><tr><th>Column<th>Example<th>Means</thead><tbody>${t.head.map((h, i) => `<tr><td><b>${esc(h || 'No name')}</b><td class="soft">${esc((t.rows.find(x => x[i])?.[i] || '').slice(0, 50))}<td><select data-map="${i}" aria-label="${esc(h)} means">${opts(map[i])}</select>`).join('')}</tbody></table></div>
  <label style="max-width:330px">Dates like 03/04/2026 are<select data-df><option value="m">March 4 (month first)<option value="d" ${imp.df ? 'selected' : ''}>April 3 (day first)</select></label>${imp.unsure ? '<p class="late">This file doesn’t show which it is, so please check.</p>' : ''}
  ${blank.length ? `<p class="small">This file has no column for: ${blank.map(s => esc(s.name)).join(', ')}. Merchants already live get these marked “not tracked”. For everyone else they stay open.</p>` : ''}
  ${r.skipped.length ? `<p>${plural(r.skipped.length, 'row')} without a merchant name will be skipped.</p>` : ''}
  ${r.notes.length ? `<details><summary>${plural(r.notes.length, 'thing')} to know about this file</summary><ul>${r.notes.slice(0, 200).map(n => `<li>${esc(n)}</li>`).join('')}</ul></details>` : ''}
  <div class="row">${named ? `<button class="main" data-act="do-import">Import ${plural(r.cases.length, 'merchant')}</button>` : '<b class="late">Pick the column that holds the merchant name.</b>'}</div></div>`;
}

document.addEventListener('click', e => {
  const b = e.target.closest('[data-act]'); if (!b) return;
  if (b.closest('summary')) e.preventDefault();
  acts[b.dataset.act]?.(b.dataset);
});
document.addEventListener('toggle', e => { const k = e.target.dataset?.step; if (k) openSteps[e.target.open ? 'add' : 'delete'](k); }, true);
document.addEventListener('input', e => {
  if (!('query' in e.target.dataset)) return;
  query = e.target.value; const at = e.target.selectionStart; render(); const i = $('[data-query]'); i.focus(); i.setSelectionRange(at, at);
});
const refuse = v => { const s = typeof v === 'string' && secretIn(v); if (s) toast(`That looks like ${s}, so it wasn’t saved. Link to it instead.`); return !!s; };
document.addEventListener('change', async e => {
  const el = e.target, d = el.dataset, v = el.type === 'checkbox' ? el.checked : el.value.trim();
  if (d.map !== undefined) { imp.map = imp.map.map(m => m && m === v ? '' : m); imp.map[+d.map] = v; drawImport(); $(`[data-map="${d.map}"]`).focus(); return; }
  if ('df' in d) { imp.df = v === 'd'; imp.unsure = false; drawImport(); return; }
  if (d.file) {
    const f = el.files[0]; if (!f) return; el.value = '';
    if (f.size > 20e6) { toast('That file is larger than 20 MB.'); return; }
    const text = await f.text();
    if (d.file === 'csv') startImport(text, f.name);
    else try { const next = cleanDesk(JSON.parse(text), now); if (which !== 'mine') openDesk('mine'); change('Backup restored', () => { desk = next; }); } catch (x) { toast(x instanceof SyntaxError ? 'This file isn’t an Onboarding desk backup.' : x.message); }
    return;
  }
  if (refuse(v)) { if (d.r || d.f || d.o) render(); return; }
  if (el.type === 'date' && v && !isDate(v)) { render(); return; }
  const c = caseOf(d.case);
  if (d.r) change('', () => setStep(c, stepOf(d.s), d.r, v));
  else if (d.o) change('', () => { const [i, k] = d.o.split('.'); c.owners[i][k] = k === 'pct' ? Math.max(0, +v || 0) : v; if (k === 'pct' || k === 'control') log(c, `Ownership changed for ${c.owners[i].name || 'an unnamed person'}`); });
  else if (d.f) { if ((d.f === 'name' || d.f === 'opened') && !v) { toast('This can’t be blank.'); render(); return; } change('', () => { c[d.f] = v; if (['high', 'online', 'history', 'legalName'].includes(d.f)) log(c, `${{ high: 'High risk', online: 'Sells online', history: 'Has processed before', legalName: 'Legal name' }[d.f]} changed to ${v === true ? 'yes' : v === false ? 'no' : v || 'blank'}`); }); }
  else if (d.set) change('', () => { desk.set[d.set] = d.set === 'holidays' ? v : Math.min(250, Math.max(1, Math.round(+v) || 1)); });
});
document.addEventListener('submit', e => {
  e.preventDefault();
  const f = e.target, d = f.dataset, data = new FormData(f), v = k => String(data.get(k) || '').trim();
  for (const x of data.values()) if (refuse(x)) return;
  const forms = {
    case() { if (!v('name')) return; const c = { id: uid('c'), name: v('name'), legalName: v('legalName'), contact: v('contact'), email: v('email'), owner: v('owner'), opened: v('opened'), online: data.has('online'), history: data.has('history'), high: data.has('high'), notes: '', steps: {}, owners: [], log: [{ on: now, what: 'Case opened' }] }; change('', () => { desk.cases.push(c); }); location.hash = `#/case/${c.id}`; },
    close: () => change('Case closed', () => { const c = caseOf(d.id); c.closed = { on: now, as: v('as'), why: v('why') }; log(c, `Closed: ${v('why')}`); }),
    fix: () => change('Added to the fix log', () => { desk.issues.push({ id: uid('i'), title: v('title'), cause: v('cause'), owner: v('owner'), due: v('due'), found: now, closed: null, fix: '', caseId: d.case || null, merchant: caseOf(d.case)?.name || '', rule: d.rule || null }); }),
    fixed: () => change('Marked as fixed', () => { const i = desk.issues.find(x => x.id === d.id); i.fix = v('fix'); i.closed = now; }),
    step: () => change('Step added', () => {
      const stage = +v('stage'), s = { id: uid('s'), stage, name: v('name'), sop: '', after: [], ...common(v) }, at = desk.steps.findLastIndex(x => x.stage <= stage) + 1;
      const steps = [...desk.steps.slice(0, at), s, ...desk.steps.slice(at)], gate = steps.find((x, i) => i > at && x.stage > stage && (x.role === 'decision' || x.role === 'live'));
      desk.steps = cleanPlaybook(steps.map(x => x === gate ? { ...x, after: [...x.after, s.id] } : x)); openSteps.add('book:' + s.id); desk.changes.push({ on: now, what: `Added “${s.name}”${gate ? `, needed before “${gate.name}”` : ''}` });
    }),
    'edit-step': () => change('Step saved', () => { const was = stepOf(d.id), next = { ...was, name: v('name'), sop: v('sop'), after: data.getAll('after'), ...common(v, was) }; if (JSON.stringify(cleanPlaybook(desk.steps.map(x => x === was ? next : x))) === JSON.stringify(desk.steps)) return false; desk.steps = cleanPlaybook(desk.steps.map(x => x === was ? next : x)); desk.changes.push({ on: now, what: `Edited “${next.name}”${was.days !== next.days ? `: ${was.days} to ${plural(next.days, 'day')}` : ''}` }); }),
  };
  forms[d.form]?.();
});
const common = (v, was) => ({ who: v('who'), days: +v('days'), when: v('when'), proof: v('proof'), maxAge: +v('maxAge') || undefined, ageAt: was?.ageAt || 'decision' });

addEventListener('hashchange', render);
addEventListener('storage', e => { if (e.key?.endsWith(':' + which)) { openDesk(which); render(); } });
document.addEventListener('visibilitychange', () => { if (!document.hidden && today() !== now) { now = today(); render(); } });
let first = 'practice'; try { first = lastUsed(); } catch { /* no storage */ }
openDesk(first); render();
