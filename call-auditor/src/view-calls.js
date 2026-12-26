import { h, toast, count, download } from './ui.js';
import { teach } from './engine.js';
import { sentences } from './text.js';
import { findingsCsv } from './export.js';
import { render, setRules, recheck, go } from './app.js';
import { openImport } from './view-import.js';

const FILTERS = { all: ['All calls', () => true], broken: ['With a broken rule', a => a.fail], look: ['Needs your eyes', a => a.unsure], clean: ['Clean', a => !a.fail && !a.unsure] };
const letter = n => String.fromCharCode(65 + n % 26).repeat(1 + Math.floor(n / 26));

export function callsView(s) {
  if (!s.calls.length) return h('div', { class: 'wide' }, h('p', {}, 'Loading…'));
  const call = s.calls[s.call], result = s.audits[s.call];
  // Exhibit letters belong to broken rules, in the order the lines appear.
  const at = f => f.lines.length ? f.lines.at(-1) : 1e9;
  const fails = result.findings.filter(f => f.verdict === 'fail').sort((a, b) => at(a) - at(b));
  const marks = new Map(fails.map((f, i) => [f.rule, letter(i)]));
  return h('div', { class: 'bench' + (s.reading ? ' reading' : '') }, docket(s), record(s, call, result, marks), findings(s, call, result, fails, marks));
}

function docket(s) {
  const shown = s.calls.map((c, i) => i).filter(i => FILTERS[s.filter][1](s.audits[i]));
  return h('section', { class: 'pane docket', 'aria-label': 'Calls' },
    h('div', { class: 'pad' },
      h('button', { class: 'main', onclick: openImport }, 'Bring in calls'),
      h('label', {}, 'Show', h('select', { onchange: e => { s.filter = e.target.value; render(); } },
        Object.entries(FILTERS).map(([k, [name, test]]) => h('option', { value: k, selected: k === s.filter }, `${name} (${s.audits.filter(test).length})`))))),
    shown.length ? h('ul', { class: 'calls' }, shown.map(i => h('li', {}, h('button', { 'aria-current': i === s.call ? 'true' : null, onclick: () => show(s, i) },
      h('strong', {}, s.calls[i].id), tally(s.audits[i]))))) : h('p', { class: 'pad soft' }, 'No calls here.'),
    h('div', { class: 'pad' }, h('button', { onclick: () => download('call-findings.csv', findingsCsv(s.calls, s.audits, s.rules), 'text/csv') }, 'Save findings as a spreadsheet')));
}
function show(s, i) { Object.assign(s, { call: i, open: null, picking: null, reading: true }); render(); document.querySelector('.record')?.scrollTo(0, 0); document.querySelector('.findings')?.scrollTo(0, 0); if (innerWidth <= 720) scrollTo(0, 0); }
const tally = a => h('span', { class: 'tally' }, a.fail ? h('span', { class: 'bad' }, `${a.fail} broken`) : h('span', { class: 'good' }, 'None broken'), a.unsure ? `, ${a.unsure} to look at` : '');

