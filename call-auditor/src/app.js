import { parse } from './parse.js';
import { audit, applyReviews, fixList } from './engine.js';
import { RULEBOOK } from './rulebook.js';
import { loadReader } from './load-model.js';
import { loadRules, saveRules } from './store.js';
import { h, toast, count } from './ui.js';
import { callsView } from './view-calls.js';
import { rulesView } from './view-rules.js';
import { fixView } from './view-fixes.js';
import { openImport } from './view-import.js';

export const state = {
  tab: 'calls', rules: loadRules(RULEBOOK), calls: [], audits: [], reviews: {}, // reviews: { callId: { ruleId: verdict } }
  practice: false, call: 0, open: null, filter: 'all', picking: null, reading: false, rule: null, reader: null, loading: 0, busy: false, failed: false,
};
const main = document.getElementById('main'), tabs = document.getElementById('tabs'), engine = document.getElementById('engine');
const VIEWS = { calls: callsView, rules: rulesView, fixes: fixView };

export function render(keepScroll = true) {
  const at = keepScroll ? [...main.querySelectorAll('.pane')].map(p => p.scrollTop) : [], page = scrollY;
  const names = { calls: 'Calls', rules: 'Rulebook', fixes: 'Fix list' };
  tabs.replaceChildren(...Object.keys(names).map(k => h('button', { 'aria-current': state.tab === k ? 'page' : null, onclick: () => go(k) }, names[k])));
  main.replaceChildren(VIEWS[state.tab](state));
  main.querySelectorAll('.pane').forEach((p, i) => { p.style.scrollBehavior = 'auto'; p.scrollTop = at[i] || 0; p.style.scrollBehavior = ''; });
  scrollTo(0, keepScroll ? page : 0);
  status();
}
export function go(tab) { state.tab = tab; state.picking = null; render(false); }

function status() {
  engine.textContent = state.failed ? 'Checking by phrases only. The language model didn’t load.'
    : !state.reader ? `Loading the language model, ${Math.round(state.loading * 100)}%. Results are a first pass until then.`
    : state.busy ? 'Reading calls…' : 'Nothing you load leaves this browser.';
}

// Audits every call again. Runs after an import, a correction or a rule change.
let turn = 0;
export async function recheck() {
  const mine = ++turn;
  if (state.reader) {
    state.busy = true; status();
    await state.reader.prepare(state.calls, state.rules, p => { if (mine === turn) engine.textContent = `Reading calls, ${Math.round(p * 100)}%`; });
    if (mine !== turn) return;
    state.busy = false;
  }
  const before = state.audits;
  state.audits = state.calls.map(c => applyReviews(audit(c, state.rules, state.reader), state.reviews[c.id], state.rules));
  render();
  return before;
}
export function setRules(rules) {
  state.rules = rules;
  if (!saveRules(rules)) toast('This browser wouldn’t save the rulebook. Use “Save a copy” to keep it.');
  return recheck();
}
export function setCalls(calls, practice) {
  Object.assign(state, { calls, practice, audits: [], reviews: {}, call: 0, open: null, picking: null, filter: 'all', reading: false, tab: 'calls' });
  state.audits = calls.map(c => audit(c, state.rules, null));
  render(false);
  return recheck();
}
export const fixes = () => fixList(state.audits, state.rules.filter(r => r.on !== false));

export async function readFiles(files) {
  const calls = [], problems = [];
  for (const f of files) {
    try { calls.push(...parse(await f.text(), f.name)); } catch (e) { problems.push(`${f.name}: ${e.message}`); }
  }
  if (calls.length) { uniqueIds(calls); setCalls(calls, false); }
  if (problems.length) toast(problems.join(' ')); else toast(`Loaded ${count(calls.length, 'call')}.`);
}
export function uniqueIds(calls) {
  const seen = new Set();
  for (const c of calls) { let id = c.id, n = 2; while (seen.has(id)) id = `${c.id} (${n++})`; c.id = id; seen.add(id); }
  return calls;
}
export async function loadPractice() {
  const text = await (await fetch(new URL('../data/practice-calls.txt', import.meta.url))).text();
  const ready = setCalls(parse(text, 'practice.txt'), true);
  state.call = 1; // The first practice call is clean, so open on one with something to see.
  render(false);
  await ready;
}

addEventListener('beforeunload', e => { if (state.calls.length && !state.practice && Object.keys(state.reviews).length) e.preventDefault(); });
for (const type of ['dragover', 'dragleave', 'drop']) addEventListener(type, e => {
  if (![...e.dataTransfer?.types || []].includes('Files')) return;
  e.preventDefault();
  document.body.classList.toggle('over', type === 'dragover');
  if (type === 'drop') { document.querySelector('dialog')?.close(); readFiles(e.dataTransfer.files); }
});

render();
loadPractice().catch(() => { toast('The practice calls didn’t load. You can still bring in your own.'); openImport(); });
loadReader(p => { state.loading = p; if (!state.reader) status(); })
  .then(reader => { state.reader = reader; return recheck(); })
  .catch(e => { console.error(e); state.failed = true; state.reader = null; recheck(); });
