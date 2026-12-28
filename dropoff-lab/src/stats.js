// The statistics behind the A/B test page. Checked against SciPy and statsmodels in test/reference.json.

const lgamma = x => {
  const g = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5];
  let y = x, s = 1.000000000190015;
  const t = x + 5.5;
  for (const c of g) s += c / ++y;
  return (x + 0.5) * Math.log(t) - t + Math.log(2.5066282746310005 * s / x);
};

// Chance of a value above x: regularized upper incomplete gamma.
const gammaQ = (a, x) => {
  if (x <= 0) return 1;
  const lead = Math.exp(-x + a * Math.log(x) - lgamma(a));
  if (x < a + 1) {
    let term = 1 / a, sum = term;
    for (let n = 1; n < 1000; n++) { term *= x / (a + n); sum += term; if (term < sum * 1e-16) break; }
    return 1 - sum * lead;
  }
  let b = x + 1 - a, c = 1e300, d = 1 / b, h = d;
  for (let i = 1; i < 1000; i++) {
    const an = -i * (i - a);
    b += 2;
    d = 1 / (an * d + b || 1e-300); c = b + an / c || 1e-300;
    const m = d * c; h *= m;
    if (Math.abs(m - 1) < 1e-15) break;
  }
  return lead * h;
};
export const chi2Sf = (x, df) => gammaQ(df / 2, x / 2);
export const normSf = z => (z >= 0 ? gammaQ(0.5, z * z / 2) / 2 : 1 - gammaQ(0.5, z * z / 2) / 2);

const betaI = (a, b, x) => {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  if (x > (a + 1) / (a + b + 2)) return 1 - betaI(b, a, 1 - x);
  const lead = Math.exp(lgamma(a + b) - lgamma(a) - lgamma(b) + a * Math.log(x) + b * Math.log(1 - x)) / a;
  let c = 1, d = 1 / (1 - (a + b) * x / (a + 1) || 1e-300), h = d;
  for (let m = 1; m < 5000; m++) {
    let n = m * (b - m) * x / ((a + 2 * m - 1) * (a + 2 * m));
    d = 1 / (1 + n * d || 1e-300); c = 1 + n / c || 1e-300; h *= d * c;
    n = -(a + m) * (a + b + m) * x / ((a + 2 * m) * (a + 2 * m + 1));
    d = 1 / (1 + n * d || 1e-300); c = 1 + n / c || 1e-300;
    const s = d * c; h *= s;
    if (Math.abs(s - 1) < 1e-15) break;
  }
  return lead * h;
};
export const tP = (t, df) => betaI(df / 2, 0.5, df / (df + t * t)); // two-sided

// Finds x where a falling function crosses `target`.
const solve = (f, target, lo = 0, hi = 1) => {
  while (f(hi) > target && hi < 1e6) hi *= 2;
  for (let i = 0; i < 100; i++) { const m = (lo + hi) / 2; if (f(m) > target) lo = m; else hi = m; }
  return (lo + hi) / 2;
};
export const zCrit = alpha => solve(z => 2 * normSf(z), alpha);
export const tCrit = (alpha, df) => solve(t => tP(t, df), alpha);

// A cell is { n, sum, ss }: people, total, and total of squares. A yes/no metric has sum === ss.
export const mean = c => c.sum / c.n;
const variance = c => Math.max(0, (c.ss - c.sum * c.sum / c.n) / (c.n - 1));

export const compare = (a, b, kind, alpha = 0.05, tests = 1) => {
  const diff = mean(b) - mean(a), al = alpha / tests;
  let se, p, crit;
  if (kind === 'rate') {
    const v = c => mean(c) * (1 - mean(c)) / c.n;
    se = Math.sqrt(v(a) + v(b));
    p = se ? 2 * normSf(Math.abs(diff / se)) : diff ? 0 : 1;
    crit = zCrit(al);
  } else {
    const va = variance(a) / a.n, vb = variance(b) / b.n;
    se = Math.sqrt(va + vb);
    const df = se ? (va + vb) ** 2 / (va * va / (a.n - 1) + vb * vb / (b.n - 1)) : 1;
    p = se ? tP(diff / se, df) : diff ? 0 : 1;
    crit = tCrit(al, df);
  }
  return { a: mean(a), b: mean(b), diff, lift: mean(a) ? diff / mean(a) : null, lo: diff - crit * se, hi: diff + crit * se, p: Math.min(1, p * tests), se };
};

// Did each group get its planned share of people? A tiny p means the split itself is broken.
export const splitCheck = (counts, shares = counts.map(() => 1 / counts.length)) => {
  const n = counts.reduce((a, b) => a + b, 0);
  const x = counts.reduce((s, c, i) => s + (c - n * shares[i]) ** 2 / (n * shares[i]), 0);
  return { p: chi2Sf(x, counts.length - 1), ok: chi2Sf(x, counts.length - 1) >= 0.001 };
};

// People needed in each group to see a relative change of `lift` on a yes/no metric.
export const sampleSize = (rate, lift, alpha = 0.05, power = 0.8) => {
  const to = Math.min(1, rate * (1 + lift)), z = zCrit(alpha) + zCrit(2 * (1 - power));
  return Math.ceil(z * z * (rate * (1 - rate) + to * (1 - to)) / (to - rate) ** 2);
};

export const sampleSizeMean = (cell, lift, alpha = 0.05, power = 0.8) => {
  const z = zCrit(alpha) + zCrit(2 * (1 - power));
  return Math.ceil(2 * z * z * variance(cell) / (mean(cell) * lift) ** 2);
};

// The ship rule. The bar is the smallest relative lift worth shipping.
export const decide = ({ split, main, guards = [], bar }) => {
  if (!split.ok) return { call: 'fix', title: 'Fix the split first' };
  const harmed = guards.filter(g => g.hi < 0);
  const need = Math.abs(main.a) * bar;
  if (main.hi < 0) return { call: 'no', title: 'Don’t ship', why: 'worse' };
  if (main.lo > 0) {
    if (harmed.length) return { call: 'no', title: 'Don’t ship', why: 'guard', harmed };
    if (main.hi < need) return { call: 'no', title: 'Don’t ship', why: 'small' };
    return { call: 'ship', title: 'Ship it', why: main.lo >= need ? 'clear' : 'maybe-small' };
  }
  return main.hi < need ? { call: 'no', title: 'Don’t ship', why: 'flat' } : { call: 'wait', title: 'Keep testing' };
};
