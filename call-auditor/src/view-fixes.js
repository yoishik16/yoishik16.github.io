import { h, copy, count } from './ui.js';
import { fixes, render } from './app.js';
import { instructions } from './export.js';

export function fixView(s) {
  const list = fixes(), looks = s.audits.reduce((n, a) => n + a.unsure, 0);
  if (!list.length) return h('div', { class: 'wide' }, h('header', {}, h('h2', {}, 'Fix list'), h('p', {}, s.calls.length ? 'No rule was broken in these calls, so there’s nothing to fix.' : 'Bring in some calls first.')));
  const open = (id, rule) => { Object.assign(s, { tab: 'calls', call: s.calls.findIndex(c => c.id === id), open: rule, filter: 'all', reading: true }); render(false); document.querySelector('.turn.lit')?.scrollIntoView({ block: 'center' }); };
  return h('div', { class: 'wide' },
    h('header', {}, h('h2', {}, `${count(list.length, 'thing')} to fix in your agent’s setup`),
      h('p', {}, `Counted across ${count(s.calls.length, 'call')}, critical rules first. Copy the instructions into your agent’s prompt, make new test calls, and check those here.`, looks ? ` ${count(looks, 'finding')} still ${looks === 1 ? 'needs' : 'need'} your eyes and ${looks === 1 ? 'isn’t' : 'aren’t'} counted.` : ''),
      h('div', {}, h('button', { class: 'main', onclick: () => copy(instructions(list)) }, 'Copy all instructions'))),
    h('div', { class: 'cards' }, list.map(f => {
      const bar = h('i'); bar.style.width = `${100 * f.failed / f.came}%`;
      return h('section', { class: 'fix' },
        h('div', { class: 'score' }, h('h3', {}, f.rule.name), h('span', {}, `Broken in ${f.failed} of ${f.came}`)),
        h('div', { class: 'meter', 'aria-hidden': 'true' }, bar),
        f.rule.fix && h('blockquote', {}, f.rule.fix),
        h('div', { class: 'row' }, h('span', { class: 'soft' }, 'See it in'), f.calls.map(id => h('button', { class: 'text', onclick: () => open(id, f.rule.id) }, id))));
    })));
}
