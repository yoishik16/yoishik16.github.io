// The statistics. Checked against statsmodels and SciPy in test/reference.json.

const erfcx = x => { // e^(x²)·erfc(x) for x ≥ 0, by continued fraction or series
  if (x > 2.5) { let f = 0; for (let k = 60; k > 0; k--) f = k / 2 / (x + f); return 1 / (x + f) / Math.sqrt(Math.PI); }
  let term = x, sum = x;
  for (let n = 1; n < 200; n++) { term *= -x * x / n; sum += term / (2 * n + 1); }
  return Math.exp(x * x) * (1 - 2 / Math.sqrt(Math.PI) * sum);
};
export const pTwoSided = z => { const x = Math.abs(z) / Math.SQRT2; return Math.exp(-x * x) * erfcx(x); };
export const zCrit = alpha => {
  let lo = 0, hi = 10;
  for (let i = 0; i < 80; i++) { const m = (lo + hi) / 2; if (pTwoSided(m) > alpha) lo = m; else hi = m; }
  return (lo + hi) / 2;
};

// Wilson range for a rate.
export const wilson = (k, n, z = 1.959963984540054) => {
  const p = k / n, d = 1 + z * z / n, c = (p + z * z / 2 / n) / d, h = z / d * Math.sqrt(p * (1 - p) / n + z * z / 4 / n / n);
  return [Math.max(0, c - h), Math.min(1, c + h)];
};

// Inverse of a symmetric positive definite matrix.
export const invert = A => {
  const n = A.length, M = A.map((r, i) => [...r, ...r.map((_, j) => +(i === j))]);
  for (let i = 0; i < n; i++) {
    let best = i;
    for (let r = i + 1; r < n; r++) if (Math.abs(M[r][i]) > Math.abs(M[best][i])) best = r;
    [M[i], M[best]] = [M[best], M[i]];
    const d = M[i][i];
    if (Math.abs(d) < 1e-12) throw new Error('Two of the chosen factors carry the same information. Remove one and try again.');
    for (let c = i; c < 2 * n; c++) M[i][c] /= d;
    for (let r = 0; r < n; r++) if (r !== i && M[r][i]) { const f = M[r][i]; for (let c = i; c < 2 * n; c++) M[r][c] -= f * M[i][c]; }
  }
  return M.map(r => r.slice(n));
};

// Logistic regression where every predictor is a yes/no column. rows[i] lists the columns that are on.
// `ridge` is a tiny pull towards zero that keeps a level with only one outcome from running off to infinity.
export const logit = (rows, y, k, ridge = 1e-6) => {
  let b = new Float64Array(k), cov;
  for (let it = 0; it < 60; it++) {
    const g = new Float64Array(k), H = Array.from({ length: k }, () => new Array(k).fill(0));
    for (let i = 0; i < rows.length; i++) {
      const on = rows[i];
      let eta = 0;
      for (const c of on) eta += b[c];
      const p = 1 / (1 + Math.exp(-eta)), w = p * (1 - p), e = y[i] - p;
      for (const c of on) { g[c] += e; const h = H[c]; for (const d of on) h[d] += w; }
    }
    for (let c = 1; c < k; c++) { g[c] -= ridge * b[c]; H[c][c] += ridge; }
    cov = invert(H);
    let biggest = 0;
    const next = b.slice();
    for (let c = 0; c < k; c++) {
      let s = 0;
      for (let d = 0; d < k; d++) s += cov[c][d] * g[d];
      s = Math.max(-4, Math.min(4, s));
      next[c] += s; biggest = Math.max(biggest, Math.abs(s));
    }
    b = next;
    if (biggest < 1e-9) break;
  }
  return { b, cov };
};