function record(s, call, result, marks) {
  const open = result.findings.find(f => f.rule === s.open), lit = new Set(open?.lines || []);
  const quotes = [open?.near, open?.cue].filter(Boolean);
  return h('section', { class: 'pane record' + (s.picking ? ' picking' : ''), 'aria-label': 'Transcript' },
    s.practice && !s.picking && h('div', { class: 'notice' }, h('p', {}, 'These are practice calls to a made-up injury law firm, Marlow & Finch. Look around, then bring in your own and change the rules to match your business.')),
    s.picking && h('div', { class: 'notice', role: 'status' }, h('p', {}, h('strong', {}, 'Click the agent’s line that covers this: '), s.rules.find(r => r.id === s.picking).name), h('div', {}, h('button', { onclick: () => { s.picking = null; render(); } }, 'Cancel'))),
    h('article', { class: 'sheet' },
      h('header', {}, h('h2', {}, call.id),
        h('div', { class: 'row' }, h('span', { class: 'soft' }, call.guessed ? 'I guessed who the agent is. Is that wrong?' : count(call.turns.length, 'line')),
          h('button', { class: 'text', onclick: () => swap(s, call) }, 'Swap agent and caller'))),
      h('ol', { class: 'turns' }, call.turns.map((t, i) => {
        const pick = s.picking && t.who === 'agent';
        const here = result.findings.filter(f => f.lines.includes(i) && (f.verdict === 'fail' || f.verdict === 'unsure'));
        return h('li', { class: `turn ${t.who}${lit.has(i) ? ' lit' : ''}`, 'data-line': i },
          h('span', { class: 'no' }, i + 1), h('span', { class: 'who' }, t.who === 'agent' ? 'Agent' : 'Caller'),
          pick ? h('button', { class: 'pick', onclick: () => pickLine(s, t.text) }, t.text) : h('p', {}, lit.has(i) ? highlight(t.text, quotes) : t.text),
          h('span', { class: 'stickers' }, here.map(f => h('button', { class: 'sticker' + (f.verdict === 'unsure' ? ' ask' : ''), title: s.rules.find(r => r.id === f.rule).name, onclick: () => openFinding(s, f.rule, false) }, f.verdict === 'unsure' ? 'Not sure' : `Exhibit ${marks.get(f.rule)}`))));
      }))));
}
// Marks the sentence that decided it. Sentences are compared in their plain form, so the original wording stays on the page.
function highlight(text, quotes) {
  return (text.match(/[^.?!]+[.?!]*\s*/g) || [text]).map(part => sentences(part).some(x => quotes.includes(x)) ? h('mark', {}, part) : part);
}
function swap(s, call) {
  call.turns = call.turns.map(t => ({ ...t, who: t.who === 'agent' ? 'caller' : 'agent' }));
  call.guessed = false;
  delete s.reviews[call.id];
  recheck();
}

function findings(s, call, result, fails, marks) {
  const of = v => result.findings.filter(f => f.verdict === v), looks = of('unsure'), good = of('pass'), skipped = of('skip');
  const list = items => items.map(f => finding(s, call, f, marks));
  const fold = (title, items) => items.length > 0 && h('details', { open: items.some(f => f.rule === s.open) }, h('summary', {}, `${title} (${items.length})`), list(items));
  const next = nextCall(s);
  return h('section', { class: 'pane findings', 'aria-label': 'Findings' },
    h('div', { class: 'pad' }, h('button', { class: 'back text', onclick: () => { s.reading = false; render(false); } }, `Back to all calls`), h('h2', {}, fails.length ? `${count(fails.length, 'rule')} broken` : looks.length ? 'Nothing broken for certain' : 'Clean call'),
      result.critical && h('p', { class: 'flag' }, 'Includes a critical one.')),
    fails.length > 0 && h('div', { class: 'group' }, list(fails)),
    looks.length > 0 && h('div', { class: 'group' }, h('h3', {}, 'Needs your eyes'), list(looks)),
    fold('Followed', good), fold('Didn’t come up', skipped),
    next !== null && h('div', { class: 'pad' }, h('br'), h('button', { onclick: () => show(s, next) }, 'Next call with something to check')));
}
function nextCall(s) {
  for (let n = 1; n < s.calls.length; n++) { const i = (s.call + n) % s.calls.length; if (s.audits[i].fail || s.audits[i].unsure) return i; }
  return null;
}
function openFinding(s, rule, scrollRecord = true) {
  s.open = s.open === rule && scrollRecord ? null : rule;
  render();
  const quiet = innerWidth <= 1080;
  if (scrollRecord && s.open && !quiet) document.querySelector('.turn.lit')?.scrollIntoView({ block: 'center' });
  if (!scrollRecord) document.querySelector('.finding.open')?.scrollIntoView({ block: quiet ? 'start' : 'nearest' });
}

