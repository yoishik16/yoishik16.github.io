import { eachLine, splitLine } from './csv.js';
import { compare, splitCheck, decide } from './stats.js';

// Adds up one row per person into { n, sum, ss } cells, for each group and each cut.
export const tally = (text, { delim, head, group, metrics, cuts = [] }) => {
  const groups = new Map(), kinds = metrics.map(() => 'rate');
  let row = -1, unreadable = 0;
  const blank = () => metrics.map(() => ({ n: 0, sum: 0, ss: 0 }));
  const add = (cells, x) => x.forEach((v, i) => { cells[i].n++; cells[i].sum += v; cells[i].ss += v * v; });
  const by = cuts.map(i => ({ name: head[i], of: new Map() }));
  eachLine(text, line => {
    if (++row === 0) return;
    const c = splitLine(line, delim), g = (c[group] ?? '').trim();
    const x = metrics.map(i => ((c[i] ?? '').trim() === '' ? NaN : +c[i]));
    if (!g || x.some(v => !Number.isFinite(v))) { unreadable++; return; }
    x.forEach((v, i) => { if (v !== 0 && v !== 1) kinds[i] = 'mean'; });
    if (!groups.has(g)) groups.set(g, blank());
    if (groups.size > 12) throw new Error(`“${head[group]}” has more than 12 different values, so it doesn’t look like the test group column.`);
    add(groups.get(g), x);
    by.forEach((b, k) => {
      const key = (c[cuts[k]] ?? '').trim() || '(blank)';
      if (!b.of.has(key)) b.of.set(key, new Map());
      const m = b.of.get(key);
      if (!m.has(g)) m.set(g, blank());
      add(m.get(g), x);
    });
  });
  if (groups.size < 2) throw new Error('A test needs at least two groups. Check the group column.');
  const names = [...groups.keys()].sort();
  return {
    groups: names.map(name => ({ name, cells: groups.get(name) })),
    metrics: metrics.map((i, k) => ({ name: head[i], kind: kinds[k] })),
    cuts: by.filter(b => b.of.size > 1 && b.of.size <= 12).map(b => ({ name: b.name, rows: [...b.of].sort((x, y) => (x[0] > y[0] ? 1 : -1)).map(([value, m]) => ({ value, cells: names.map(g => m.get(g) ?? blank()) })) })),
    rows: row, unreadable,
  };
};

const CONTROL = /control|baseline|original|holdout|^no\b|^a$|^off$/i;
export const guessControl = names => Math.max(0, names.findIndex(n => CONTROL.test(n.trim())));

// For a metric where lower is better, turn the result around so that above zero always means better.
const flip = r => ({ ...r, a: -r.a, b: -r.b, diff: -r.diff, lo: -r.hi, hi: -r.lo });

export const read = (t, { control, main, bar = 0.05, alpha = 0.05, lower = [] }) => {
  const good = (r, k) => (lower.includes(k) ? flip(r) : r);
  const others = t.groups.map((_, i) => i).filter(i => i !== control);
  const split = splitCheck(t.groups.map(g => g.cells[main].n));
  const results = others.map(i => {
    const rows = t.metrics.map((m, k) => compare(t.groups[control].cells[k], t.groups[i].cells[k], m.kind, alpha, others.length));
    return { group: i, name: t.groups[i].name, rows, verdict: decide({ split, main: good(rows[main], main), guards: rows.map(good).filter((_, k) => k !== main), bar }) };
  });
  const ships = results.filter(r => r.verdict.call === 'ship').sort((a, b) => good(b.rows[main], main).b - good(a.rows[main], main).b);
  const duel = ships.length > 1 ? { win: ships[0], over: ships[1], row: compare(t.groups[ships[1].group].cells[main], t.groups[ships[0].group].cells[main], t.metrics[main].kind, alpha) } : null;
  return { split, results, ships, duel, best: ships[0] ?? null };
};
