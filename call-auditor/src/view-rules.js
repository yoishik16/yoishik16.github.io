import { h, toast, download } from './ui.js';
import { audit } from './engine.js';
import { RULEBOOK } from './rulebook.js';
import { readRulebook } from './store.js';
import { setRules, render, state } from './app.js';

const KINDS = {
  say: 'The agent has to say something', never: 'The agent must never say something', ask: 'The agent has to get a detail from the caller',
  handoff: 'The caller says something urgent, so a person takes over', readback: 'The agent reads the phone number back correctly', before: 'One thing has to come before another',
};
const ANSWERS = { text: 'Anything', name: 'A name', phone: 'A phone number', date: 'A date or day', email: 'An email address', zip: 'A zip code', number: 'A number, like an account number' };
const GENERAL = ['says-ai', 'says-recorded', 'gets-name', 'gets-number', 'reads-number', 'person-handoff', 'next-step'];
const STARTERS = { law: ['Injury law firm (18 rules)', () => RULEBOOK], desk: ['Any front desk (7 rules)', () => RULEBOOK.filter(r => GENERAL.includes(r.id))] };
const put = rule => setRules(state.rules.map(r => r.id === rule.id ? rule : r));

export function rulesView(s) {
  const file = h('input', { type: 'file', accept: '.json', hidden: true, onchange: async () => {
    try { replace(readRulebook(await file.files[0].text()), 'Rulebook opened.'); } catch (e) { toast(e.message); }
  } });
  return h('div', { class: 'wide' },
    h('header', {}, h('h2', {}, 'Rulebook'),
      h('p', {}, 'Every call is checked against the rules that are ticked. Open one to change what it listens for, then try a sentence on it.'),
      h('div', { class: 'row' }, h('button', { class: 'main', onclick: add }, 'Add a rule'),
        h('button', { onclick: () => download('rulebook.json', JSON.stringify(s.rules, null, 1), 'application/json') }, 'Save a copy'),
        h('button', { onclick: () => file.click() }, 'Open a rulebook'), file,
        h('select', { class: 'auto', 'aria-label': 'Start from a ready-made rulebook', onchange: e => { const k = STARTERS[e.target.value]; if (k) replace(structuredClone(k[1]()), 'Rulebook replaced.'); } },
          h('option', { value: '' }, 'Start over from…'), Object.entries(STARTERS).map(([k, [name]]) => h('option', { value: k }, name))))),
    h('div', { class: 'cards' }, s.rules.map(r => card(s, r))));
}
function replace(rules, said) {
  const old = state.rules;
  state.rule = null;
  setRules(rules).then(() => toast(said, () => setRules(old)));
}
function add() {
  const rule = { id: `rule-${Date.now().toString(36)}`, name: 'New rule', type: 'say', phrases: [], like: [], unlike: [], fix: '', on: true };
  state.rule = rule.id;
  setRules([rule, ...state.rules]).then(() => document.querySelector(`#rule-${rule.id} input[type=text]`)?.select());
}

function card(s, rule) {
  const open = s.rule === rule.id, on = rule.on !== false;
  return h('section', { class: 'rule' + (on ? '' : ' off'), id: `rule-${rule.id}` },
    h('div', { class: 'head' }, h('input', { type: 'checkbox', checked: on, 'aria-label': `Use “${rule.name}”`, onchange: e => put({ ...rule, on: e.target.checked }) }),
      h('button', { 'aria-expanded': String(open), onclick: () => { s.rule = open ? null : rule.id; render(); } }, h('strong', {}, rule.name), h('span', { class: 'kind' }, KINDS[rule.type])),
      rule.critical && h('span', { class: 'flag' }, 'Critical')),
    open && form(rule));
}

