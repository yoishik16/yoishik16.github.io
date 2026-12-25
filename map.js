{
  const $ = id => document.getElementById(id);
  const cv = $('map'), cx = cv.getContext('2d');
  const key = (x, y) => x + ',' + y;
  const at = new Map(MAP.cells.map((c, i) => [key(c[0], c[1]), i]));
  const total = MAP.cells.reduce((s, c) => s + c[2], 0);
  const top = Math.max(...MAP.cells.map(c => c[2]));
  const calm = matchMedia('(prefers-reduced-motion:reduce)').matches;
  const LIMIT = 10;
  let mode = 'model', own = [], cursor = null, step = 1, raf = 0;
  const shade = MAP.cells.map(() => 0); // 0 uncovered, 1 covered; eased between the two

  // A camera covers its own square and the four that touch it (centres within 500 m).
  const reach = sites => {
    const on = new Set();
    for (const [x, y] of sites) for (const [a, b] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const i = at.get(key(x + a, y + b));
      if (i !== undefined) on.add(i);
    }
    return on;
  };
  const modelSet = reach(MAP.model);
  const covered = () => mode === 'city' ? new Set(MAP.cells.flatMap((c, i) => c[3] ? [i] : [])) : mode === 'model' ? modelSet : reach(own);
  let on = covered();

  const draw = () => {
    const w = cv.clientWidth, h = cv.clientHeight, d = devicePixelRatio || 1;
    if (cv.width !== Math.round(w * d) || cv.height !== Math.round(h * d)) { cv.width = Math.round(w * d); cv.height = Math.round(h * d); }
    cx.setTransform(d, 0, 0, d, 0, 0);
    cx.clearRect(0, 0, w, h);
    step = w / MAP.cols;
    const px = v => (v + .5) * step;
    cx.fillStyle = '#fff';
    MAP.cells.forEach((c, i) => {
      cx.globalAlpha = .3 + .7 * shade[i];
      cx.beginPath();
      cx.arc(px(c[0]), px(c[1]), step * (.2 + .62 * Math.sqrt(c[2] / top)), 0, 7);
      cx.fill();
    });
    cx.globalAlpha = 1;
    if (mode === 'own') {
      cx.fillStyle = '#e4002b'; cx.strokeStyle = '#fff'; cx.lineWidth = 2;
      for (const [x, y] of own) { cx.beginPath(); cx.arc(px(x), px(y), Math.max(5, step * .7), 0, 7); cx.fill(); cx.stroke(); }
      if (cursor) cx.strokeRect(px(cursor[0]) - step, px(cursor[1]) - step, step * 2, step * 2);
    }
    cx.fillStyle = '#fff';
    cx.font = `600 ${w < 480 ? 13 : 15}px Overpass, Arial, sans-serif`;
    cx.fillText('Lake Ontario', px(52), px(50));
  };
  const ease = () => {
    let busy = false;
    shade.forEach((s, i) => {
      const goal = on.has(i) ? 1 : 0;
      if (Math.abs(goal - s) > .02 && !calm) { shade[i] = s + (goal - s) * .18; busy = true; } else shade[i] = goal;
    });
    draw();
    raf = busy ? requestAnimationFrame(ease) : 0;
  };
  const show = () => {
    on = covered();
    let share = mode === 'own' ? 0 : MAP.share[mode];
    if (mode === 'own') for (const i of on) share += 100 * MAP.cells[i][2] / total;
    $('pct').textContent = mode === 'own' ? share.toFixed(1) + '%' : Math.round(share) + '%';
    const left = LIMIT - own.length;
    $('say').textContent = {
      city: 'of Toronto’s collision risk is within 500 m of a camera on the city’s list.',
      model: 'of Toronto’s collision risk is within 500 m of a camera when the model picks the 150 sites.',
      own: left ? `covered. Tap the map to place ${left} ${own.length ? 'more ' : ''}camera${left > 1 ? 's' : ''}. The best possible ten reach ${MAP.share.best10.toFixed(1)}%.`
        : `covered with ten cameras. The best possible ten reach ${MAP.share.best10.toFixed(1)}%.`,
    }[mode];
    for (const m of ['city', 'model', 'own']) $('m-' + m).setAttribute('aria-pressed', m === mode);
    $('tools').hidden = mode !== 'own';
    cv.className = mode === 'own' ? 'own' : '';
    cancelAnimationFrame(raf);
    ease();
  };
  const place = (x, y) => {
    // Snap to the nearest square with data, within two squares of the tap.
    let hit = null, far = 6.3;
    for (const c of MAP.cells) { const d = (c[0] - x) ** 2 + (c[1] - y) ** 2; if (d < far) { far = d; hit = c; } }
    if (!hit) return;
    const had = own.findIndex(o => o[0] === hit[0] && o[1] === hit[1]);
    if (had >= 0) own.splice(had, 1); else if (own.length < LIMIT) own.push([hit[0], hit[1]]);
    show();
  };
  for (const m of ['city', 'model', 'own']) $('m-' + m).addEventListener('click', () => { mode = m; show(); });
  $('undo').addEventListener('click', () => { own.pop(); show(); });
  $('clear').addEventListener('click', () => { own = []; show(); });
  cv.addEventListener('click', e => {
    if (mode !== 'own') return;
    const r = cv.getBoundingClientRect();
    cursor = null;
    place((e.clientX - r.left) / step - .5, (e.clientY - r.top) / step - .5);
  });
  cv.addEventListener('keydown', e => {
    if (mode !== 'own') return;
    const go = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (go) {
      const [x, y] = cursor || [41, 45];
      cursor = [Math.min(MAP.cols - 1, Math.max(0, x + go[0])), Math.min(MAP.rows - 1, Math.max(0, y + go[1]))];
      draw();
    } else if (e.key === 'Enter' || e.key === ' ') { if (cursor) place(...cursor); } else return;
    e.preventDefault();
  });
  const sized = new ResizeObserver(draw);
  sized.observe(cv);
  document.fonts?.ready.then(draw);
  show();
}
