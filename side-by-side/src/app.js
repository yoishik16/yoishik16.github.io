import { guess, toNumber, HMDA, known } from './data.js';
import { splitLine, eachLine } from './csv.js';

const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const pct = (v, d = 0) => (100 * v).toFixed(d) + '%';
const pts = v => { const n = Math.abs(100 * v).toFixed(1); return `${n} point${n === '1.0' ? '' : 's'}`; };
const num = v => v.toLocaleString('en-US');
const list = a => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a.at(-1);

const worker = new Worker(new URL('worker.js', import.meta.url), { type: 'module' });
const waiting = new Map(); let id = 0;
worker.onmessage = ({ data: m }) => { const w = waiting.get(m.id); waiting.delete(m.id); m.error ? w[1](new Error(m.error)) : w[0](m.ok); };
const ask = (job, rest = {}) => new Promise((a, b) => { waiting.set(++id, [a, b]); worker.postMessage({ id, job, ...rest }); });

const PRETTY = { income: 'Income, $1,000s', debt_to_income_ratio: 'Debt to income, %', combined_loan_to_value_ratio: 'Loan to value, %', loan_to_value_ratio: 'Loan to value, %', loan_amount: 'Loan amount, $', lender: 'Lender', lei: 'Lender', derived_race: 'Race', derived_ethnicity: 'Ethnicity', derived_sex: 'Sex', applicant_age: 'Age' };
const label = h => PRETTY[h.toLowerCase()] || (h[0].toUpperCase() + h.slice(1)).replace(/_/g, ' ');
const RULES = [['', 'Leave out'], ['higher', 'Higher is stronger'], ['lower', 'Lower is stronger'], ['similar', 'Must be close'], ['same', 'Must match']];
const EXAMPLES = {
  mortgage: { file: 'data/mortgages.csv', name: 'Home loans in Charlotte, NC, 2025', note: 'Real public mortgage records: home purchase loans from the 47 busiest lenders, numbered instead of named.' },
  practice: { file: 'data/practice.csv', name: 'Practice file: 4,000 invented applications', note: 'Invented data. Group B was held back on purpose, and Group C just has weaker files. See if the check can tell them apart.' },
};
let text, setup, result, pairSet, at = 0, source, run = 0;

const say = (m, bad) => { $('status').textContent = m; $('status').className = bad ? 'error' : ''; };
const failed = e => say(e.message, true);

const drawSource = () => {
  $('source').innerHTML = `<div class="row apart"><p><b>${esc(source.name)}</b></p><div class="row noprint">
    <label class="file main">Open your loan file<input type="file" accept=".csv,.txt,.tsv,text/csv"></label>
    ${source.key === 'practice' ? '<button data-ex="mortgage">Mortgage example</button>' : '<button data-ex="practice">Practice file</button>'}
    <button id="change">Change the setup</button></div></div>${source.note ? `<p class="soft">${esc(source.note)}</p>` : ''}`;
  $('source').querySelector('input').onchange = e => e.target.files[0] && openOwn(e.target.files[0]);
  $('source').querySelectorAll('[data-ex]').forEach(b => { b.onclick = () => example(b.dataset.ex); });
  $('change').onclick = () => drawSetup().catch(failed);
};

const openOwn = async f => {
  try {
    if (/\.xlsx?$/i.test(f.name)) throw new Error('This is an Excel file. Save it as CSV and open that.');
    if (f.size > 3e8) throw new Error('This file is over 300 MB. Split it by year or by lender first.');
    say('Reading your file…');
    text = await f.text(); setup = guess(text); source = { name: f.name };
    result = null; $('result').innerHTML = '';
    await ask('open', { text }); drawSource(); say(''); await drawSetup();
  } catch (e) { failed(e); }
};

const example = async key => {
  const mine = ++run;
  try {
    say('Loading…');
    const r = await fetch(EXAMPLES[key].file);
    if (!r.ok) throw new Error('The example didn’t load. Refresh the page, or open your own file.');
    const t = await r.text();
    if (mine !== run) return;
    text = t; source = { ...EXAMPLES[key], key }; setup = guess(text);
    if (key === 'practice') setup.reference = 'Group A';
    await ask('open', { text }); $('setup').hidden = true; drawSource(); await check();
  } catch (e) { failed(e); }
};

