import { peek, guessEvents, guessTest } from './csv.js';
import { tally, read, guessControl } from './experiment.js';
import { sampleSize } from './stats.js';
import * as W from './words.js';

const { esc, num, pct, day, label, units } = W;
const $ = s => document.querySelector(s);
const example = await (await fetch('data/example.json')).json();

const S = {
  tab: ['funnel', 'test', 'tracking', 'summary'].includes(location.hash.slice(1)) ? location.hash.slice(1) : 'funnel',
  ev: { mine: false, info: example.events, f: example.events.visit, unit: 'visit', gap: 30, cut: 0, lift: 0.1 },
  te: { mine: false, t: example.test, control: guessControl(example.test.groups.map(g => g.name)), main: 0, bar: 0.05, lower: [], cut: 0 },
  plan: { step: 0, lift: 10 },
};

// ---- worker ----
const worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
const waiting = new Map();
let calls = 0;
worker.onmessage = ({ data: m }) => { const w = waiting.get(m.id); waiting.delete(m.id); m.error ? w.no(new Error(m.error)) : w.yes(m.ok); };
const ask = msg => new Promise((yes, no) => { const id = ++calls; waiting.set(id, { yes, no }); worker.postMessage({ id, ...msg }); });

// ---- shared pieces ----
const options = (list, chosen) => list.map((x, i) => `<option value="${i}"${i === chosen ? ' selected' : ''}>${esc(x)}</option>`).join('');
const pick = (name, list, chosen, text) => `<label>${text}<select data-set="${name}">${options(list, chosen)}</select></label>`;
const file = (name, text, main) => `<label class="file${main ? ' main' : ''}">${text}<input type="file" accept=".csv,.tsv,.txt,text/csv" data-file="${name}"></label>`;
const fails = m => (m ? `<p class="error" role="alert">${esc(m)}</p>` : '');
const shade = (k, n) => (k === 0 ? 'var(--dot)' : k === n - 1 ? 'var(--ink)' : `color-mix(in oklab, var(--hot) ${100 - ((k - 1) / Math.max(1, n - 2)) * 60}%, var(--ink))`);

// ---- funnel ----
const eventSetup = s => `<div class="setup"><h3>Which columns are these?</h3>
<div class="row">${pick('ev.user', s.head, s.cols.user, 'Person')}${pick('ev.event', s.head, s.cols.event, 'Event')}${pick('ev.time', s.head, s.cols.time, 'Time')}
${pick('ev.seg', ['None', ...s.head], s.seg + 1, 'Compare by (optional)')}</div>
<p class="small soft">First row: ${esc(s.rows[0].slice(0, 8).join(' · '))}</p>${fails(s.error)}
<div class="row"><button class="main" data-do="readEvents"${s.busy ? ' disabled' : ''}>${s.busy ? 'Reading…' : 'Read the file'}</button><button data-do="cancelEvents">Cancel</button></div></div>`;

const stepEditor = () => {
  const { info, f } = S.ev, left = info.list.map(e => e.name).filter(n => !f.steps.includes(n));
  return `<div class="row"><div><label>Steps, in order</label><div class="steps">${f.steps.map((s, i) => `${i ? '<span aria-hidden="true">›</span>' : ''}<button data-do="dropStep" data-i="${i}" aria-label="Remove ${esc(label(s))}"${f.steps.length < 3 ? ' disabled' : ''}>${esc(label(s))}${f.steps.length < 3 ? '' : ' ×'}</button>`).join('')}</div></div>
  ${left.length ? pick('ev.add', ['Choose an event', ...left], 0, 'Add a step') : ''}</div>`;
};

const weekChart = f => {
  const K = f.steps.length - 1, pts = f.weeks.filter(w => !w.partial).map(w => [w.start, w.r[K] / w.r[0], w.r]);
  if (pts.length < 3) return '';
  const w = 560, h = 230, L = 46, B = 26, top = Math.max(...pts.map(p => p[1])) * 1.15 || 1;
  const x = i => L + 6 + i / (pts.length - 1) * (w - L - 14), y = v => (h - B) * (1 - v / top) + 8;
  return `<div><h3>Week by week</h3><p>Share of ${units(f)} that got from “${esc(label(f.steps[0]))}” to “${esc(label(f.steps[K]))}”.</p>
  <svg viewBox="0 0 ${w} ${h + 8}" role="img" aria-label="Weekly conversion, from ${pct(Math.min(...pts.map(p => p[1])))} to ${pct(Math.max(...pts.map(p => p[1])))}">
  ${[0, 0.5, 1].map(q => `<line class="g" x1="${L}" x2="${w}" y1="${y(top * q)}" y2="${y(top * q)}"/><text x="${L - 6}" y="${y(top * q) + 4}" text-anchor="end">${pct(top * q, 2)}</text>`).join('')}
  <polyline class="l" points="${pts.map((p, i) => `${x(i)},${y(p[1])}`).join(' ')}"/>
  ${pts.map((p, i) => `<circle class="d" cx="${x(i)}" cy="${y(p[1])}" r="4.5"/>`).join('')}
  ${pts.map((p, i) => `<rect class="hit" x="${x(i) - (w - L) / pts.length / 2}" y="0" width="${(w - L) / pts.length}" height="${h}" data-tip="Week of ${day(p[0])}\n${pct(p[1])}: ${num(p[2][K])} of ${num(p[2][0])}"/>`).join('')}
  <text x="${L}" y="${h + 6}">${day(pts[0][0])}</text><text x="${w}" y="${h + 6}" text-anchor="end">${day(pts.at(-1)[0])}</text></svg></div>`;
};

