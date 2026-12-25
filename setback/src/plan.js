// Draws the lot as a plan and lets the project be dragged around on it.
import * as g from './geometry.js';

const NS = 'http://www.w3.org/2000/svg';
const el = (n, a = {}, text) => { const e = document.createElementNS(NS, n); for (const k in a) e.setAttribute(k, a[k]); if (text != null) e.textContent = text; return e; };

// Closest pair of points between a ring and some segments.
function nearest(ring, segs) {
  let best = { d: Infinity };
  const drop = (p, a, b) => { const v = g.sub(b, a), l = g.dot(v, v), t = l ? Math.max(0, Math.min(1, g.dot(g.sub(p, a), v) / l)) : 0; return g.lerp(a, b, t); };
  const take = (p, q) => { const d = g.len(g.sub(p, q)); if (d < best.d - 1e-6) best = { d, p, q }; };
  for (const [a, b] of g.edgesOf(ring)) for (const [c, d] of segs) {
    take(g.mid(a, b), drop(g.mid(a, b), c, d)); // prefer the middle of a wall when it ties
    take(a, drop(a, c, d)); take(drop(c, a, b), c); take(drop(d, a, b), d);
  }
  return best;
}

export function drawPlan(host, state, on) {
  const { site, p, result, removed } = state, W = host.clientWidth, H = host.clientHeight;
  if (!W || !H) return;
  const xs = site.lot.map(q => q[0]), ys = site.lot.map(q => q[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const k = Math.min((W - 60) / (x1 - x0), (H - 118) / (y1 - y0));
  const cx = W / 2 - k * (x0 + x1) / 2, cy = (H - 26) / 2 + k * (y0 + y1) / 2;
  const s = ([x, y]) => [cx + k * x, cy - k * y], pts = r => r.map(q => s(q).map(n => n.toFixed(1)).join()).join(' ');
  const path = mp => mp.map(poly => poly.map(r => 'M' + g.open(r).map(q => s(q).map(n => n.toFixed(1)).join()).join('L') + 'Z').join('')).join('');
  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, 'aria-label': 'Plan of the lot, with the street at the bottom' });
  const put = (n, a, t) => svg.appendChild(el(n, a, t));

  site.neighbours.forEach(r => put('polygon', { points: pts(r), class: 'next' }));
  site.around.forEach(r => put('polygon', { points: pts(r), class: 'nextb' }));
  put('polygon', { points: pts(site.lot), class: 'lotpoly' });
  put('path', { d: path(site.rearYard), class: 'yard' });
  put('polygon', { points: pts(site.lot), class: 'lotpoly', style: 'fill:none' });
  put('path', { d: path(site.house.shape), class: 'house', 'fill-rule': 'evenodd' });
  site.others.forEach(b => put('path', { d: path(b.shape), class: removed.has(b.id) ? 'gone' : 'old' }));
  const hc = s([(Math.min(...site.houseRing.map(q => q[0])) + Math.max(...site.houseRing.map(q => q[0]))) / 2, (Math.min(...site.houseRing.map(q => q[1])) + Math.max(...site.houseRing.map(q => q[1]))) / 2]);
  put('text', { x: hc[0], y: hc[1] + 5, class: 'lab' }, 'House');
  put('text', { x: s([(x0 + x1) / 2, 0])[0], y: s([0, y0])[1] + 30, class: 'lab' }, site.frontStreet ?? 'Street');
  if (site.laneEdges.some(e => e.role === 'rear')) put('text', { x: s([(x0 + x1) / 2, 0])[0], y: s([0, y1])[1] - 12, class: 'lab soft' }, 'Lane');

  const ring = result.ring, made = put('polygon', { points: pts(ring), class: 'made ' + p.type, tabindex: 0, role: 'group', 'aria-label': `${state.name}. Drag it, or move it with the arrow keys.` });
  const small = Math.min(p.w, p.d) * k < 34 || p.w * k < 60;
  if (!small) { const c = s([p.x, p.y]); put('text', { x: c[0], y: c[1] + 5, class: 'madelab' }, state.short); }

  // Dimension lines to the rear line, the nearest side line and the house
  const by = f => site.edges.filter(f).map(e => e.seg);
  for (const segs of [by(e => e.role === 'rear'), by(e => e.role === 'side'), g.edgesOf(site.houseRing)]) {
    if (!segs.length || ring.some(q => !g.inside(q, site.lot) && Math.min(...g.edgesOf(site.lot).map(e => g.pointSegment(q, ...e))) > 0.02)) continue;
    const n = nearest(ring, segs);
    if (!(n.d > 0.02) || n.d > 60) continue;
    const a = s(n.p), b = s(n.q), m = g.mid(a, b), up = Math.abs(a[1] - b[1]) > Math.abs(a[0] - b[0]);
    put('line', { x1: a[0], y1: a[1], x2: b[0], y2: b[1], class: 'dim' });
    for (const e of [a, b]) put('circle', { cx: e[0], cy: e[1], r: 2.6, fill: 'var(--tape-ink)' });
    const label = `${n.d.toFixed(2)} m`;
    if (up) put('text', { x: m[0] + 8, y: m[1] + 5, class: 'dimt' }, label);
    else put('text', { x: Math.max(30, Math.min(W - 30, m[0])), y: m[1] - 8, class: 'dimt', 'text-anchor': 'middle' }, label);
  }

  // North arrow and a five-metre bar
  const o = site.to([0, 0]), nn = g.sub(site.to([0, 1]), o), l = g.len(nn), N = [nn[0] / l, -nn[1] / l], c = [W - 34, 38];
  put('path', { class: 'tool', d: `M${c[0] - N[0] * 15} ${c[1] - N[1] * 15}L${c[0] + N[0] * 15} ${c[1] + N[1] * 15}m${-N[0] * 8 - N[1] * 5} ${-N[1] * 8 + N[0] * 5}L${c[0] + N[0] * 15} ${c[1] + N[1] * 15}l${-N[0] * 8 + N[1] * 5} ${-N[1] * 8 - N[0] * 5}` });
  put('text', { x: c[0] + N[0] * 25, y: c[1] + N[1] * 25 + 5, class: 'lab' }, 'N');
  put('path', { class: 'tool', d: `M18 ${H - 22}v7h${5 * k}v-7` }); put('text', { x: 18 + 2.5 * k, y: H - 26, class: 'lab' }, '5 m');

  made.addEventListener('pointerdown', e => {
    e.preventDefault(); made.focus({ preventScroll: true });
    const from = [e.clientX, e.clientY], start = [p.x, p.y];
    const move = ev => on.move(start[0] + (ev.clientX - from[0]) / k, start[1] - (ev.clientY - from[1]) / k);
    const done = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', done); removeEventListener('pointercancel', done); on.drop(); };
    addEventListener('pointermove', move); addEventListener('pointerup', done); addEventListener('pointercancel', done);
  });
  made.addEventListener('keydown', e => {
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key];
    if (!d) return;
    e.preventDefault(); const q = e.shiftKey ? 1 : 0.1; on.move(p.x + d[0] * q, p.y + d[1] * q); on.drop();
  });
  const had = host.contains(document.activeElement);
  host.replaceChildren(svg);
  if (had) made.focus({ preventScroll: true });
}
