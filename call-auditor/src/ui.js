// Small helpers for building the page. Text always goes in as text, never as HTML, because transcripts are untrusted.
export function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k in el && k !== 'list') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat(9).filter(k => k !== null && k !== undefined && k !== false));
  return el;
}
let timer;
export function toast(text, undo) {
  const box = document.getElementById('toast');
  clearTimeout(timer);
  box.replaceChildren(text, undo ? h('button', { onclick: () => { box.replaceChildren(); undo(); } }, 'Undo') : '');
  timer = setTimeout(() => box.replaceChildren(), undo ? 9000 : 4500);
}
export function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  h('a', { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export async function copy(text) {
  try { await navigator.clipboard.writeText(text); toast('Copied.'); }
  catch { toast('Your browser blocked copying. Select the text and copy it instead.'); }
}
export const count = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