const cutTable = f => {
  if (!f.cuts.length) return '';
  const c = f.cuts[Math.min(S.ev.cut, f.cuts.length - 1)], K = f.steps.length - 1, rate = r => r[K] / r[0], top = Math.max(...c.rows.map(([, r]) => rate(r))) || 1;
  return `<div><h3>Who gets through</h3>${f.cuts.length > 1 ? pick('ev.cut', f.cuts.map(x => x.name), Math.min(S.ev.cut, f.cuts.length - 1), 'Compare by') : `<p>${esc(c.name)}</p>`}
  <div class="scroll"><table><thead><tr><th>${esc(c.name)}</th><th class="n">${f.unit === 'visit' ? 'Visits' : 'People'}</th><th class="n">Got to the end</th><th></th></tr></thead><tbody>
  ${c.rows.map(([k, r]) => `<tr><td>${esc(k)}</td><td class="n">${num(r[0])}</td><td class="n"><b>${pct(rate(r))}</b></td><td class="barcell"><span class="bar" style="width:${rate(r) / top * 100}%"></span></td></tr>`).join('')}</tbody></table></div></div>`;
};

const funnelPage = () => {
  const { info, f, mine, setup, unit, gap, lift, busy, error } = S.ev, n = f.steps.length, u = units(f);
  const per = f.total[0] >= 1000 ? 1000 : 100, each = f.total.map(t => t / f.total[0] * per);
  const show = x => (x === 0 ? '0' : x < 1 ? 'under 1' : num(x));
  const plan = W.whereToTest(f, lift), quickest = plan.filter(p => p.weeks != null).sort((a, b) => a.weeks - b.weeks)[0];
  return `<section><h2>${f.total[0] ? `Out of ${num(per)} ${u}, ${show(each.at(-1))} make it to “${esc(label(f.steps.at(-1)))}”` : 'Nobody did the first step'}</h2>
  <div class="source"><p>${mine ? `Your file: <b>${esc(S.ev.name)}</b>` : 'Example: a real online store, 2.7 million events from May to September 2015 (<a href="https://www.kaggle.com/datasets/retailrocket/ecommerce-dataset">Retailrocket</a>)'}</p>
  <div class="row">${mine ? '<button data-do="exampleEvents">Back to the example</button>' : ''}${file('events', 'Use your own CSV', !mine)}</div></div>
  ${setup ? eventSetup(setup) : fails(error)}
  ${mine ? stepEditor() : ''}
  <div class="row">${pick('ev.unit', ['Each visit', 'Each person'], unit === 'visit' ? 0 : 1, 'Count by')}${mine && unit === 'visit' ? `<label>Quiet minutes that end a visit<input type="number" min="1" max="1440" value="${gap}" data-set="ev.gap"></label>` : ''}${busy ? '<p class="soft" role="status">Counting…</p>' : ''}</div></section>
  <section><canvas id="dots" role="img" aria-label="Dots showing how many ${u} reached each step"></canvas><p class="small soft" id="dotkey"></p>
  <div class="scroll"><table><thead><tr><th>Step</th><th class="n">${f.unit === 'visit' ? 'Visits' : 'People'}</th><th class="n">Came from the step before</th><th class="n">Left here</th><th class="n">Typical time to get here</th></tr></thead><tbody>
  ${f.steps.map((s, k) => `<tr><td><span class="sw" style="background:${shade(k, n)}"></span>${esc(label(s))}</td><td class="n"><strong>${num(f.total[k])}</strong></td><td class="n">${k ? pct(f.total[k] / f.total[k - 1]) : ''}</td><td class="n">${k < n - 1 ? num(f.total[k] - f.total[k + 1]) : ''}</td><td class="n">${W.mins(f.waits[k])}</td></tr>`).join('')}</tbody></table></div></section>
  <section><h3>Where to test first</h3><p class="lead">${quickest ? `A test on “${esc(label(quickest.to))}” would give an answer soonest.` : 'There isn’t enough traffic here to plan a test.'} The same relative lift at any step is worth the same at the end, so what separates them is how long you’d wait to know.</p>
  <div class="row">${pick('ev.lift', ['5% better', '10% better', '20% better'], [0.05, 0.1, 0.2].indexOf(lift), 'If a change made the step')}</div>
  <div class="scroll"><table><thead><tr><th>Step to improve</th><th class="n">Rate now</th><th class="n">${f.unit === 'visit' ? 'Visits' : 'People'} needed, both groups</th><th class="n">Test would take</th><th class="n">Extra “${esc(label(f.steps.at(-1)))}” a week if it worked</th></tr></thead><tbody>
  ${plan.map(p => `<tr><td>${esc(label(p.from))} › ${esc(label(p.to))}</td><td class="n">${pct(p.rate)}</td><td class="n">${p.each ? num(p.each * 2) : 'n/a'}</td><td class="n"><b>${W.weeksText(p.weeks)}</b></td><td class="n">${num(p.extra)}</td></tr>`).join('')}</tbody></table></div>
  <p class="small soft">For an 80% chance of spotting the lift at 95% confidence, with everyone at that step split into two groups.${f.unit === 'visit' ? ' This treats visits as separate people. If you assign the test by person, plan it with “Each person”.' : ''}</p></section>
  <section class="two">${weekChart(f)}${cutTable(f)}</section>
  <section><h3>Can you trust these numbers?</h3><ul class="checks">${W.checks(info, f).map(([k, t]) => `<li class="${k}"><span>${esc(t)}</span></li>`).join('')}</ul></section>`;
};

