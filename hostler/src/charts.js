const NS = 'http://www.w3.org/2000/svg';
export const S = (tag, at = {}, ...kids) => { const e = document.createElementNS(NS, tag); for (const k in at) e.setAttribute(k, at[k]); e.append(...kids.filter(k => k != null)); return e; };
export const H = (tag, at = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const k in at) if (k.startsWith('on')) e.addEventListener(k.slice(2), at[k]); else if (at[k] === true) e.setAttribute(k, ''); else if (at[k] !== false && at[k] != null) e.setAttribute(k, at[k]);
  e.append(...kids.flat().filter(k => k != null)); return e;
};
const tip = () => document.getElementById('tip');
export function hint(el, text) {
  el.setAttribute('tabindex', '0'); el.setAttribute('aria-label', text);
  const show = (x, y) => { const t = tip(); t.textContent = text; t.hidden = false; t.style.left = Math.min(x + 12, innerWidth - t.offsetWidth - 8) + 'px'; t.style.top = Math.max(6, y - 40) + 'px'; };
  el.addEventListener('pointermove', e => show(e.clientX, e.clientY)); el.addEventListener('pointerleave', () => { tip().hidden = true; });
  el.addEventListener('focus', () => { const r = el.getBoundingClientRect(); show(r.x, r.y); }); el.addEventListener('blur', () => { tip().hidden = true; });
  return el;
}
const nice = m => { const p = 10 ** Math.floor(Math.log10(m || 1)); return [1, 2, 2.5, 5, 10].map(k => k * p).find(k => k >= m) || m; };

export function bars(rows, label) { // [{name, value, text}]
  const max = Math.max(...rows.map(r => r.value)), h = 52, svg = S('svg', { viewBox: `0 0 420 ${rows.length * h}`, role: 'img', 'aria-label': label });
  rows.forEach((r, i) => {
    const w = Math.max(3, r.value / max * 350), y = i * h;
    svg.append(S('text', { x: 0, y: y + 16, class: 'k' }, r.name), hint(S('path', { d: `M0 ${y + 23}h${w - 4}q4 0 4 4v10q0 4 -4 4h${4 - w}z`, fill: r.on ? 'var(--s2)' : '#9a9d9c' }), `${r.name}: ${r.text}`), S('text', { x: w + 8, y: y + 37, class: 'k' }, r.text));
  });
  return svg;
}

export function histogram(share, limit, label) {
  const last = Math.max(limit, share.length - 1), W = 420, h = 130, w = W / (last + 1), max = Math.max(...share);
  const svg = S('svg', { viewBox: `0 0 ${W} ${h + 24}`, role: 'img', 'aria-label': label });
  share.forEach((v, i) => { if (v < 1e-5) return; const y = v / max * h; svg.append(hint(S('rect', { x: i * w + 1, y: h - y, width: Math.max(1, w - 2), height: y, fill: 'var(--s1)' }), `${i} spots in use ${(v * 100).toFixed(1)}% of the time`)); });
  svg.append(S('line', { x1: 0, x2: W, y1: h, y2: h, stroke: '#8f8d85' }), S('text', { x: 0, y: h + 18 }, '0'), S('text', { x: W, y: h + 18, 'text-anchor': 'end' }, `${last} spots in use`));
  return svg;
}

export function lineChart(pts, { now, label }) { // [{x, y, half}]
  const W = 460, h = 210, l = 42, b = 30, x0 = pts[0].x, x1 = pts.at(-1).x, top = nice(Math.max(5, ...pts.map(p => p.y + p.half)));
  const X = x => l + (x - x0) / (x1 - x0) * (W - l - 12), Y = y => h - y / top * (h - 12);
  const svg = S('svg', { viewBox: `0 0 ${W} ${h + b + 14}`, role: 'img', 'aria-label': label });
  for (const k of [0, 0.5, 1]) svg.append(S('line', { x1: l, x2: W, y1: Y(top * k), y2: Y(top * k), stroke: '#d5d3cb' }), S('text', { x: l - 8, y: Y(top * k) + 5, 'text-anchor': 'end' }, String(+(top * k).toFixed(1))));
  svg.append(S('line', { x1: X(now), x2: X(now), y1: 6, y2: h, stroke: '#8f8d85', 'stroke-dasharray': '4 4' }), S('text', { x: X(now) - 6, y: 32, 'text-anchor': 'end' }, 'your rate'));
  svg.append(S('path', { d: 'M' + pts.map(p => `${X(p.x)} ${Y(p.y + p.half)}`).join('L') + 'L' + [...pts].reverse().map(p => `${X(p.x)} ${Y(Math.max(0, p.y - p.half))}`).join('L') + 'Z', fill: '#f4723033' }));
  svg.append(S('path', { d: 'M' + pts.map(p => `${X(p.x)} ${Y(p.y)}`).join('L'), fill: 'none', stroke: 'var(--s2)', 'stroke-width': 2 }));
  for (const p of pts) svg.append(hint(S('circle', { cx: X(p.x), cy: Y(p.y), r: 5, fill: 'var(--s2)', stroke: '#f6f5f1', 'stroke-width': 2 }), `${p.x.toFixed(0)} vehicles an hour: ${p.y.toFixed(1)} minutes stopped a day (give or take ${p.half.toFixed(1)})`));
  for (const p of [pts[0], pts.at(-1)]) svg.append(S('text', { x: X(p.x), y: h + 20, 'text-anchor': p === pts[0] ? 'start' : 'end' }, p.x.toFixed(0)));
  svg.append(S('text', { x: (l + W) / 2, y: h + 20, 'text-anchor': 'middle' }, 'vehicles an hour'));
  return svg;
}

export function yamazumi(groups, limit) {
  const people = groups.flatMap(g => g.people.map((p, i) => ({ g, p, n: i + 1 }))), colW = 62, h = 230, l = 34, W = l + people.length * colW + 10;
  const Y = m => h - m / 60 * (h - 14), svg = S('svg', { viewBox: `0 0 ${W} ${h + 48}`, role: 'img', 'aria-label': 'Minutes of work per person each hour', style: `max-width:${W * 1.35}px;min-width:${Math.min(W, 700)}px` });
  for (const m of [0, 30, 60]) svg.append(S('line', { x1: l, x2: W, y1: Y(m), y2: Y(m), stroke: '#d5d3cb' }), S('text', { x: l - 6, y: Y(m) + 5, 'text-anchor': 'end' }, String(m)));
  people.forEach(({ g, p, n }, i) => {
    let y = h; const x = l + i * colW + 9;
    g.tasks.forEach((t, k) => { const m = p.tasks[t.id] || 0; if (!m) return; const d = m / 60 * (h - 14); y -= d; svg.append(hint(S('rect', { x, y: y + 1, width: colW - 18, height: Math.max(1, d - 2), fill: `var(--s${k + 1})` }), `${g.role} ${n}, ${t.name}: ${m.toFixed(1)} min an hour`)); });
    svg.append(S('text', { x: x + (colW - 18) / 2, y: h + 18, 'text-anchor': 'middle' }, `${p.total.toFixed(0)} min`));
    if (n === 1) svg.append(S('text', { x, y: h + 38, class: 'k' }, g.role));
  });
  svg.append(S('line', { x1: l, x2: W, y1: Y(limit), y2: Y(limit), stroke: '#23282b', 'stroke-width': 2, 'stroke-dasharray': '6 4' }), S('text', { x: W, y: Y(limit) - 6, 'text-anchor': 'end', class: 'k' }, `${limit} min limit`));
  return svg;
}
