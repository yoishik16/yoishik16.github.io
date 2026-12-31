// The two checks. `gaps` asks whether a gap in approvals is explained by the files.
// `pairs` finds the files a person should pull and read.
import { logit, wilson, zCrit, pTwoSided } from './stats.js';

export const FEWEST = 30; // files a group needs, with at least 5 approvals and 5 denials

const countGroups = files => {
  const m = new Map();
  for (const f of files) { const g = m.get(f.group) || { n: 0, ok: 0 }; g.n++; g.ok += f.ok; m.set(f.group, g); }
  return m;
};
const enough = g => g.n >= FEWEST && g.ok >= 5 && g.n - g.ok >= 5;

// Numbers become ten equal-sized bands, so a factor doesn't need to act in a straight line.
export const bands = (v, k = 10) => {
  const s = Float64Array.from(v).sort(), cuts = [];
  for (let i = 1; i < k; i++) { const c = s[Math.floor(i * s.length / k)]; if (c > s[0] && c !== cuts.at(-1)) cuts.push(c); }
  return v.map(x => { let b = 0; while (b < cuts.length && x >= cuts[b]) b++; return b; });
};

// One yes/no column per level, leaving out the most common level.
const levels = v => {
  const n = new Map();
  for (const x of v) n.set(x, (n.get(x) || 0) + 1);
  const order = [...n].sort((a, b) => b[1] - a[1]).map(e => e[0]);
  return v.map(x => order.indexOf(x) - 1);
};

export const gaps = (files, factors, reference) => {
  const all = countGroups(files), base = all.get(reference);
  if (!base || !enough(base)) throw new Error('The comparison group needs at least 30 decided files, with 5 or more approved and 5 or more denied.');
  const names = [...all.keys()].filter(g => g !== reference).sort((a, b) => all.get(b).n - all.get(a).n);
  const tested = names.filter(g => enough(all.get(g)));
  const use = files.filter(f => f.group === reference || tested.includes(f.group));
  let k = 1 + tested.length;
  const cols = factors.map((f, j) => {
    const v = use.map(r => r.x[j]), l = levels(f.rule === 'same' ? v : bands(v)), start = k;
    k += Math.max(-1, l.reduce((a, b) => Math.max(a, b), -1)) + 1;
    return l.map(i => i < 0 ? -1 : start + i);
  });
  const rows = use.map((f, i) => {
    const on = [0];
    if (f.group !== reference) on.push(1 + tested.indexOf(f.group));
    for (const c of cols) if (c[i] >= 0) on.push(c[i]);
    return on;
  });
  const { b, cov } = logit(rows, use.map(f => f.ok), k);
  const z = zCrit(0.05 / Math.max(1, tested.length)); // several groups, so each has to clear a stricter bar
  const refRate = base.ok / base.n;
  const row = name => {
    const g = all.get(name), rate = g.ok / g.n, out = { name, n: g.n, ok: g.ok, rate, range: wilson(g.ok, g.n), ratio: rate / refRate, raw: refRate - rate };
    const t = tested.indexOf(name);
    if (t < 0) return { ...out, call: 'few' };
    // What this group's approval rate would be if the same files were treated like the comparison group's.
    const c = 1 + t, grad = new Float64Array(k);
    let treated = 0;
    rows.forEach((on, i) => {
      if (use[i].group !== name) return;
      let eta = 0;
      for (const j of on) if (j !== c) eta += b[j];
      const p0 = 1 / (1 + Math.exp(-eta)), p1 = 1 / (1 + Math.exp(-eta - b[c]));
      treated += p0;
      for (const j of on) grad[j] += (j === c ? 0 : p0 * (1 - p0)) - p1 * (1 - p1);
    });
    treated /= g.n;
    let v = 0;
    for (let i = 0; i < k; i++) if (grad[i]) for (let j = 0; j < k; j++) v += grad[i] * grad[j] * cov[i][j];
    const se = Math.sqrt(v) / g.n, left = treated - rate;
    const rawSe = Math.sqrt(rate * (1 - rate) / g.n + refRate * (1 - refRate) / base.n);
    const lo = left - z * se, hi = left + z * se, rawLo = out.raw - z * rawSe, rawHi = out.raw + z * rawSe;
    return { ...out, expected: treated, left, lo, hi, p: pTwoSided(left / se), odds: Math.exp(-b[c]), rawLo, rawHi,
      call: lo > 0 ? 'review' : hi < 0 ? 'ahead' : rawLo > 0 ? 'explained' : 'clear' };
  };
  return { reference: { name: reference, n: base.n, ok: base.ok, rate: refRate, range: wilson(base.ok, base.n) }, groups: names.map(row), used: use.length, tested: tested.length };
};

const spread = v => { const s = Float64Array.from(v).sort(), q = p => s[Math.floor(p * (s.length - 1))]; return (q(0.75) - q(0.25)) || (s.at(-1) - s[0]) || 1; };

// For each denied file, looks for approved files in the comparison group that were no stronger on any factor.
// 'same' factors must match, 'similar' ones must be within 10%, and nothing may be further away than half the typical spread.
export const pairs = (files, factors, reference, group) => {
  const scale = factors.map((f, j) => f.rule === 'same' ? 1 : spread(files.map(r => r.x[j])));
  const key = r => JSON.stringify(factors.map((f, j) => f.rule === 'same' ? r.x[j] : 0));
  const pool = new Map();
  for (const r of files) if (r.ok && r.group === reference) { const k = key(r); if (!pool.has(k)) pool.set(k, []); pool.get(k).push(r); }
  const search = d => {
    let best = null, near = Infinity, count = 0;
    for (const a of pool.get(key(d)) || []) {
      let dist = 0, fits = true;
      for (let j = 0; j < factors.length && fits; j++) {
        const rule = factors[j].rule;
        if (rule === 'same') continue;
        const diff = a.x[j] - d.x[j], far = Math.abs(diff) / scale[j];
        if (rule === 'similar') fits = Math.abs(diff) <= 0.1 * Math.abs(d.x[j]);
        else fits = far <= 0.5 && (rule === 'higher' ? diff <= 0 : diff >= 0);
        dist += far;
      }
      if (!fits) continue;
      count++;
      if (dist < near) { near = dist; best = a; }
    }
    return best && { denied: d, approved: best, count, near };
  };
  const look = g => {
    const denied = files.filter(r => !r.ok && r.group === g), found = denied.map(search).filter(Boolean);
    return { denied: denied.length, found };
  };
  const mine = look(group), theirs = look(reference);
  mine.found.sort((a, b) => b.count - a.count || a.near - b.near);
  const share = s => s.denied ? s.found.length / s.denied : 0;
  return { list: mine.found, denied: mine.denied, share: share(mine), refDenied: theirs.denied, refFound: theirs.found.length, refShare: share(theirs) };
};