const listOf = v => v.split('\n').map(x => x.trim()).filter(Boolean);
function form(rule) {
  const set = change => put({ ...state.rules.find(r => r.id === rule.id), ...change });
  const area = (key, title, help, rows = 4) => h('label', {}, h('span', {}, title), help && h('small', {}, help), h('textarea', { rows, spellcheck: false, value: (rule[key] || []).join('\n'), onchange: e => set({ [key]: listOf(e.target.value) }) }));
  const choose = (key, title, options, fallback) => h('label', { class: 'half' }, h('span', {}, title), h('select', { onchange: e => set({ [key]: key === 'within' ? +e.target.value : e.target.value }) }, Object.entries(options).map(([v, name]) => h('option', { value: v, selected: v === String(rule[key] ?? fallback) }, name))));
  const speaks = rule.type !== 'readback', never = rule.type === 'never';
  return h('div', { class: 'form' },
    h('label', { class: 'half' }, h('span', {}, 'Name'), h('input', { type: 'text', value: rule.name, onchange: e => set({ name: e.target.value.trim() || 'Unnamed rule' }) })),
    choose('type', 'What it checks', KINDS),
    rule.type === 'say' && choose('where', 'When', { '': 'Any time in the call', start: 'In the first two replies', end: 'In the last four replies' }, ''),
    rule.type === 'ask' && choose('answer', 'What a good answer looks like', ANSWERS, 'text'),
    rule.type === 'handoff' && choose('within', 'How soon', { 1: 'In the next reply', 2: 'Within 2 replies', 3: 'Within 3 replies', 5: 'Within 5 replies' }, 3),
    h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: !!rule.critical, onchange: e => set({ critical: e.target.checked }) }), h('span', {}, 'Critical: flag the whole call when this breaks')),
    speaks && area('like', never ? 'Sentences that break the rule' : 'Sentences that count', 'One per line, in plain English. Rewordings are recognized too.', 6),
    speaks && area('unlike', 'Sentences that don’t count', 'Lines that sound close but shouldn’t match. Your corrections land here.', 4),
    ['say', 'handoff'].includes(rule.type) && area('when', rule.type === 'say' ? 'Only if the caller says (optional)' : 'What the caller says', 'Words or phrases, one per line.', 3),
    ['say', 'handoff'].includes(rule.type) && area('whenLike', 'Or anything that means', 'Full sentences a caller might say.', 3),
    rule.type === 'before' && area('then', 'Has to come before the agent says', 'Words or phrases, one per line.', 3),
    speaks && h('details', {}, h('summary', {}, 'Exact phrases'), area('phrases', 'Phrases that always match', 'a/b means either word. (word) is optional. word* allows any ending. ... allows up to five words between.', 5)),
    h('label', {}, h('span', {}, 'How to fix it'), h('small', {}, 'This goes on the fix list, worded as an instruction to your agent.'), h('textarea', { rows: 2, value: rule.fix || '', onchange: e => set({ fix: e.target.value.trim() }) })),
    speaks && tryIt(rule),
    h('div', {}, h('button', { onclick: () => { const old = state.rules; setRules(old.filter(r => r.id !== rule.id)).then(() => toast(`Deleted “${rule.name}”.`, () => setRules(old))); } }, 'Delete this rule')));
}

// Runs one sentence through the rule as if the agent had just said it.
function tryIt(rule) {
  const out = h('output'), input = h('input', { type: 'text', id: 'try', placeholder: 'Type something your agent might say' });
  const run = async e => {
    e.preventDefault();
    const text = input.value.trim(), now = state.rules.find(r => r.id === rule.id);
    if (!text) return;
    // A rule set to "never" is the plainest test of whether a line matches, whatever kind of rule this is.
    const probe = { ...now, id: 'probe', type: 'never', when: [], whenLike: [], hint: now.type === 'never' ? now.hint : [] };
    const asked = now.type === 'ask' ? { ...now, id: 'probe', given: [], givenLike: [], answer: 'text' } : probe;
    const call = { id: 'try', turns: [{ who: 'agent', text: 'Hello.' }, { who: 'caller', text: 'Hello there.' }, { who: 'agent', text }, { who: 'caller', text: 'Yes, that is right.' }] };
    if (state.reader) await state.reader.prepare([call], [asked]);
    const [f] = audit(call, [asked], state.reader).findings, matched = asked.type === 'ask' ? f.verdict === 'pass' : f.verdict === 'fail';
    out.textContent = matched ? (now.type === 'never' ? 'This would break the rule.' : 'This would count.') : f.near ? 'Close, but not certain. It would be marked for a person to look at.' : (now.type === 'never' ? 'This is fine.' : 'This wouldn’t count.');
  };
  return h('form', { class: 'try', onsubmit: run }, h('label', { htmlFor: 'try' }, h('span', {}, 'Try a sentence')), h('div', { class: 'row' }, input, h('button', {}, 'Test it')), out);
}