const cols = (sel, none) => `${none ? '<option value="-1">Choose a column</option>' : ''}${setup.head.map((h, i) => `<option value="${i}"${i === sel ? ' selected' : ''}>${esc(h)}</option>`).join('')}`;
const drawSetup = async () => {
  const s = setup, box = $('setup');
  const outcomes = s.decision >= 0 ? await ask('tally', { delim: s.delim, col: s.decision }) : [];
  const groups = s.group >= 0 ? (await ask('tally', { delim: s.delim, col: s.group })).filter(([v]) => known(v)) : [];
  if (!groups.some(([v]) => v === s.reference)) s.reference = groups[0]?.[0];
  const many = outcomes.length > 12, tooMany = groups.length > 25;
  const pick = (which, title) => `<fieldset><legend>${title}</legend>${outcomes.map(([v, n]) => `<label class="check"><input type="checkbox" data-out="${which}" value="${esc(v)}"${s[which].includes(v) ? ' checked' : ''}>${esc(v || '(blank)')} (${num(n)})</label>`).join('')}</fieldset>`;
  box.innerHTML = `<h2>Check how I read your file</h2>
    <div class="row"><label>Decision<select id="s-dec">${cols(s.decision, true)}</select></label><label>Group to check<select id="s-grp">${cols(s.group, true)}</select></label>
    ${groups.length && !tooMany ? `<label>Compare with<select id="s-ref">${groups.map(([v]) => `<option${v === s.reference ? ' selected' : ''}>${esc(v)}</option>`).join('')}</select></label>` : ''}</div>
    ${many ? '<p class="error">That decision column has too many different values. Choose the one that says approved or denied.</p>' : outcomes.length ? pick('approved', 'Which mean approved?') + pick('denied', 'Which mean denied?') : ''}
    ${tooMany ? '<p class="error">That group column has too many different values. Choose one with a few groups, such as sex or age band.</p>' : ''}
    <fieldset><legend>What the lender is allowed to weigh</legend><p class="small soft">A gap only counts as explained by what you include here. Leave out IDs, dates, and anything that stands in for the group itself.</p>
    <div class="factors">${s.head.map((h, i) => i === s.decision || i === s.group ? '' : `<label><span>${esc(h)}</span><select data-f="${i}">${RULES.filter(([r]) => s.numeric[i] || r === '' || r === 'same').map(([r, t]) => `<option value="${r}"${(s.factors.find(f => f.col === i)?.rule || '') === r ? ' selected' : ''}>${t}</option>`).join('')}</select></label>`).join('')}</div></fieldset>
    ${s.keep.length ? `<p class="small soft">This is a public mortgage file, so only first-lien, conventional home purchase loans for a main home are compared.</p>` : ''}
    <div class="row"><button class="main" id="go"${many || tooMany || !outcomes.length || !groups.length ? ' disabled' : ''}>Run the check</button></div>`;
  box.hidden = false;
  $('s-dec').onchange = e => { s.decision = +e.target.value; s.approved = []; s.denied = []; drawSetup(); };
  $('s-grp').onchange = e => { s.group = +e.target.value; s.reference = HMDA.reference[s.head[s.group]?.toLowerCase()]; drawSetup(); };
  if ($('s-ref')) $('s-ref').onchange = e => { s.reference = e.target.value; };
  box.querySelectorAll('[data-out]').forEach(c => { c.onchange = () => {
    const w = c.dataset.out, o = w === 'approved' ? 'denied' : 'approved';
    s[w] = s[w].filter(v => v !== c.value); if (c.checked) { s[w].push(c.value); s[o] = s[o].filter(v => v !== c.value); }
    box.querySelectorAll('[data-out]').forEach(x => { x.checked = s[x.dataset.out].includes(x.value); });
  }; });
  box.querySelectorAll('[data-f]').forEach(c => { c.onchange = () => { const i = +c.dataset.f; s.factors = s.factors.filter(f => f.col !== i); if (c.value) s.factors.push({ col: i, rule: c.value }); }; });
  $('go').onclick = () => { if (!s.approved.length || !s.denied.length) return say('Tick at least one value for approved and one for denied.', true); box.hidden = true; check(); };
};

