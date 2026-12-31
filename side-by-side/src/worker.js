import { load, tally } from './data.js';
import { gaps, pairs } from './checks.js';
let text = '', files = [], setup;
const jobs = {
  open: m => { text = m.text; },
  tally: m => tally(text, m.delim, m.col).slice(0, 200),
  run: m => {
    setup = m.setup;
    const r = load(text, setup);
    files = r.files;
    return { ...gaps(files, setup.factors, setup.reference), left: r.left, total: r.total };
  },
  pairs: m => { const p = pairs(files, setup.factors, setup.reference, m.group); return { ...p, total: p.list.length, list: p.list.slice(0, 1000) }; },
};
onmessage = ({ data: m }) => { try { postMessage({ id: m.id, ok: jobs[m.job](m) }); } catch (e) { postMessage({ id: m.id, error: e.message }); } };
