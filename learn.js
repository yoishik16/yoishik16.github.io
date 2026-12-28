// Runs in a worker. A small neural network learns a picture: given a position (x, y),
// it outputs how far that point is from the edge of a letter (negative is inside).
// Written out by hand, with no machine learning library: forward pass, backward pass and Adam.
const F = 64, H = 56;                    // wave features (x2, sine and cosine), neurons per layer
const IN = F * 2, BATCH = 224;
let seed = 11;
const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
const gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-9)) * Math.cos(6.2832 * rnd());
const act = x => x > 3 ? 1 : x < -3 ? -1 : x * (27 + x * x) / (27 + 9 * x * x);   // fast tanh

let W, w, h, target, feat, step, m, v, g, P, timer = 0, until = 0;
const budget = 30;                       // milliseconds of learning between pictures
// All weights live in one array: layer 1, layer 2, output.
const o1 = 0, b1 = IN * H, o2 = b1 + H, b2 = o2 + H * H, o3 = b2 + H, b3 = o3 + H, N = b3 + 1;

const fresh = () => {
  W = new Float32Array(N); m = new Float32Array(N); v = new Float32Array(N); g = new Float32Array(N); step = 0;
  for (let i = 0; i < b1; i++) W[i] = gauss() * 1.1 / Math.sqrt(F);
  for (let i = o2; i < b2; i++) W[i] = gauss() / Math.sqrt(H);
  for (let i = o3; i < b3; i++) W[i] = gauss() * 1.6 / Math.sqrt(H);
};
const setup = d => {
  ({ w, h, target } = d);
  // The waves are fixed random directions; only the weights after them are learned.
  seed = 11;                             // same waves every time, so old weights still mean something
  const fx = [], fy = [];
  for (let k = 0; k < F; k++) { const s = k < F / 2 ? d.freq * .45 : d.freq; fx.push(gauss() * s); fy.push(gauss() * s); }
  feat = new Float32Array(w * h * IN);
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++) for (let k = 0; k < F; k++) {
    const a = 6.2832 * (fx[k] * (x - w / 2) + fy[k] * (y - h / 2)) / d.unit;
    feat[i++] = Math.sin(a); feat[i++] = Math.cos(a);
  }
  P = new Float32Array(w * h);
};
const h1 = new Float32Array(H), h2 = new Float32Array(H), d1 = new Float32Array(H), d2 = new Float32Array(H);
// Dot product, unrolled because this is where all the time goes.
const dot = (a, i, b, j, n) => {
  let s0 = 0, s1 = 0, s2 = 0, s3 = 0;
  for (const e = i + n; i < e; i += 4, j += 4) { s0 += a[i] * b[j]; s1 += a[i + 1] * b[j + 1]; s2 += a[i + 2] * b[j + 2]; s3 += a[i + 3] * b[j + 3]; }
  return s0 + s1 + s2 + s3;
};
const forward = p => {
  for (let j = 0, i = o1; j < H; j++, i += IN) h1[j] = act(W[b1 + j] + dot(W, i, feat, p, IN));
  for (let j = 0, i = o2; j < H; j++, i += H) h2[j] = act(W[b2 + j] + dot(W, i, h1, 0, H));
  return W[b3] + dot(W, o3, h2, 0, H);
};
const train = () => {
  g.fill(0);
  for (let n = 0; n < BATCH; n++) {
    const p = Math.random() * w * h | 0, t = target[p], y = forward(p * IN);
    const e = (y - t) * (t < .25 && t > -.6 ? 2.2 : .5) / BATCH;                  // care most near the edges
    g[b3] += e;
    for (let j = 0; j < H; j++) { g[o3 + j] += e * h2[j]; d2[j] = e * W[o3 + j] * (1 - h2[j] * h2[j]); }
    d1.fill(0);
    for (let j = 0, i = o2; j < H; j++) { const d = d2[j]; g[b2 + j] += d; for (let k = 0; k < H; k++, i++) { g[i] += d * h1[k]; d1[k] += d * W[i]; } }
    for (let j = 0, i = o1; j < H; j++) { const d = d1[j] * (1 - h1[j] * h1[j]); g[b1 + j] += d; for (let k = 0, q = p * IN; k < IN; k++) g[i++] += d * feat[q++]; }
  }
  step++;
  const lr = .012 / (1 + step / 500), c1 = 1 - .9 ** step, c2 = 1 - .99 ** step;
  for (let i = 0; i < N; i++) {
    m[i] += .1 * (g[i] - m[i]); v[i] += .01 * (g[i] * g[i] - v[i]);
    W[i] -= lr * (m[i] / c1) / (Math.sqrt(v[i] / c2) + 1e-8);
  }
};
const look = () => {
  let hit = 0, ink = 0;
  for (let p = 0; p < P.length; p++) { P[p] = forward(p * IN); const a = P[p] < 0, b = target[p] < 0; if (a && b) hit++; if (a || b) ink++; }
  postMessage({ field: P.slice(), w, h, step, score: ink ? hit / ink : 0, size: N });
  return ink ? hit / ink : 0;
};
const loop = () => {
  const t = performance.now();
  do train(); while (step > 6 && performance.now() - t < budget);
  const s = look();
  if (s < .965 && performance.now() < until) timer = setTimeout(loop, 0); else { until = 0; postMessage({ done: true }); }
};
const go = wait => { clearTimeout(timer); timer = setTimeout(loop, wait || 0); };
onmessage = ({ data: d }) => {
  if (d.pause) return clearTimeout(timer);
  if (d.play) return until && go();
  until = performance.now() + 45000;
  if (d.draw) {                                                                   // the visitor drew here: change the lesson, not the network
    const [cx, cy, r] = d.draw;
    for (let y = 0, p = 0; y < h; y++) for (let x = 0; x < w; x++, p++) {
      const q = (Math.hypot(x - cx, y - cy) - r) / d.scale;
      target[p] = Math.min(target[p], q < 0 ? q : Math.log1p(q));
    }
    return go();
  }
  if (d.target) setup(d);
  if (!W || d.forget) fresh(); else { m.fill(0); v.fill(0); step = 0; }            // otherwise keep what it knows and learn the new word from there
  look();
  go(d.wait);
};