const drawDots = () => {
  const c = $('#dots');
  if (!c) return;
  const { f } = S.ev, w = c.clientWidth, h = w < 600 ? 200 : 230, r = devicePixelRatio || 1, g = c.getContext('2d');
  let per = 1;
  for (let i = 0; f.total[0] / per > (w < 600 ? 1000 : 2000); i++) per = [1, 2, 5][i % 3] * 10 ** Math.floor(i / 3);
  const N = Math.max(1, Math.round(f.total[0] / per));
  let gapPx = Math.min(24, Math.sqrt(w * h / N));
  while (Math.floor(w / gapPx) * Math.floor(h / gapPx) < N) gapPx *= 0.995;
  const rows = Math.floor(h / gapPx), probe = document.createElement('i');
  c.after(probe);
  const colour = f.steps.map((_, k) => { probe.style.color = shade(k, f.steps.length); return getComputedStyle(probe).color; });
  probe.remove();
  const cols = Math.ceil(N / rows);
  if (cols > 12) gapPx = w / cols;
  c.style.height = `${rows * gapPx}px`;
  c.width = w * r; c.height = rows * gapPx * r; g.scale(r, r);
  for (let i = 0; i < N; i++) {
    let k = 0;
    while (k + 1 < f.steps.length && i < Math.round(f.total[k + 1] / per)) k++;
    g.fillStyle = colour[k];
    g.beginPath();
    g.arc((cols - 1 - Math.floor(i / rows) + 0.5) * gapPx, (i % rows + 0.5) * gapPx, gapPx * 0.38, 0, 7);
    g.fill();
  }
  $('#dotkey').textContent = `Each dot is ${per === 1 ? `one ${f.unit}` : `${num(per)} ${units(f)}`}. Its colour is the furthest step reached, matching the table.`;
};

// ---- A/B test ----
const testSetup = s => `<div class="setup"><h3>What’s in this file?</h3><p>It needs one row per person.</p><div class="row">${pick('te.group', s.head, s.group, 'Test group')}${pick('te.seg', ['None', ...s.head], s.seg + 1, 'Compare by (optional)')}</div>
<fieldset style="border:0;padding:0;margin:0"><legend><b>Metrics to judge</b></legend><div class="row">${s.head.map((h, i) => (s.numeric[i] && i !== s.group ? `<label class="check"><input type="checkbox" data-metric="${i}"${s.metrics.includes(i) ? ' checked' : ''}>${esc(h)}</label>` : '')).join('') || '<p>No column holds only numbers. Yes/no metrics need to be 1 and 0.</p>'}</div></fieldset>
${fails(s.error)}<div class="row"><button class="main" data-do="readTest">Read the file</button><button data-do="cancelTest">Cancel</button></div></div>`;

const typedForm = s => `<div class="setup"><h3>Type in your totals</h3><div class="scroll"><table><thead><tr><th>Group</th><th>People</th><th>Converted</th></tr></thead><tbody>
${s.rows.map((r, i) => `<tr><td><input aria-label="Group ${i + 1} name" value="${esc(r[0])}" data-typed="${i},0"></td><td><input type="number" min="1" aria-label="Group ${i + 1} people" value="${r[1]}" data-typed="${i},1"></td><td><input type="number" min="0" aria-label="Group ${i + 1} converted" value="${r[2]}" data-typed="${i},2"></td></tr>`).join('')}</tbody></table></div>${fails(s.error)}
<div class="row"><button class="main" data-do="useTyped">Judge it</button><button data-do="addTyped">Add a group</button><button data-do="cancelTest">Cancel</button></div></div>`;

