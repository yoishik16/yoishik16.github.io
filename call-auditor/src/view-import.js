import { h } from './ui.js';
import { parse } from './parse.js';
import { setCalls, readFiles, uniqueIds, loadPractice } from './app.js';

export function openImport() {
  const box = h('textarea', { id: 'paste', placeholder: 'Agent: Thanks for calling, how can I help?\nCaller: Hi, I was in an accident last week.', spellcheck: false });
  const error = h('p', { class: 'error', role: 'alert' });
  const files = h('input', { type: 'file', multiple: true, accept: '.txt,.csv,.json,.vtt,.srt,text/*', hidden: true, onchange: () => { dialog.close(); readFiles(files.files); } });
  const dialog = h('dialog', { onclose: () => dialog.remove() }, h('form', { method: 'dialog', onsubmit: e => {
    e.preventDefault();
    try { const calls = uniqueIds(parse(box.value, 'Pasted call')); dialog.close(); setCalls(calls, false); } catch (x) { error.textContent = x.message; box.focus(); }
  } },
    h('h2', {}, 'Bring in calls'),
    h('p', {}, 'Use transcripts from your phone or AI agent tool. They’re read in this browser and forgotten when you close the tab.'),
    h('div', { class: 'drop' }, h('button', { type: 'button', onclick: () => files.click() }, 'Choose files'), files, h('span', { class: 'soft' }, 'or drop them here. Text, CSV, JSON or VTT.')),
    h('label', { htmlFor: 'paste' }, 'Or paste a transcript, one line per speaker'), box, error,
    h('p', { class: 'soft' }, 'Pasting more than one? Put a line like “=== Call 2” between them.'),
    h('div', { class: 'row' }, h('button', { class: 'main' }, 'Check these calls'), h('button', { type: 'button', onclick: () => dialog.close() }, 'Cancel'),
      h('button', { type: 'button', class: 'text', onclick: () => { dialog.close(); loadPractice(); } }, 'Load the practice calls'))));
  document.body.append(dialog);
  dialog.showModal();
}
