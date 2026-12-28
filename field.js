{
  // Draws what the network in learn.js currently believes. Each colour band is a
  // distance from the nearest letter edge, as the network sees it.
  const $ = id => document.getElementById(id);
  const PALETTE = ['#ff4f2e', '#ffb4c8', '#ffd9b8', '#e0245e'], INK = '#141016', BANDS = 4.2;
  const rgb = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16) / 255);
  const still = matchMedia('(prefers-reduced-motion:reduce)').matches;

  // ---- project tiles: the raw output of a small network before any training
  const pattern = (cv, name) => {
    let s = 7; for (const ch of name) s = (s * 31 + ch.charCodeAt(0)) % 2147483647;
    const r = () => (s = s * 16807 % 2147483647) / 2147483647 * 2 - 1;
    for (let i = 0; i < 5; i++) r();
    const n = 12, A = Array.from({ length: n }, () => [r() * 3.4, r() * 3.4, r() * 3]), B = Array.from({ length: n }, () => Array.from({ length: n }, () => r() * 1.3)), C = A.map(() => r() * 1.5);
    const w = cv.width = 300, h = cv.height = 180, cx = cv.getContext('2d'), im = cx.createImageData(w, h);
    const cols = [...PALETTE, INK].map(c => rgb(c).map(v => v * 255)), a = new Float64Array(n);
    let last = 0;
    for (let y = 0, p = 0; y < h; y++) for (let x = 0; x < w; x++, p += 4) {
      const u = (x - w / 2) / h * 2, v = (y - h / 2) / h * 2;
      for (let i = 0; i < n; i++) a[i] = Math.sin(A[i][0] * u + A[i][1] * v + A[i][2]);
      let o = 0; for (let i = 0; i < n; i++) { let t = 0; const b = B[i]; for (let k = 0; k < n; k++) t += b[k] * a[k]; o += C[i] * Math.tanh(t); }
      o *= 1.9;                                                      // blend across the line where two bands meet
      const n0 = Math.round(o), e = Math.min(.5, Math.max(.03, Math.abs(o - last) * 1.6)), q = Math.min(1, Math.max(0, (o - n0) / e / 2 + .5)); last = o;
      const c0 = cols[(((n0 - 1) % 5) + 5) % 5], c1 = cols[((n0 % 5) + 5) % 5];
      for (let i = 0; i < 3; i++) im.data[p + i] = c0[i] + (c1[i] - c0[i]) * q;
      im.data[p + 3] = 255;
    }
    cx.putImageData(im, 0, 0);
  };
  const tiles = [...document.querySelectorAll('.dock a')];
  const nextTile = () => { const a = tiles.shift(); if (!a) return; pattern(a.querySelector('canvas'), a.hash); setTimeout(nextTile, 0); };

  // ---- the lesson: turn a word into distances from its edges
  const cv = $('field');
  let grid = null, words = ['Yoishik', 'Rakshit'];
  const measure = () => {
    const W = cv.clientWidth, H = cv.clientHeight, cell = Math.sqrt(W * H / 12000);
    return { w: Math.round(W / cell), h: Math.round(H / cell) };
  };
  const lesson = () => {
    const { w, h } = grid, Q = 4, W = w * Q, H = h * Q, c = document.createElement('canvas'); c.width = W; c.height = H;
    const x = c.getContext('2d', { willReadFrequently: true });
    const font = px => { x.font = `${px}px "Alfa Slab One", Rockwell, Georgia, serif`; };
    font(100);
    const widest = Math.max(...words.map(t => x.measureText(t).width)) / 100;
    const size = Math.min(W * .88 / widest, H * (words.length > 1 ? .44 : .62));
    font(size); x.textAlign = 'center';
    words.forEach((t, i) => x.fillText(t, W / 2, H / 2 + size * (.36 + (i - (words.length - 1) / 2) * .95)));
    const a = x.getImageData(0, 0, W, H).data, BIG = 1e9;
    const spread = inside => {                                      // exact distance to the nearest matching pixel
      const g = new Float64Array(W * H);
      for (let i = 0; i < g.length; i++) g[i] = (a[i * 4 + 3] > 127) === inside ? 0 : BIG;
      const pass = (n, at, step) => {
        const f = new Float64Array(n), v = new Int32Array(n), z = new Float64Array(n + 1);
        for (let i = 0; i < n; i++) f[i] = g[at + i * step];
        let k = 0; z[0] = -BIG * 4; z[1] = BIG * 4;
        for (let q = 1; q < n; q++) {
          let s; do { const r = v[k]; s = (f[q] + q * q - f[r] - r * r) / (2 * q - 2 * r); } while (s <= z[k] && --k >= 0);
          v[++k] = q; z[k] = s; z[k + 1] = BIG * 4;
        }
        k = 0; for (let q = 0; q < n; q++) { while (z[k + 1] < q) k++; g[at + q * step] = (q - v[k]) ** 2 + f[v[k]]; }
      };
      for (let i = 0; i < W; i++) pass(H, i, W);
      for (let j = 0; j < H; j++) pass(W, j * W, 1);
      return g;
    };
    const out = spread(true), inn = spread(false), t = new Float32Array(w * h);
    for (let y = 0; y < h; y++) for (let X = 0; X < w; X++) {
      const i = (y * Q + 2) * W + X * Q + 2, d = (Math.sqrt(out[i]) - Math.sqrt(inn[i])) / Q / grid.scale;
      t[y * w + X] = d < 0 ? d : Math.log1p(d);
    }
    return t;
  };

  // ---- the picture: blend from the last belief to the newest one, on the graphics card
  const gl = cv.getContext('webgl2', { antialias: false });
  let from, to, shown, mix = 1, gap = 200, lastAt = 0, clock = 0, prev = 0, frame = 0, seen = true, paused = false, draw;
  if (gl) {
    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
    const pr = gl.createProgram();
    gl.attachShader(pr, sh(gl.VERTEX_SHADER, `#version 300 es
      void main(){vec2 p=vec2(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.);gl_Position=vec4(p,0,1);}`));
    gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, `#version 300 es
      precision highp float;uniform sampler2D f;uniform vec2 size,grid;uniform float t;uniform vec3 pal[4],ink;out vec4 o;
      float px(ivec2 p){return texelFetch(f,clamp(p,ivec2(0),ivec2(grid)-1),0).r;}
      vec4 w(float x){return vec4((1.-x)*(1.-x)*(1.-x),3.*x*x*x-6.*x*x+4.,-3.*x*x*x+3.*x*x+3.*x+1.,x*x*x)/6.;}
      float at(vec2 u){vec2 g=u*grid-.5;ivec2 i=ivec2(floor(g));vec2 r=g-floor(g);vec4 a=w(r.x),b=w(r.y);float s=0.;
        for(int y=0;y<4;y++)for(int x=0;x<4;x++)s+=a[x]*b[y]*px(i+ivec2(x-1,y-1));return s;}
      vec3 band(float k){int i=int(mod(floor(k),4.));return pal[i];}
      void main(){vec2 u=gl_FragCoord.xy/size;u.y=1.-u.y;float d=at(u),e=max(fwidth(d),1e-5);
        float k=d*${BANDS.toFixed(1)}-t,q=max(fwidth(k),1e-5),n=floor(k+.5);
        vec3 c=mix(band(n-.5),band(n+.5),clamp((k-n)/q+.5,0.,1.));
        o=vec4(mix(ink,c,clamp(d/e+.5,0.,1.)),1);}`));
    gl.linkProgram(pr); gl.useProgram(pr);
    const u = n => gl.getUniformLocation(pr, n);
    gl.uniform3fv(u('pal'), PALETTE.flatMap(rgb)); gl.uniform3fv(u('ink'), rgb(INK));
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST);
    draw = () => {
      const d = Math.min(devicePixelRatio || 1, 2), w = Math.round(cv.clientWidth * d), h = Math.round(cv.clientHeight * d);
      if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
      gl.viewport(0, 0, w, h);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, grid.w, grid.h, 0, gl.RED, gl.FLOAT, shown);
      gl.uniform2f(u('size'), w, h); gl.uniform2f(u('grid'), grid.w, grid.h); gl.uniform1f(u('t'), clock);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
  } else {
    const cx = cv.getContext('2d'), cols = PALETTE.map(c => rgb(c).map(v => v * 255)), ink = rgb(INK).map(v => v * 255);
    draw = () => {                                                  // no WebGL: the same picture, softer edges
      cv.width = grid.w; cv.height = grid.h;
      const im = cx.createImageData(grid.w, grid.h);
      shown.forEach((d, i) => { const c = d < 0 ? ink : cols[((Math.floor(d * BANDS - clock) % 4) + 4) % 4]; im.data.set([...c, 255], i * 4); });
      cx.putImageData(im, 0, 0);
    };
  }
  const tick = now => {
    frame = 0;
    if (!shown || !seen || paused) return;
    const dt = Math.min(.05, (now - prev) / 1000); prev = now;
    if (!still) clock += dt * .22;
    if (mix < 1) { mix = Math.min(1, mix + dt * 1000 / gap); for (let i = 0; i < shown.length; i++) shown[i] = from[i] + (to[i] - from[i]) * mix; }
    draw();
    if (!still) frame = requestAnimationFrame(tick);
  };
  const run = () => { if (!frame && !paused && seen) { prev = performance.now(); frame = requestAnimationFrame(tick); } };
  const believe = f => {
    if (!shown || shown.length !== f.length || still) { shown = f.slice(); from = f; to = f; mix = 1; }
    else { from = shown.slice(); to = f; mix = 0; const now = performance.now(); gap = Math.min(500, Math.max(60, now - lastAt)); lastAt = now; }
    run();
  };

  // ---- the teacher
  let worker = null, latest = null, settled = false;
  try { worker = new Worker('learn.js'); } catch { /* shown below as the finished word */ }
  const teach = opts => {
    const target = lesson();
    if (!worker) return believe(target);
    if (paused) toggle();
    settled = false;
    worker.postMessage({ target, w: grid.w, h: grid.h, unit: grid.unit, freq: 1.3, ...opts });
  };
  if (worker) worker.onmessage = ({ data: d }) => {
    if (d.done) { if (still && latest) believe(latest); return; }
    if (d.w !== grid.w || d.h !== grid.h) return;
    $('step').textContent = d.step.toLocaleString('en-CA'); $('match').textContent = Math.round(d.score * 100) + '%';
    latest = d.field;
    if (!still) believe(d.field);
    else if (d.score > .88 && !settled) { settled = true; believe(d.field); }   // reduced motion: show the result, not the learning
  };
  const toggle = () => { paused = !paused; $('pause').textContent = paused ? 'Play' : 'Pause'; worker?.postMessage(paused ? { pause: 1 } : { play: 1 }); run(); };
  $('pause').addEventListener('click', toggle);
  $('forget').addEventListener('click', () => { teach({ forget: true, wait: 700 }); $('story').textContent = 'Its weights are random numbers again. Now it has to learn the word from nothing.'; });
  $('teach').addEventListener('submit', e => {
    e.preventDefault();
    const text = $('word').value.trim().replace(/\s+/g, ' ');
    if (!text) return $('word').focus();
    const parts = text.split(' '); let cut = 1;
    for (let i = 1; i < parts.length; i++) if (Math.abs(parts.slice(0, i).join(' ').length * 2 - text.length) < Math.abs(parts.slice(0, cut).join(' ').length * 2 - text.length)) cut = i;
    words = parts.length > 1 ? [parts.slice(0, cut).join(' '), parts.slice(cut).join(' ')] : [text];
    cv.setAttribute('aria-label', `Bands of colour that gather into the words ${text} as a neural network learns to write them.`);
    $('story').textContent = 'New word, same network. It keeps what it already learned and bends that into the new letters.';
    teach({});
  });
  let pen = null;
  const mark = e => {
    if (!worker || !grid) return;
    const r = cv.getBoundingClientRect(), x = (e.clientX - r.left) / r.width * grid.w, y = (e.clientY - r.top) / r.height * grid.h;
    if (pen && Math.hypot(x - pen[0], y - pen[1]) < 1.5) return;
    if (!pen) $('story').textContent = 'You changed the lesson. Your marks are now part of the word, so it is learning those too.';
    if (paused) toggle();
    pen = [x, y];
    worker.postMessage({ draw: [x, y, grid.unit * .09], scale: grid.scale });
  };
  cv.addEventListener('pointerdown', e => { pen = null; mark(e); });
  cv.addEventListener('pointermove', e => { if (pen && e.buttons) mark(e); });
  for (const n of ['pointerup', 'pointercancel', 'pointerleave']) cv.addEventListener(n, () => { pen = null; });

  const view = new IntersectionObserver(e => { seen = e[e.length - 1].isIntersecting; if (!paused) worker?.postMessage(seen ? { play: 1 } : { pause: 1 }); run(); });
  view.observe(cv);
  const start = forget => { grid = measure(); grid.unit = Math.min(grid.w * .88 / 4.4, grid.h * .44); grid.scale = grid.unit * .16; teach({ forget, wait: forget ? 500 : 0 }); };
  let wide = 0, later = 0;
  const sized = new ResizeObserver(() => {
    if (!wide || Math.abs(cv.clientWidth - wide) < 2) return;       // phones change height while scrolling; only width matters
    wide = cv.clientWidth; clearTimeout(later); later = setTimeout(() => start(true), 250);
  });
  sized.observe(cv);
  const face = document.fonts ? Promise.race([document.fonts.load('40px "Alfa Slab One"'), new Promise(r => setTimeout(r, 2500))]) : Promise.resolve();
  face.catch(() => {}).then(() => { wide = cv.clientWidth; start(true); nextTile(); });
}