const intervals = (R, k, t) => {
  const kind = t.metrics[k].kind, rows = R.results.map(r => ({ name: r.name, ...r.rows[k] }));
  const lo = Math.min(0, ...rows.map(r => r.lo)), hi = Math.max(0, ...rows.map(r => r.hi)), w = 560, step = 62, h = rows.length * step + 26;
  const pad = (hi - lo || 1) * 0.08, x = v => 8 + (v - lo + pad) / (hi - lo + 2 * pad) * (w - 16);
  return `<div><h3>${esc(t.metrics[k].name)}</h3><p>Change against ${esc(t.groups[S.te.control].name)}, with the range it’s likely to be in.</p><svg viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(rows.map(r => `${r.name}: ${W.change(r.diff, kind)}`).join('; '))}">
  <line class="z" x1="${x(0)}" x2="${x(0)}" y1="4" y2="${h - 20}"/><text x="${Math.min(w - 40, Math.max(40, x(0)))}" y="${h - 4}" text-anchor="middle">No change</text>
  ${rows.map((r, i) => { const y = i * step + 44; return `<text class="t" x="${x(0) > w * 0.6 ? 0 : x(0) + 10}" y="${y - 20}">${esc(r.name)}: ${W.change(r.diff, kind)}</text><line class="ci" x1="${x(r.lo)}" x2="${x(r.hi)}" y1="${y}" y2="${y}"/><circle class="pt" cx="${x(r.diff)}" cy="${y}" r="8"/><rect class="hit" x="0" y="${y - 36}" width="${w}" height="${step - 4}" data-tip="${esc(r.name)}\n${W.value(r.a, kind)} to ${W.value(r.b, kind)}\nLikely change: ${W.change(r.lo, kind)} to ${W.change(r.hi, kind)}\np ${W.pText(r.p)}"/>`; }).join('')}</svg></div>`;
};

const headline = (R, t) => {
  if (!R.split.ok) return 'Don’t trust this test yet';
  if (R.best) return R.duel && R.duel.row.p >= 0.05 ? `Ship “${R.duel.win.name}” or “${R.duel.over.name}”. It’s too close to call` : `Ship “${R.best.name}”`;
  return R.results.some(r => r.verdict.call === 'wait') ? 'Not enough evidence yet' : 'Keep what you have';
};

const testPage = () => {
  const T = S.te, { t, control, main, bar, mine, setup, typing, lower } = T, R = read(t, T), M = t.metrics[main], c0 = t.groups[control].cells[main];
  const thin = M.kind === 'rate' && t.groups.some(g => g.cells[main].sum < 10 || g.cells[main].n - g.cells[main].sum < 10);
  const more = r => { const lift = Math.max(bar, 0.001); return M.kind === 'rate' && r.verdict.call === 'wait' && c0.sum ? ` To settle a ${pct(bar, 0)} change you’d need about ${num(sampleSize(c0.sum / c0.n, lift, 0.05 / R.results.length))} people in each group.` : ''; };
  const cut = t.cuts[Math.min(T.cut, t.cuts.length - 1)], rate = c => (c.n ? W.value(c.sum / c.n, M.kind) : 'n/a');
  return `<section><h2>${esc(headline(R, t))}</h2>
  <div class="source"><p>${mine ? `Your test: <b>${esc(T.name)}</b>` : 'Example: a real email test on 64,000 past customers of an online retailer (<a href="https://blog.minethatdata.com/2008/03/minethatdata-e-mail-analytics-and-data.html">Kevin Hillstrom, 2008</a>). A different company from the funnel example.'}</p>
  <div class="row">${mine ? '<button data-do="exampleTest">Back to the example</button>' : ''}<button data-do="type">Type in totals</button>${file('test', 'Use your own CSV', !mine)}</div></div>
  ${setup ? testSetup(setup) : typing ? typedForm(typing) : fails(T.error)}
  <div class="row">${pick('te.control', t.groups.map(g => g.name), control, 'Compare against')}${t.metrics.length > 1 ? pick('te.main', t.metrics.map(m => m.name), main, 'Decide on') : ''}<label>Smallest lift worth shipping, %<input type="number" min="0" max="500" step="any" value="${+(bar * 100).toFixed(4)}" data-set="te.bar"></label></div>
  <div class="row">${t.metrics.map((m, i) => `<label class="check"><input type="checkbox" data-lower="${i}"${lower.includes(i) ? ' checked' : ''}>Lower ${esc(m.name)} is better</label>`).join('')}</div></section>
  <section><div class="verdicts">${R.results.map(r => `<div><p>${esc(r.name)}</p><p class="call ${r.verdict.call}">${r.verdict.title}</p><p>${esc(W.verdictWhy(r, t, main, bar) + more(r))}</p></div>`).join('')}</div>
  ${R.duel ? `<p class="lead">Head to head, ${esc(R.duel.win.name)} beat ${esc(R.duel.over.name)} by ${W.change(Math.abs(R.duel.row.diff), M.kind).slice(1)} on ${esc(M.name)} (${R.duel.row.p < 0.05 ? 'a clear difference' : 'could be luck'}, p ${W.pText(R.duel.row.p)}).</p>` : ''}
  <ul class="checks"><li class="${R.split.ok ? 'ok' : 'warn'}"><span>${R.split.ok ? 'The groups are the sizes an even split would give' : 'The groups are not the sizes an even split would give'}: ${t.groups.map(g => num(g.cells[main].n)).join(', ')} (p ${W.pText(R.split.p)}).</span></li>
  ${R.results.length > 1 ? `<li class="ok"><span>${R.results.length} groups are compared, so each one has to clear a stricter bar.</span></li>` : ''}
  ${thin ? '<li class="warn"><span>A group has fewer than 10 people on one side of this metric. The range is too rough to act on.</span></li>' : ''}
  ${t.unreadable ? `<li class="warn"><span>${num(t.unreadable)} of ${num(t.rows)} rows were missing a group or a number, so they were left out.</span></li>` : ''}</ul></section>
  <section class="two">${t.metrics.map((_, k) => intervals(R, k, t)).join('')}
  ${cut ? `<div><h3>By type of customer</h3>${t.cuts.length > 1 ? pick('te.cut', t.cuts.map(x => x.name), Math.min(T.cut, t.cuts.length - 1), 'Compare by') : ''}<div class="scroll"><table><thead><tr><th>${esc(cut.name)}</th>${t.groups.map(g => `<th class="n">${esc(g.name)}</th>`).join('')}</tr></thead><tbody>${cut.rows.map(r => `<tr><td>${esc(r.value)}</td>${r.cells.map(c => `<td class="n">${rate(c[main])}</td>`).join('')}</tr>`).join('')}</tbody></table></div><p class="small soft">${esc(M.name)} in each group. Use this for ideas, not decisions. Slice a test enough ways and something will look like a win by luck.</p></div>` : ''}</section>
  ${planner()}`;
};