const WORD = {
  review: g => `<span class="bad">Needs review.</span> ${pts(g.left)} of the gap isn’t explained by the files (likely ${(100 * g.lo).toFixed(1)} to ${(100 * g.hi).toFixed(1)}).`,
  explained: g => `<span class="good">Explained by the files.</span> The gap is ${pts(g.raw)}, and what’s left once files are compared like for like could be chance.`,
  clear: () => '<span class="good">No clear gap.</span> Any difference is small enough to be chance.',
  ahead: g => `<span class="good">Approved more often</span> than similar files in the comparison group, by ${pts(g.left)}.`,
  few: g => `<span class="soft">Too few files to say.</span> This needs ${30} files, with 5 approved and 5 denied.`,
};
const strip = (g, lo) => {
  const x = v => 1.5 + 97 * (v - lo) / (1 - lo), bar = g.expected === undefined ? '' : `<rect x="${Math.min(x(g.rate), x(g.expected))}%" y="25" width="${Math.abs(x(g.expected) - x(g.rate))}%" height="6" fill="${g.call === 'review' ? 'var(--red)' : 'var(--line)'}"/>`;
  const a = x(g.rate), b = g.expected === undefined ? null : x(g.expected), close = b !== null && Math.abs(a - b) < (innerWidth < 640 ? 17 : 9);
  const anchor = v => v > 92 ? 'end' : v < 6 ? 'start' : 'middle';
  return `<svg role="img" aria-label="${esc(g.name)}: approved ${pct(g.rate, 1)}${b === null ? '' : `, expected ${pct(g.expected, 1)}`}"><line x1="1.5%" x2="98.5%" y1="28" y2="28" stroke="var(--line)" stroke-width="1.5"/>${bar}
    ${b === null ? '' : `<circle cx="${b}%" cy="28" r="7" fill="var(--sheet)" stroke="var(--ink)" stroke-width="2.5"/><text x="${b}%" y="${close ? 54 : 13}" text-anchor="${anchor(b)}">${pct(g.expected, 1)}</text>`}
    <circle cx="${a}%" cy="28" r="7.5" fill="var(--ink)"/><text x="${a}%" y="13" text-anchor="${anchor(a)}" font-weight="600">${pct(g.rate, 1)}</text></svg>`;
};

const check = async () => {
  say('Comparing files…');
  try { result = await ask('run', { setup }); } catch (e) { $('result').innerHTML = ''; return failed(e); }
  say('');
  const r = result, flagged = r.groups.filter(g => g.call === 'review').sort((a, b) => b.left - a.left), ref = r.reference.name;
  const tested = r.groups.filter(g => g.call !== 'few');
  const head = flagged.length ? `${list(flagged.map(g => g.name))} applicants were approved less often than similar ${ref} applicants`
    : tested.length ? 'No unexplained gap showed up' : 'There aren’t enough files to compare';
  const lo = Math.max(0, Math.floor((Math.min(...[r.reference, ...tested].flatMap(g => [g.rate, g.expected ?? 1])) - 0.03) * 20) / 20);
  const names = setup.factors.map(f => label(setup.head[f.col]).replace(/, [%$].*$/, '').toLowerCase());
  const hasScore = setup.factors.some(f => /score|fico/i.test(setup.head[f.col]));
  const l = r.left, dropped = [[l.unlike, 'a different kind of loan'], [l.undecided, 'no approve or deny decision'], [l.group, 'no group recorded'], [l.incomplete, 'a missing number'], [r.total - r.used - l.unlike - l.undecided - l.group - l.incomplete, 'a group too small to test']].filter(d => d[0]);
  $('result').innerHTML = `<section aria-labelledby="h-gap"><h2 id="h-gap">${esc(head)}</h2>
    <p>${num(r.reference.n)} ${esc(ref)} applicants were approved ${pct(r.reference.rate, 1)} of the time. For each other group, the check works out the approval rate they’d have if the same files were treated like ${esc(ref)} files.${hasScore ? '' : ' <b>There’s no credit score in this data, so it can’t rule out that credit explains the rest.</b>'}</p>
    <div class="key"><span><i></i>Approved</span><span><i class="e"></i>Expected from their files</span><span><i class="b"></i>Unexplained gap</span></div>
    <div class="groups">${r.groups.map(g => `<div class="g"><div><h3>${esc(g.name)}</h3><p class="soft small">${num(g.n)} files, ${num(g.n - g.ok)} denied</p></div>${strip(g, Math.min(lo, g.rate))}<p style="grid-column:1/-1">${WORD[g.call](g)}${g.call !== 'few' && g.ratio < 0.8 ? ` They were approved at ${pct(g.ratio)} of the ${esc(ref)} rate, under the 80% rule of thumb.` : ''}</p></div>`).join('')}</div>
    <p class="small soft">Compared on ${names.length ? esc(list(names)) : 'nothing but the decision, so every gap looks unexplained'}. ${dropped.length ? `Left out ${num(r.total - r.used)} of ${num(r.total)} rows: ${list(dropped.map(([n, w]) => `${num(n)} with ${w}`))}.` : ''}</p></section>
    <section id="pairs" aria-labelledby="h-pair"></section>
    <section aria-labelledby="h-lim"><h2 id="h-lim">What this can’t tell you</h2><ul>
    ${hasScore ? '' : '<li><b>This file has no credit score.</b> Lenders weigh it heavily. A lender would rerun this with scores included before drawing any conclusion.</li>'}
    <li>An unexplained gap is a reason to read files. It doesn’t prove anyone was treated unfairly, and no gap doesn’t prove everyone was treated fairly.</li>
    <li>In the U.S., the main federal lending rule (Regulation B) stopped covering unequal results on their own in July 2026. Treating similar applicants differently is still illegal, and housing law and many state laws still look at results. This isn’t legal advice.</li></ul>
    <div class="noprint"><button id="print">Print or save as PDF</button></div></section>`;
  $('print').onclick = () => print();
  const start = flagged[0] || tested.toSorted((a, b) => b.left - a.left)[0];
  if (start && setup.factors.length) showPairs(start.name); else $('pairs').hidden = true;
};

