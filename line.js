{
  // A small production line. Three stations take turns being the slowest step,
  // and fixing one moves the queue to the next.
  const $ = id => document.getElementById(id);
  const svg = $('line'), still = matchMedia('(prefers-reduced-motion:reduce)').matches;
  const SPEED = 150, GAP = 74, ARRIVE = .9, FAST = .4;
  const stations = [
    { name: 'Sort', slow: 2.6, before: 'This line is jammed. Everything is waiting on Sort, where parcels are read by hand.',
      after: 'Sort now has a live screen. At FedEx Ground I automated the reports and cut manual reporting time by 80%. The queue has moved to Pack.' },
    { name: 'Pack', slow: 1.7,
      after: 'Pack has a new workstation. At Amazon I redesigned packing layouts with the people who use them. The queue has moved to Check.' },
    { name: 'Check', slow: 1.1,
      after: 'Check has an AI helper. At Super.com I build agents that investigate alerts. Nothing is waiting now, and that’s my job: find the slowest step, fix it, repeat.' },
  ];
  let fixed = 0, W, H, S, segs, len, stops, boxes, wait, seed, flying = false, paused = false, seen = true, last = 0, nodes = new Map();
  const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const time = i => i < fixed ? FAST : stations[i].slow;
  const rate = () => Math.round(60 / Math.max(ARRIVE, ...stations.map((_, i) => time(i) + GAP / SPEED)));

  // ---- layout: one long belt when there is room, three stacked belts on a phone
  const layout = () => {
    const vw = svg.clientWidth;
    if (vw >= 700) {
      const k = Math.min(1.12, vw / 1080); W = vw / k; H = 372; S = 1;
      segs = [[-60, W + 60, 306]];
      stops = [-300, 0, 300].map(d => 60 + W / 2 + d);
    } else {
      W = 400; H = 610; S = .7;
      segs = [[-60, 364, 178], [364, 36, 378], [36, 470, 578]];
      stops = [];
    }
    len = 0;
    segs = segs.map(([a, b, y], i) => { const g = { a, b, y, s: len, L: Math.abs(b - a), dir: Math.sign(b - a) }; len += g.L; g.drop = segs[i + 1] ? segs[i + 1][2] - y : 0; len += g.drop; return g; });
    if (!stops.length) stops = segs.map(g => g.s + Math.abs(205 - g.a));
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.style.height = vw / W * H + 'px';
  };
  const at = s => {
    for (const g of segs) {
      if (s <= g.s + g.L) return [g.a + g.dir * (s - g.s), g.y];
      if (s <= g.s + g.L + g.drop) return [g.b, g.y + s - g.s - g.L];
    }
    return [W + 99, H];
  };

  // ---- drawing
  const r = (x, y, w, h, f, q = 0) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${f}" rx="${q}"/>`;
  const c = (x, y, q, f) => `<circle cx="${x}" cy="${y}" r="${q}" fill="${f}"/>`;
  const p = (d, f) => `<path d="${d}" fill="${f}"/>`;
  const l = (d, s, w) => `<path d="${d}" fill="none" stroke="${s}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
  const INK = '#1b1a17', BLUE = '#1f4fd8', SHADE = '#163a9f', VEST = '#ff5a1f', VSH = '#d9430d', CARD = '#d99f5f', CSH = '#b97d40', PAPER = '#fff8e6', WALL = '#f5b800';

  const person = (skin, hair) => `<g class="worker">${p('M-27 0V-62Q-27-88 0-88T27-62V0Z', VEST)}${p('M6 0V-88Q27-86 27-62V0Z', VSH)}${r(-27, -44, 54, 8, '#ffe9a8')}
    ${r(-7, -98, 14, 14, skin)}${c(0, -112, 19, skin)}${hair}
    <g class="arm">${l('M-24-64L-38-34L-14-14', VEST, 13)}${c(-13, -13, 8, skin)}</g><g class="arm b">${l('M24-64L38-34L14-14', VSH, 13)}${c(13, -13, 8, skin)}</g></g>`;
  const people = [
    person('#8d5a3a', p('M-20-114Q-21-136 0-136T20-114Q12-124 0-124T-20-114Z', INK)),
    person('#f0b98d', p('M-21-100Q-25-136 0-136T21-100L15-100Q17-122 0-122T-15-100Z', '#6b3416')),
    person('#c98a5c', p('M-22-114H26V-119H20Q19-136 0-136T-20-119Z', BLUE)),
  ];
  const mess = [
    `<g class="old">${[0, 1, 2, 3, 4, 5, 6].map(i => r(44 + (i * 7) % 5, -9 - i * 7, 34, 6, i % 2 ? PAPER : '#fff')).join('')}</g>`,
    `<g class="old"><g transform="rotate(-5 62 0)">${r(42, -34, 40, 34, CARD)}${r(46, -62, 32, 28, CSH)}${r(40, -92, 40, 30, CARD)}</g></g>`,
    `<g class="old">${l('M52-60L66-42', INK, 7)}${c(44, -70, 17, INK)}${c(44, -70, 12, '#d8ecff')}</g>`,
  ];
  const tools = [
    `<g class="new">${r(36, -140, 62, 78, INK, 5)}${r(41, -135, 52, 58, '#fff')}${r(47, -102, 9, 20, BLUE)}${r(60, -116, 9, 34, BLUE)}${r(73, -128, 9, 46, VEST)}${r(62, -62, 10, 62, INK)}</g>`,
    `<g class="new">${r(38, -132, 58, 7, SHADE)}${r(38, -86, 58, 7, SHADE)}${r(38, -40, 58, 7, SHADE)}${r(90, -138, 7, 138, SHADE)}${r(44, -160, 30, 28, CARD)}${r(64, -160, 10, 28, CSH)}${c(58, -100, 14, '#fff')}${c(58, -100, 6, WALL)}${[0, 1, 2, 3].map(i => r(44, -46 - i * 7, 40, 5, i % 2 ? CARD : CSH)).join('')}</g>`,
    `<g class="new"><path class="beam" d="M66-76L-24 0H28Z" fill="#fff" opacity=".55"/>${l('M68-150V-134', INK, 4)}${c(68, -152, 6, VEST)}${r(40, -134, 56, 46, '#fff', 14)}${r(80, -134, 16, 46, '#d9deea', 8)}${r(47, -124, 40, 22, INK, 10)}${c(58, -113, 5, '#7dd3ff')}${c(76, -113, 5, '#7dd3ff')}${r(56, -88, 24, 88, '#d9deea')}${r(70, -88, 10, 88, '#b9c0d1')}</g>`,
  ];
  const station = (i, [x, y]) => `<g class="station" data-i="${i}" transform="translate(${x} ${y}) scale(${S})">
    ${r(-104, -214, 14, 262, SHADE)}${r(104, -214, 14, 262, SHADE)}${r(-104, -214, 8, 262, BLUE)}${r(104, -214, 8, 262, BLUE)}
    ${r(-120, -238, 254, 46, BLUE, 4)}${r(-120, -200, 254, 8, SHADE)}
    <text x="-104" y="-207" font-size="27" font-weight="800" fill="#fff">${stations[i].name}</text>
    ${c(110, -217, 13, INK)}<circle class="lamp" cx="110" cy="-217" r="9"/>
    ${people[i]}${mess[i]}${tools[i]}</g>`;

  const scenery = () => {
    let o = '';
    // racks on the back wall
    const racks = segs.length > 1 ? segs.map(g => [g.y, 150]) : [[306, 236]];
    for (const [y, h] of racks) for (let x = -30, n = 0; x < W; x += 74, n++) {
      o += r(x, y - h, 6, h, WALL);
      for (let k = 1; k < h / 70; k++) {
        o += r(x, y - k * 70, 74, 6, WALL);
        const w = 22 + (n * 13 + k * 7) % 26, t = 20 + (n * 5 + k * 11) % 24;
        if ((n + k) % 4) o += r(x + 16, y - k * 70 - t, w, t, WALL);
      }
    }
    return o;
  };
  const belts = () => segs.map((g, i) => {
    const cut = 24, x1 = Math.min(g.a, g.b) + (g.dir < 0 && i < segs.length - 1 ? cut : i ? -26 : 0), x2 = Math.max(g.a, g.b) - (g.dir > 0 && i < segs.length - 1 ? cut : i ? -26 : 0);
    let o = r(x1, g.y, x2 - x1, 26, INK, 13) + r(x1 + 8, g.y, x2 - x1 - 16, 5, '#4a4740', 2);
    for (let x = x1 + 13; x < x2 - 6; x += 30) o += c(x, g.y + 14, 6, '#8b867a');
    if (segs.length === 1) for (let x = 30; x < W; x += 150) o = r(x, g.y + 20, 12, 46, INK) + o;
    return o;
  }).join('');
  const boxArt = b => {
    const { w, h } = b, x = -w / 2;
    return `${r(x, -h, w, h, CARD)}${r(x + w - 11, -h, 11, h, CSH)}
      <g class="open">${p(`M${x} ${-h}l-9-11h${w / 2 - 2}l9 11Z`, CARD)}${p(`M${-x} ${-h}l9-11h${-(w / 2 - 2)}l-9 11Z`, CSH)}</g>
      <g class="tape">${r(-5, -h, 10, 15, PAPER)}${r(x, -h, w, 3, PAPER)}</g>
      <g class="label">${r(x + 6, -h / 2 - 2, 17, 13, '#fff')}${r(x + 9, -h / 2 + 1, 11, 3, b.hue)}${r(x + 9, -h / 2 + 6, 7, 2, INK)}</g>
      <g class="ok">${c(w / 2 - 14, -h / 2 + 4, 8, '#0b8a4a')}${l(`M${w / 2 - 18} ${-h / 2 + 4}l3 3l5-6`, '#fff', 2.5)}</g>`;
  };

  const build = () => {
    layout();
    svg.innerHTML = `<g>${scenery()}</g><g>${stops.map((s, i) => station(i, at(s))).join('')}</g><g>${belts()}</g><g id="boxes"></g>`;
    nodes = new Map();
    for (const g of svg.querySelectorAll('.station')) g.addEventListener('click', () => { if (+g.dataset.i === fixed) fix(); });
    seed = 7; boxes = []; wait = 0;
    const real = fixed;
    for (let i = 0; i < 45 * 30; i++) step(1 / 30);
    fixed = real;
    paint(); state();
  };

  // ---- simulation
  const step = dt => {
    wait -= dt;
    const tail = boxes[boxes.length - 1];
    if (wait <= 0 && (!tail || tail.s >= GAP)) {
      boxes.push({ s: 0, n: 0, t: 0, w: 46 + rnd() * 14, h: 34 + rnd() * 16, hue: [BLUE, VEST, '#0b8a4a'][rnd() * 3 | 0] });
      wait = ARRIVE;
    }
    boxes.forEach((b, i) => {
      let to = b.s + SPEED * dt;
      if (i) to = Math.min(to, boxes[i - 1].s - GAP);
      b.busy = false;
      if (b.n < 3 && to >= stops[b.n]) {
        to = stops[b.n]; b.t += dt; b.busy = true;
        if (b.t >= time(b.n)) { b.n++; b.t = 0; }
      }
      b.s = Math.max(b.s, to);
    });
    while (boxes.length && boxes[0].s >= len) { const b = boxes.shift(); nodes.get(b)?.remove(); nodes.delete(b); }
  };
  const paint = () => {
    const home = $('boxes'), busy = [false, false, false];
    for (const b of boxes) {
      let g = nodes.get(b);
      if (!g) { g = document.createElementNS('http://www.w3.org/2000/svg', 'g'); g.innerHTML = boxArt(b); home.append(g); nodes.set(b, g); }
      const [x, y] = at(b.s), k = S < 1 ? .86 : 1;
      g.setAttribute('transform', `translate(${x.toFixed(1)} ${y.toFixed(1)}) scale(${k})`);
      g.setAttribute('class', 'box n' + b.n);
      if (b.busy) busy[b.n] = true;
    }
    svg.querySelectorAll('.station').forEach((g, i) => g.classList.toggle('busy', busy[i]));
  };
  const state = () => {
    svg.querySelectorAll('.station').forEach((g, i) => { g.classList.toggle('fixed', i < fixed); g.classList.toggle('jam', i === fixed); });
    $('rate').textContent = rate();
    $('story').textContent = fixed ? stations[fixed - 1].after : stations[0].before;
    $('fix').textContent = fixed < 3 ? 'Fix ' + stations[fixed].name : 'Jam it again';
  };
  const fix = () => {
    fixed = fixed < 3 ? fixed + 1 : 0;
    if (still) build(); else state();
  };
  $('fix').addEventListener('click', fix);
  $('pause').hidden = still;
  $('pause').addEventListener('click', () => { paused = !paused; $('pause').textContent = paused ? 'Play' : 'Pause'; svg.classList.toggle('paused', paused); run(); });

  const tick = now => {
    if (paused || !seen || still) { flying = false; return; }
    const dt = Math.min(.05, (now - last) / 1000); last = now;
    step(dt); paint();
    requestAnimationFrame(tick);
  };
  const run = () => { if (!flying && !paused && seen && !still) { flying = true; last = performance.now(); requestAnimationFrame(tick); } };
  const view = new IntersectionObserver(e => { seen = e[e.length - 1].isIntersecting; run(); });
  view.observe(svg);
  let was = 0;
  const sized = new ResizeObserver(() => { if (svg.clientWidth !== was) { was = svg.clientWidth; build(); } });
  sized.observe(svg);
}