const MARK = { unsure: '?', pass: '✓', skip: '·' };
function finding(s, call, f, marks) {
  const rule = s.rules.find(r => r.id === f.rule), open = s.open === f.rule;
  return h('div', { class: 'finding' + (open ? ' open' : '') },
    h('button', { 'aria-expanded': String(open), onclick: () => openFinding(s, f.rule) },
      h('span', { class: `badge ${f.verdict}` }, marks.get(f.rule) || MARK[f.verdict]),
      h('span', {}, h('strong', {}, rule.name), h('span', { class: 'why' }, f.reviewed ? 'You decided this one.' : f.why))),
    open && h('div', { class: 'more' }, more(s, call, f, rule)));
}
function more(s, call, f, rule) {
  const learn = (sentence, answer, said) => correct(s, rule, teach(rule, sentence, answer), said);
  const kids = f.lines.length ? [f.lines.map(i => h('blockquote', {}, h('span', { class: 'soft' }, `${i + 1} ${call.turns[i].who === 'agent' ? 'Agent' : 'Caller'}: `), call.turns[i].text))] : [];
  if (f.reviewed) return [...kids, h('div', {}, h('button', { onclick: () => review(s, call, rule, null) }, 'Undo my decision'))];
  const buttons = [];
  if (f.near && rule.type === 'never') {
    if (f.verdict === 'unsure') buttons.push(h('button', { onclick: () => learn(f.near, 'counts', 'counts as breaking') }, 'This breaks the rule'));
    buttons.push(h('button', { onclick: () => learn(f.near, 'not', 'is fine for') }, 'This is fine'));
  } else if (f.near) {
    if (f.verdict === 'unsure' && !f.why.startsWith('Asked,')) buttons.push(h('button', { onclick: () => learn(f.near, 'counts', 'counts for') }, 'Yes, this counts'));
    buttons.push(h('button', { onclick: () => learn(f.near, 'not', 'doesn’t count for') }, 'No, this doesn’t count'));
  }
  if (['say', 'ask', 'handoff'].includes(rule.type) && (f.verdict === 'fail' || f.verdict === 'unsure')) buttons.push(h('button', { onclick: () => { s.picking = rule.id; render(); document.querySelector('.picking')?.scrollIntoView({ block: 'nearest' }); } }, 'It’s on another line'));
  if (f.cue && f.verdict !== 'skip') buttons.push(h('button', { onclick: () => learn(f.cue, 'cueNot', 'shouldn’t trigger') }, 'The caller didn’t mean that'));
  if (buttons.length) kids.push(h('div', { class: 'row' }, buttons), h('p', { class: 'soft' }, 'Your answer teaches the rule, so every call is checked again with it.'));
  kids.push(h('div', { class: 'row soft' }, 'Only for this call, mark it',
    [['pass', 'followed'], ['fail', 'broken'], ['skip', 'not needed']].filter(([v]) => v !== f.verdict).map(([v, name]) => h('button', { class: 'text', onclick: () => review(s, call, rule, v) }, name))));
  kids.push(h('div', {}, h('button', { class: 'text', onclick: () => { s.rule = rule.id; go('rules'); document.getElementById(`rule-${rule.id}`)?.scrollIntoView(); } }, 'Edit this rule')));
  return kids;
}
function review(s, call, rule, verdict) {
  const mine = { ...s.reviews[call.id] };
  if (verdict) mine[rule.id] = verdict; else delete mine[rule.id];
  s.reviews[call.id] = mine;
  if (!Object.keys(mine).length) delete s.reviews[call.id];
  recheck();
}
function pickLine(s, text) {
  const rule = s.rules.find(r => r.id === s.picking), choices = text.match(/[^.?!]+[.?!]*/g).map(x => x.trim()).filter(Boolean);
  s.picking = null;
  if (choices.length === 1) return correct(s, rule, teach(rule, choices[0], 'counts'), 'counts for');
  const dialog = h('dialog', { onclose: () => dialog.remove() }, h('div', { class: 'body' }, h('h2', {}, 'Which part covers it?'), h('p', {}, rule.name),
    choices.map(c => h('button', { onclick: () => { dialog.close(); correct(s, rule, teach(rule, c, 'counts'), 'counts for'); } }, c)), h('button', { class: 'text', onclick: () => { dialog.close(); render(); } }, 'Cancel')));
  document.body.append(dialog); dialog.showModal();
}
// Teaches the rule, checks every call again and says what moved.
async function correct(s, old, rule, said) {
  const key = a => a.findings.map(f => f.verdict).join(), before = s.audits.map(key);
  const put = r => setRules(s.rules.map(x => x.id === r.id ? r : x));
  await put(rule);
  const moved = s.audits.filter((a, i) => key(a) !== before[i]).length;
  toast(`Got it. That wording ${said} “${rule.name}”. ${moved ? count(moved, 'call') + ' changed.' : 'No results changed.'}`, () => put(old));
}
