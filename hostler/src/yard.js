// Draws the yard and plays a logged run back.
import { makeLayout } from './layout.js';
const COLOR = { JIS: '#338ced', JIT: '#e76624', WOW: '#00a888', MIX: '#e9e6dc' }, LETTER = { JIS: 'S', JIT: 'J', WOW: 'W', MIX: 'M' };

export function yardView(canvas, { s, flows, events, hours, onTime }) {
  const L = makeLayout(s.spots, s.doors), ctx = canvas.getContext('2d'), still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let T = 0, i = 0, state = new Map(), down = false, playing = false, raf = 0, last = 0, view;
  const pad = 46;                                       // building depth shown
  const place = p => p[0] === 'D' ? { x: L.doors[+p.slice(1) - 1].x, y: L.size.stallL / 2 + 1 } : L.spots[+p.slice(1) - 1];
  const gate = n => ({ x: L.width - 14 - (n % 9) * 13, y: L.height - 6 });
  const fit = () => {
    const w = canvas.clientWidth, wide = w > 560, a = L.height + pad, b = L.width;
    const k = wide ? Math.min(w / a, 470 / b) : Math.min(w / b, 620 / a), dpr = Math.min(2, devicePixelRatio || 1);
    const H = Math.round((wide ? b : a) * k);
    canvas.style.height = H + 'px'; canvas.width = w * dpr; canvas.height = H * dpr;
    view = { k, dpr, wide, ox: (w - (wide ? a : b) * k) / 2 };
  };
  const step = e => {
    if (e.ev === 'line stopped') { down = true; return; }
    if (e.ev === 'line restarted') { down = false; return; }
    if (e.ev === 'left') { state.delete(e.id); return; }
    const t = state.get(e.id) || { m: flows[e.flow].method }; state.set(e.id, t);
    if (e.place) { t.to = place(e.place); t.out = false; } else if (!t.to) t.out = true;
    if (e.ev === 'emptied' || e.ev === 'empty parked') t.empty = true;
  };
  const seek = to => {
    if (to < T || to - T > 3) { if (to < T) { i = 0; state = new Map(); down = false; } while (i < events.length && events[i].t <= to) step(events[i++]); for (const t of state.values()) if (t.to) { t.x = t.to.x; t.y = t.to.y; } }
    else while (i < events.length && events[i].t <= to) step(events[i++]);
    T = to;
  };
  const draw = () => {
    const { k, dpr, wide, ox } = view;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.translate(ox, 0);
    if (wide) ctx.transform(0, k, k, 0, pad * k, 0); else ctx.transform(k, 0, 0, k, 0, pad * k); // building at the left, or on top when narrow
    ctx.fillStyle = '#4b5256'; ctx.fillRect(0, -pad, L.width, pad);
    ctx.fillStyle = down ? '#d23c3c' : '#8a9296'; ctx.fillRect(8, -pad + 9, L.width - 16, 10);
    ctx.fillStyle = '#16191b'; for (const d of L.doors) ctx.fillRect(d.x - 4.5, -5, 9, 5);
    ctx.strokeStyle = '#f5c518'; ctx.lineWidth = 0.8; ctx.beginPath();
    const { stallW: w, stallL: len } = L.size;
    for (const p of L.spots) { const a = p.x - w / 2, c = p.y - len / 2; const open = p.flip ? c + len : c, back = p.flip ? c : c + len; ctx.moveTo(a, open); ctx.lineTo(a, back); ctx.lineTo(a + w, back); ctx.lineTo(a + w, open); }
    ctx.stroke();
    let n = 0;
    for (const t of state.values()) {
      const to = t.to || gate(n++);
      if (t.x == null || still) { t.x = to.x; t.y = to.y; }
      const f = playing ? 0.18 : 1; t.x += (to.x - t.x) * f; t.y += (to.y - t.y) * f;
      const l = t.to ? 53 : 12, x = t.x - 4.25, y = t.y - l / 2;
      if (t.empty) { ctx.strokeStyle = '#cfd3d5'; ctx.lineWidth = 1; ctx.strokeRect(x + 0.5, y, 7.5, l); }
      else {
        ctx.fillStyle = COLOR[t.m]; ctx.fillRect(x, y, 8.5, l);
        if (t.to) { ctx.save(); ctx.translate(t.x, t.y); if (wide) ctx.transform(0, 1, 1, 0, 0, 0); ctx.fillStyle = '#14181a'; ctx.font = '700 8.5px Gudea, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(LETTER[t.m], 0, 0.3); ctx.restore(); }
      }
    }
    let loaded = 0, empty = 0, door = 0;
    for (const t of state.values()) if (t.to) { if (t.to.y < 40) door++; else if (t.empty) empty++; else loaded++; }
    onTime?.({ T, hours, loaded, empty, door, gate: n, down });
  };
  const tick = now => { if (!playing) return; if (!canvas.isConnected) { playing = false; return; } const d = Math.min(0.1, (now - last) / 1000); last = now; seek(T + d * 0.5); if (T >= hours - 0.05) playing = false; draw(); raf = requestAnimationFrame(tick); };
  const api = {
    play() { if (T >= hours - 0.1) seek(24); playing = true; last = performance.now(); raf = requestAnimationFrame(tick); },
    pause() { playing = false; cancelAnimationFrame(raf); },
    get playing() { return playing; },
    go(t) { const p = playing; playing = false; seek(t); draw(); if (p) api.play(); },
    resize() { fit(); draw(); },
  };
  fit(); seek(34); draw();
  return api;
}