const planner = () => {
  const f = S.ev.f, P = S.plan, rows = W.whereToTest(f, P.lift / 100), p = rows[Math.min(P.step, rows.length - 1)];
  return `<section><h3>Plan the next test</h3><p>Uses the traffic from the Funnel page.</p><div class="row">${pick('plan.step', rows.map(r => `${label(r.from)} › ${label(r.to)}`), Math.min(P.step, rows.length - 1), 'Step to improve')}<label>Lift you hope for, %<input type="number" min="0.5" max="300" step="any" value="${P.lift}" data-set="plan.lift"></label></div>
  <p class="lead">${p.each ? `You’d need ${num(p.each)} ${units(f)} in each group. At this traffic that takes <b>${W.weeksText(p.weeks).toLowerCase()}</b>.` : 'That lift would push the rate past 100%, so it can’t be tested.'} Decide the length before you start, and don’t stop early because it looks good.</p></section>`;
};

// ---- tracking ----
const trackingPage = () => {
  const { info, f } = S.ev, m = W.matchPlan(info.list), missing = m.rows.filter(r => !r.hit);
  return `<section><h2>${m.shop ? `${missing.length} of ${m.rows.length} shop events aren’t in this file` : `${info.list.length} events in this file`}</h2>
  <p class="lead">${m.shop ? 'This compares the file with a standard online shop plan. A missing event is a question the funnel can’t answer.' : 'This is every event found, with how often it fires.'}</p>
  <div class="row"><button class="main" data-do="planCsv">Download as CSV</button></div></section>
  ${m.shop ? `<section><h3>Tracking plan</h3><div class="scroll"><table><thead><tr><th>Event</th><th>Fires when</th><th>Send with it</th><th>In this file</th></tr></thead><tbody>${m.rows.map(r => `<tr><td><b>${r.name}</b></td><td>${r.when}</td><td>${r.props.replaceAll('_', '_<wbr>')}</td><td>${r.hit ? `✓ As “${esc(r.hit.name)}”` : '<span class="error">Missing</span>'}</td></tr>`).join('')}</tbody></table></div></section>` : ''}
  <section><h3>What each event looks like</h3><div class="scroll"><table><thead><tr><th>Event</th><th class="n">Times</th><th class="n">People</th><th class="n">Per person</th><th>First seen</th><th>Last seen</th></tr></thead><tbody>${info.list.slice(0, 60).map(e => `<tr><td><b>${esc(e.name)}</b></td><td class="n">${num(e.count)}</td><td class="n">${num(e.people)}</td><td class="n">${(e.count / e.people).toFixed(1)}</td><td>${day(e.first)}</td><td>${day(e.last)}</td></tr>`).join('')}</tbody></table></div></section>
  <section><h3>How each number is defined</h3><div class="scroll"><table><tbody>${kpis(f).map(([a, b]) => `<tr><td><b>${esc(a)}</b></td><td>${esc(b)}</td></tr>`).join('')}</tbody></table></div></section>`;
};
const kpis = f => [
  ...(f.unit === 'visit' ? [['Visit', `One person’s events with no gap longer than ${f.gap} minutes.`]] : [['Person', 'One ID in the file. Someone on two devices counts twice.']]),
  ...f.steps.slice(1).map((s, i) => [`${label(f.steps[i])} to ${label(s)}`, `${f.unit === 'visit' ? 'Visits' : 'People'} with “${s}” at or after “${f.steps[i]}”, divided by all that reached “${f.steps[i]}”.`]),
  ['Overall conversion', `${f.unit === 'visit' ? 'Visits' : 'People'} that did every step in order, divided by those that did the first.`],
  ['Typical time', 'The median wait since the step before, among those that got there.'],
];