const showPairs = async name => {
  try { pairSet = { name, ...await ask('pairs', { group: name }) }; } catch (e) { return failed(e); }
  at = 0; drawPairs();
};
const drawPairs = () => {
  const p = pairSet, ref = result.reference.name, box = $('pairs'), row = p.list[at];
  const pick = `<label>Group<select id="p-grp">${result.groups.filter(g => g.n > g.ok).map(g => `<option${g.name === p.name ? ' selected' : ''}>${esc(g.name)}</option>`).join('')}</select></label>`;
  const show = (f, x) => f.rule === 'same' ? esc(x) : num(x);
  const card = (r, stamp, cls, other) => `<div class="folder" data-tab="Row ${r.row}"><div class="stamp ${cls}">${stamp}</div><p class="small">${esc(r.group)}</p><dl>${setup.factors.map((f, j) => {
    const weak = other && (f.rule === 'higher' ? r.x[j] < other.x[j] : f.rule === 'lower' && r.x[j] > other.x[j]);
    return `<div${weak ? ' class="weaker"' : ''}><dt>${esc(label(setup.head[f.col]))}</dt><dd>${show(f, r.x[j])}${weak ? ' (weaker)' : ''}</dd></div>`; }).join('')}</dl></div>`;
  box.innerHTML = `<h2 id="h-pair">Files to read side by side</h2>
    ${row ? `<p>${num(p.total)} of ${num(p.denied)} denied ${esc(p.name)} applicants have a close match: a ${esc(ref)} applicant who was approved with a file that was no stronger on anything here. Read these first and look for what isn’t in the data.</p>
    <p class="soft small">Some pairs turn up at any lender. ${pct(p.refShare)} of denied ${esc(ref)} applicants have a match like this too, so a pair is a question to ask.</p>` : `<p>No denied ${esc(p.name)} applicant has a close enough match who was approved.</p>`}
    <div class="row noprint">${pick}${row ? `<button id="prev"${at ? '' : ' disabled'}>Previous</button><button id="next"${at < p.list.length - 1 ? '' : ' disabled'}>Next</button><button id="save">Download the list</button>` : ''}</div>
    ${row ? `<p class="small" aria-live="polite">Pair ${num(at + 1)} of ${num(p.list.length)}${p.total > p.list.length ? ' shown' : ''}. ${row.count > 1 ? `${num(row.count)} approved files were no stronger than this one.` : 'This is the only close match.'}</p>
    <div class="desk">${card(row.denied, 'Denied', 'bad')}${card(row.approved, 'Approved', 'good', row.denied)}</div>` : ''}`;
  $('p-grp').onchange = e => showPairs(e.target.value);
  if (!row) return;
  const go = d => { at += d; drawPairs(); const b = $(d > 0 ? 'next' : 'prev'); (b.disabled ? $(d > 0 ? 'prev' : 'next') : b).focus(); };
  $('prev').onclick = () => go(-1); $('next').onclick = () => go(1); $('save').onclick = save;
};

// The list keeps every column of the original file, so a reviewer can find the applications.
const save = () => {
  const lines = []; eachLine(text, l => lines.push(l));
  const q = v => { const s = /^[=+\-@\t]/.test(v) && !Number.isFinite(toNumber(v)) ? "'" + v : v; return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const out = [['pair', 'file', 'row', ...setup.head].map(q).join(',')];
  pairSet.list.forEach((p, i) => { for (const [w, r] of [['denied', p.denied], ['approved', p.approved]]) out.push([String(i + 1), w, String(r.row), ...splitLine(lines[r.row - 1], setup.delim)].map(q).join(',')); });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([out.join('\n')], { type: 'text/csv' })); a.download = 'files-to-review.csv'; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};

example('mortgage');
