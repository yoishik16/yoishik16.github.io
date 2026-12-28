// Turns results into sentences and tables. Shared by the page and the one-page summary.
import { sampleSize } from './stats.js';

export const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export const num = n => Math.round(n).toLocaleString('en-CA');
export const pct = (x, d) => (Number.isFinite(x) ? (x * 100).toFixed(d ?? (x !== 0 && Math.abs(x) < 0.1 ? 2 : 1)) + '%' : 'n/a');
export const day = t => new Date(t).toLocaleDateString('en-CA', { timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric' });
const LABEL = { view: 'View a product', addtocart: 'Add to cart', transaction: 'Buy', view_item: 'View a product', add_to_cart: 'Add to cart', begin_checkout: 'Start checkout', add_payment_info: 'Add payment', purchase: 'Buy' };
export const label = e => LABEL[e] ?? e.replace(/[_-]+/g, ' ').replace(/^./, c => c.toUpperCase());
export const mins = m => (m == null ? '' : m < 1 ? 'under 1 min' : m < 90 ? `${m.toFixed(m < 10 ? 1 : 0)} min` : m < 2880 ? `${(m / 60).toFixed(1)} hours` : `${(m / 1440).toFixed(1)} days`);
export const units = f => (f.unit === 'visit' ? 'visits' : 'people');
export const fullWeeks = f => { const w = f.weeks.filter(x => !x.partial); return w.length ? w : null; };

// For each step: how long would a test need to run there, using this file's own traffic?
export const whereToTest = (f, lift) => {
  const weeks = fullWeeks(f);
  const span = Math.max((f.last - f.first) / (7 * 864e5), 1 / 7);
  const weekly = k => (weeks ? weeks.reduce((s, w) => s + w.r[k], 0) / weeks.length : f.total[k] / span);
  return f.steps.slice(1).map((_, i) => {
    const rate = f.total[i + 1] / f.total[i];
    const usable = rate > 0 && rate * (1 + lift) < 1;
    const each = usable ? sampleSize(rate, lift) : null;
    return { from: f.steps[i], to: f.steps[i + 1], rate, each, weeks: usable ? (2 * each) / weekly(i) : null, extra: weekly(f.steps.length - 1) * lift };
  });
};
export const weeksText = w => (w == null ? 'Can’t be tested' : w < 1 ? 'Under a week' : w > 104 ? 'Over 2 years' : `${w.toFixed(1)} weeks`);

export const biggestLeak = f => f.steps.slice(1).map((s, i) => ({ i, to: s, from: f.steps[i], lost: 1 - f.total[i + 1] / f.total[i], count: f.total[i] - f.total[i + 1] })).sort((a, b) => b.lost - a.lost)[0];

export const checks = (e, f) => {
  const out = [], u = units(f), bad = (n, all) => n / all;
  out.push(e.unreadable ? ['warn', `${num(e.unreadable)} of ${num(e.rows)} rows had no person, event or readable time, so they were left out.`] : ['ok', `All ${num(e.rows)} rows could be read.`]);
  out.push([e.duplicates / e.rows > 0.01 ? 'warn' : 'ok', e.duplicates ? `${num(e.duplicates)} exact copies were removed, ${pct(bad(e.duplicates, e.rows))} of rows.` : 'No row appears twice.']);
  f.skipped.forEach((s, k) => {
    if (!k) return;
    const all = s + f.total[k], share = s / all;
    if (share > 0.02) out.push(['warn', `${num(s)} of the ${num(all)} ${u} with “${label(f.steps[k])}” (${pct(share, 0)}) have no “${label(f.steps[k - 1])}” before it. ${f.unit === 'visit' ? 'Some did that step on an earlier visit. For others the event may be missing.' : 'The earlier event may be missing or named differently.'} They aren’t counted as reaching this step.`]);
  });
  out.push([e.heavy.share > 0.01 ? 'warn' : 'ok', `The busiest person made ${num(e.heavy.events)} events, ${pct(e.heavy.share)} of the total. ${e.heavy.share > 0.01 ? 'Check that it isn’t a bot or a test account.' : 'Not enough to bend the result.'}`]);
  const span = f.last - f.first, quiet = e.list.filter(x => f.steps.includes(x.name) && (f.last - x.last > span * 0.1 || x.first - f.first > span * 0.1));
  quiet.forEach(x => out.push(['warn', `“${x.name}” was only recorded from ${day(x.first)} to ${day(x.last)}, so its tracking may have started late or stopped.`]));
  return out;
};

const amount = (x, kind) => (kind === 'rate' ? pct(x, 2) : Math.abs(x) >= 100 ? num(x) : x.toFixed(2));
export const value = amount;
export const change = (x, kind) => (x < 0 ? '−' : '+') + (kind === 'rate' ? `${(Math.abs(x) * 100).toFixed(2)} pts` : amount(Math.abs(x), kind));
export const pText = p => (p < 0.0001 ? 'under 0.0001' : p.toFixed(4));

export const verdictWhy = (r, t, main, bar) => {
  const m = t.metrics[main], x = r.rows[main], v = r.verdict, name = m.name;
  const range = `${change(x.lo, m.kind)} to ${change(x.hi, m.kind)}`;
  if (v.call === 'fix') return 'The groups aren’t the sizes a fair split would give, so people may have been lost from one side. The result can’t be trusted until that’s explained.';
  if (v.why === 'worse') return `It made ${name} worse. The likely range is ${range}.`;
  if (v.why === 'guard') return `It improved ${name}, but it clearly hurt ${v.harmed.length} other metric${v.harmed.length > 1 ? 's' : ''} you’re watching.`;
  if (v.why === 'small') return `The change in ${name} is real, but even the best case is under your ${pct(bar, 0)} bar.`;
  if (v.why === 'flat') return `There’s no clear change in ${name}, and the best case is under your ${pct(bar, 0)} bar.`;
  if (v.call === 'wait') return `The likely range for ${name}, ${range}, still includes no change. It also includes a win big enough to matter.`;
  return `${name[0].toUpperCase() + name.slice(1)} went from ${amount(x.a, m.kind)} to ${amount(x.b, m.kind)}. The likely range is ${range}${v.why === 'clear' ? `, all of it above your ${pct(bar, 0)} bar.` : `. The low end is under your ${pct(bar, 0)} bar.`}`;
};

// A standard online shop plan, using GA4's recommended event names.
export const PLAN = [
  ['search', 'Someone searches the site', 'search_term, results_count', ['sitesearch', 'searched']],
  ['view_item_list', 'A category or results page shows products', 'item_list_name, items', ['viewlist', 'categoryview', 'productlistviewed']],
  ['view_item', 'A product page opens', 'item_id, item_category, price, in_stock', ['view', 'productview', 'productviewed', 'viewproduct', 'viewcontent']],
  ['add_to_cart', 'The add to cart button succeeds', 'item_id, quantity, price', ['addtocart', 'cart', 'cartadd', 'productadded', 'addedtocart']],
  ['remove_from_cart', 'An item is taken out of the cart', 'item_id, quantity', ['cartremove', 'productremoved']],
  ['begin_checkout', 'The first checkout page opens', 'cart_value, item_count', ['checkout', 'checkoutstarted', 'startcheckout', 'initiatecheckout']],
  ['add_shipping_info', 'A delivery option is chosen', 'shipping_tier, shipping_cost', ['shipping']],
  ['add_payment_info', 'Payment details are accepted', 'payment_type', ['payment', 'paymentinfoentered']],
  ['purchase', 'The order is confirmed by the server', 'transaction_id, value, currency, items', ['transaction', 'order', 'buy', 'bought', 'ordercompleted', 'orderplaced']],
  ['refund', 'An order is refunded', 'transaction_id, value', ['refunded', 'orderrefunded']],
  ['experiment_viewed', 'Someone first sees a tested page', 'experiment_id, variant', ['experimentviewed', 'exposure']],
];
const norm = s => s.toLowerCase().replace(/[^a-z0-9]/g, '');
export const matchPlan = list => {
  const used = new Set();
  const rows = PLAN.map(([name, when, props, alias]) => {
    const hit = list.find(e => !used.has(e.name) && [norm(name), ...alias].includes(norm(e.name)));
    if (hit) used.add(hit.name);
    return { name, when, props, hit };
  });
  return { rows, extra: list.filter(e => !used.has(e.name)), shop: rows.filter(r => r.hit).length >= 2 };
};