// ---- summary ----
const memo = () => {
  const { info, f, mine } = S.ev, T = S.te, t = T.t, R = read(t, T), leak = W.biggestLeak(f), u = units(f), plan = W.whereToTest(f, 0.1), quick = plan.filter(p => p.weeks != null).sort((a, b) => a.weeks - b.weeks)[0];
  const M = t.metrics[T.main], K = f.steps.length - 1, m = W.matchPlan(info.list), missing = m.rows.filter(r => !r.hit).map(r => r.name), warn = W.checks(info, f).filter(c => c[0] === 'warn');
  const cut = f.cuts.find(c => c.name === 'Visit number') ?? f.cuts[0], ends = cut && [...cut.rows].filter(r => r[1][0]).sort((a, b) => b[1][K] / b[1][0] - a[1][K] / a[1][0]);
  return [
    ['h2', `${pct(f.total[K] / f.total[0])} of ${u} end in “${label(f.steps[K])}”`],
    ['p', `${mine ? S.ev.name : 'Retailrocket example store'}, ${day(f.first)} to ${day(f.last)}. ${num(info.rows)} events from ${num(info.people)} people.`],
    ['h3', 'Where people leave'],
    ['ul', [`The biggest loss is before “${label(leak.to)}”: ${pct(leak.lost)} of ${u} stop at “${label(leak.from)}”.`,
      ...f.steps.slice(1).map((s, i) => `${label(f.steps[i])} to ${label(s)}: ${pct(f.total[i + 1] / f.total[i])}${f.waits[i + 1] != null ? `, half of them within ${W.mins(f.waits[i + 1])}` : ''}.`),
      ...(ends?.length > 1 ? [`By ${cut.name.toLowerCase()}, “${ends[0][0]}” does best at ${pct(ends[0][1][K] / ends[0][1][0])} and “${ends.at(-1)[0]}” worst at ${pct(ends.at(-1)[1][K] / ends.at(-1)[1][0])}. That’s a pattern, not proof of a cause.`] : [])]],
    ...(quick ? [['h3', 'What to test next'], ['p', `Start with “${label(quick.to)}”. At this traffic a 10% better rate would take ${W.weeksText(quick.weeks).toLowerCase()} to confirm, and would add about ${num(quick.extra)} “${label(f.steps[K])}” a week if the gain carries through.`]] : []),
    ['h3', `Test result: ${headline(R, t)}`],
    ['p', `${T.mine ? T.name : 'Hillstrom email test, a different company from the funnel above'}. ${num(t.groups.reduce((s, g) => s + g.cells[T.main].n, 0))} people, judged on ${M.name}.`],
    ['ul', R.results.map(r => `${r.name}: ${r.verdict.title.toLowerCase()}. ${W.verdictWhy(r, t, T.main, T.bar)}`).concat(R.duel ? [`Head to head, ${R.duel.win.name} ${R.duel.row.p < 0.05 ? 'clearly beat' : 'was not clearly better than'} ${R.duel.over.name} (p ${W.pText(R.duel.row.p)}).`] : [])],
    ['h3', 'What to keep in mind'],
    ['ul', [...warn.map(w => w[1]), ...(m.shop && missing.length ? [`Not in the file: ${missing.join(', ')}.`] : []), ...(T.mine ? [] : ['The email test didn’t record unsubscribes, profit margin or the cost of sending.']), ...(R.split.ok ? [] : ['The test groups are uneven, so its result isn’t safe to use.'])]],
  ].filter(x => x[1].length);
};
const summaryPage = () => `<section><div class="row noprint"><button class="main" data-do="print">Print or save as PDF</button><button data-do="copy">Copy as text</button><span role="status" id="copied"></span></div>
<div class="memo">${memo().map(([k, v]) => (k === 'ul' ? `<ul>${v.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : `<${k}>${esc(v)}</${k}>`)).join('')}</div></section>`;

// ---- page ----
const PAGES = { funnel: ['Funnel', funnelPage], test: ['A/B test', testPage], tracking: ['Tracking plan', trackingPage], summary: ['Summary', summaryPage] };
const render = () => {
  const a = document.activeElement, key = a?.dataset?.set && `[data-set="${a.dataset.set}"]`;
  $('#tabs').innerHTML = Object.entries(PAGES).map(([k, [n]]) => `<button data-tab="${k}"${k === S.tab ? ' aria-current="page"' : ''}>${n}</button>`).join('');
  $('#main').innerHTML = PAGES[S.tab][1]();
  drawDots();
  if (key) $(key)?.focus();
};

const recount = async opts => {
  const E = S.ev;
  if (!E.mine) { E.f = E.unit === 'visit' ? example.events.visit : example.events.person; return render(); }
  E.busy = true; render();
  try { E.f = await ask({ options: { steps: E.f.steps, unit: E.unit, gap: E.gap, ...opts } }); E.error = ''; } catch (e) { E.error = e.message; }
  E.busy = false; render();
};
const save = (name, text) => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv' })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1e3); };
// A cell that starts like a formula gets a quote mark so a spreadsheet won't run it.
const cell = v => { const s = String(v); return `"${(/^[=+\-@\t]/.test(s) ? "'" + s : s).replaceAll('"', '""')}"`; };

const guessSteps = list => {
  const m = W.matchPlan(list), hits = m.rows.filter(r => r.hit && ['view_item', 'add_to_cart', 'begin_checkout', 'add_payment_info', 'purchase'].includes(r.name)).map(r => r.hit.name);
  return hits.length >= 2 ? hits : [...list].sort((a, b) => b.people - a.people).slice(0, 4).map(e => e.name);
};

const DO = {
  async readEvents() {
    const s = S.ev.setup;
    s.busy = true; s.error = ''; render();
    try {
      const info = await ask({ text: s.text, setup: { delim: s.delim, head: s.head, cols: s.cols, segments: s.seg >= 0 ? [s.seg] : [] } });
      if (info.list.length < 2) throw new Error('This file has only one kind of event. A funnel needs at least two.');
      if (info.list.length > 500) throw new Error(`The event column has ${num(info.list.length)} different values. Choose the column that names the action.`);
      const f = await ask({ options: { steps: guessSteps(info.list), unit: 'visit', gap: 30 } });
      S.ev = { ...S.ev, mine: true, name: s.name, info, f, unit: 'visit', gap: 30, cut: s.seg >= 0 ? f.cuts.length - 1 : 0, setup: null, error: '' };
      S.plan.step = 0;
    } catch (e) { s.error = e.message; s.busy = false; }
    render();
  },
  cancelEvents() { S.ev.setup = null; render(); },
  exampleEvents() { S.ev = { mine: false, info: example.events, f: example.events.visit, unit: 'visit', gap: 30, cut: 0, lift: S.ev.lift }; render(); },
  dropStep(b) { recount({ steps: S.ev.f.steps.filter((_, i) => i !== +b.dataset.i) }); },
  readTest() {
    const s = S.te.setup;
    try {
      if (!s.metrics.length) throw new Error('Tick at least one metric.');
      const t = tally(s.text, { ...s, cuts: s.seg >= 0 ? [s.seg] : [] });
      S.te = { mine: true, name: s.name, t, control: guessControl(t.groups.map(g => g.name)), main: 0, bar: S.te.bar, lower: [], cut: 0 };
    } catch (e) { s.error = e.message; }
    render();
  },
  cancelTest() { S.te.setup = S.te.typing = null; render(); },
  exampleTest() { S.te = { mine: false, t: example.test, control: guessControl(example.test.groups.map(g => g.name)), main: 0, bar: 0.05, lower: [], cut: 0 }; render(); },
  type() { S.te.typing = { rows: [['Control', '', ''], ['New version', '', '']] }; S.te.setup = null; render(); $('[data-typed="0,1"]').focus(); },
  addTyped() { if (S.te.typing.rows.length < 6) S.te.typing.rows.push([`Version ${S.te.typing.rows.length + 1}`, '', '']); render(); },
  useTyped() {
    const s = S.te.typing, rows = s.rows.map(([n, p, c]) => [n.trim(), +p, c === '' ? NaN : +c]);
    if (rows.some(([n, p, c]) => !n || !Number.isInteger(p) || p < 2 || !Number.isInteger(c) || c < 0 || c > p)) { s.error = 'Each group needs a name, at least 2 people, and no more conversions than people.'; return render(); }
    S.te = { mine: true, name: 'typed totals', t: { groups: rows.map(([name, n, sum]) => ({ name, cells: [{ n, sum, ss: sum }] })), metrics: [{ name: 'conversion', kind: 'rate' }], cuts: [], rows: 0, unreadable: 0 }, control: 0, main: 0, bar: S.te.bar, lower: [], cut: 0 };
    render();
  },
  planCsv() {
    const m = W.matchPlan(S.ev.info.list), rows = [['event', 'fires_when', 'properties', 'name_in_file', 'times_seen', 'people', 'first_seen', 'last_seen']];
    const seen = e => (e ? [e.name, e.count, e.people, new Date(e.first).toISOString(), new Date(e.last).toISOString()] : ['missing', '', '', '', '']);
    if (m.shop) m.rows.forEach(r => rows.push([r.name, r.when, r.props, ...seen(r.hit)]));
    (m.shop ? m.extra : S.ev.info.list).forEach(e => rows.push([e.name, '', '', ...seen(e)]));
    save('tracking-plan.csv', rows.map(r => r.map(cell).join(',')).join('\r\n'));
  },
  print() { print(); },
  async copy() {
    const text = memo().map(([k, v]) => (k === 'ul' ? v.map(x => `- ${x}`).join('\n') : { h2: '# ', h3: '## ', p: '' }[k] + v)).join('\n\n');
    try { await navigator.clipboard.writeText(text); $('#copied').textContent = 'Copied'; } catch { $('#copied').textContent = 'Your browser blocked copying. Select the text instead.'; }
  },
};

const SET = {
  'ev.user': v => { S.ev.setup.cols.user = +v; }, 'ev.event': v => { S.ev.setup.cols.event = +v; }, 'ev.time': v => { S.ev.setup.cols.time = +v; }, 'ev.seg': v => { S.ev.setup.seg = v - 1; },
  'ev.unit': v => { S.ev.unit = v === '0' ? 'visit' : 'person'; S.ev.cut = 0; recount(); }, 'ev.gap': v => { S.ev.gap = Math.min(1440, Math.max(1, +v || 30)); recount(); },
  'ev.add': v => { if (+v) { const f = S.ev.f; recount({ steps: [...f.steps, S.ev.info.list.map(e => e.name).filter(n => !f.steps.includes(n))[v - 1]] }); } },
  'ev.cut': v => { S.ev.cut = +v; }, 'ev.lift': v => { S.ev.lift = [0.05, 0.1, 0.2][v]; },
  'te.group': v => { S.te.setup.group = +v; S.te.setup.metrics = S.te.setup.metrics.filter(i => i !== +v); }, 'te.seg': v => { S.te.setup.seg = v - 1; },
  'te.control': v => { S.te.control = +v; }, 'te.main': v => { S.te.main = +v; }, 'te.bar': v => { S.te.bar = Math.max(0, +v || 0) / 100; }, 'te.cut': v => { S.te.cut = +v; },
  'plan.step': v => { S.plan.step = +v; }, 'plan.lift': v => { S.plan.lift = Math.min(300, Math.max(0.5, +v || 10)); },
};

const open = async (kind, f) => {
  const E = kind === 'events' ? S.ev : S.te;
  E.error = ''; E.setup = null;
  try {
    if (/\.(xlsx?|numbers)$/i.test(f.name)) throw new Error('That’s a spreadsheet file. Save it as CSV first.');
    if (f.size > 4e8) throw new Error('That file is over 400 MB, which is more than a browser tab can hold. Export a shorter period.');
    const text = await f.text(), p = peek(text);
    if (kind === 'events') {
      const g = guessEvents(p);
      E.setup = { ...p, text, name: f.name, cols: { user: Math.max(0, g.user), event: Math.max(0, g.event), time: Math.max(0, g.time) }, seg: -1 };
    } else {
      const g = guessTest(p), likely = p.head.map((h, i) => i).filter(i => g.numeric[i] && i !== g.group && /conver|purchas|bought|order|visit|click|spend|revenue|retention|signup|success|unsub/i.test(p.head[i]));
      E.typing = null;
      E.setup = { ...p, text, name: f.name, group: Math.max(0, g.group), numeric: g.numeric, metrics: likely.sort((a, b) => /conver|purchas|bought/i.test(p.head[b]) - /conver|purchas|bought/i.test(p.head[a])).slice(0, 4), seg: -1 };
    }
  } catch (e) { E.error = e.message; }
  render();
};

document.addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.tab) { S.tab = b.dataset.tab; history.replaceState(null, '', '#' + S.tab); render(); $(`[data-tab="${S.tab}"]`).focus(); scrollTo(0, 0); }
  else DO[b.dataset.do]?.(b);
});
document.addEventListener('change', e => {
  const d = e.target.dataset, v = e.target.value;
  if (d.file) { if (e.target.files[0]) open(d.file, e.target.files[0]); return; }
  if (d.typed) { const [i, j] = d.typed.split(','); S.te.typing.rows[i][j] = v; return; }
  if (d.metric) { const s = S.te.setup, i = +d.metric; s.metrics = e.target.checked ? [...s.metrics, i] : s.metrics.filter(x => x !== i); return; }
  if (d.lower) { const i = +d.lower; S.te.lower = e.target.checked ? [...S.te.lower, i] : S.te.lower.filter(x => x !== i); return render(); }
  if (d.set) { SET[d.set](v); render(); }
});
const tip = $('#tip');
document.addEventListener('pointermove', e => {
  const t = e.target.closest?.('[data-tip]');
  tip.hidden = !t;
  if (!t) return;
  tip.textContent = t.dataset.tip;
  tip.style.left = Math.min(e.clientX + 14, innerWidth - tip.offsetWidth - 8) + 'px';
  tip.style.top = Math.max(8, e.clientY - tip.offsetHeight - 12) + 'px';
});
addEventListener('hashchange', () => { const h = location.hash.slice(1); if (PAGES[h]) { S.tab = h; render(); } });
new ResizeObserver(drawDots).observe($('#main'));
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', drawDots);
render();
