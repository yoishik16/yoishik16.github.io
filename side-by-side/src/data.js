// Turns a loan file into the columns the checks need.
import { eachLine, splitLine, peek } from './csv.js';

const norm = s => s.toLowerCase().replace(/[^a-z0-9]/g, '');
const EMPTY = new Set(['', 'na', 'n/a', 'null', 'nan', 'exempt', '1111', '8888', 'none']);
export const blank = v => EMPTY.has(String(v ?? '').trim().toLowerCase());

// Reads 45, "$45,000", "80%" and the debt-to-income bands in mortgage files ("20%-<30%", ">60%").
export const toNumber = v => {
  if (blank(v)) return NaN;
  const s = String(v).replace(/[$,\s]/g, '');
  if (/^-?\d*\.?\d+(e[+-]?\d+)?%?$/i.test(s)) return parseFloat(s);
  const n = (s.match(/\d+(\.\d+)?/g) || []).map(Number);
  if (/^<\d/.test(s) && n.length === 1) return n[0] - 5;
  if (/^>\d/.test(s) && n.length === 1) return n[0] + 5;
  if (/^\d.*-<?\d/.test(s) && n.length === 2) return (n[0] + n[1]) / 2;
  return NaN;
};

const RULES = [ // what makes a file stronger; the first match wins
  [/^(id|.*id|.*number|date.*|.*date|.*zip.*|.*name)$/, null],
  [/(dti|debttoincome|loantovalue|ltv|delinq|utili[sz]ation|bankrupt|latepay|inquir)/, 'lower'],
  [/(fico|creditscore|score|income|salary|employ|tenure|history)/, 'higher'],
  [/(loanamount|amount|principal|term|price|value)/, 'similar'],
];
const ruleFor = h => { const r = RULES.find(([re]) => re.test(norm(h))); return r ? r[1] : undefined; };

export const HMDA = {
  decision: 'action_taken', approved: ['1', '2'], denied: ['3'],
  groups: ['derived_race', 'derived_ethnicity', 'derived_sex', 'applicant_age'],
  reference: { derived_race: 'White', derived_ethnicity: 'Not Hispanic or Latino', derived_sex: 'Male', applicant_age: '35-44' },
  factors: { income: 'higher', debt_to_income_ratio: 'lower', loan_to_value_ratio: 'lower', combined_loan_to_value_ratio: 'lower', loan_amount: 'similar', lender: 'same', lei: 'same' },
  // Like with like: first-lien, conventional home purchase loans for a one-unit main residence.
  keep: { loan_purpose: '1', occupancy_type: '1', lien_status: '1', loan_type: '1', total_units: '1', reverse_mortgage: '2', business_or_commercial_purpose: '2' },
};
const UNKNOWN = /not available|free form|not provided|not applicable|unknown|^joint$|declined to/i;
export const known = v => !blank(v) && !UNKNOWN.test(v);

// A first guess at what each column is. The person can change all of it.
export const guess = text => {
  const { head, rows, delim } = peek(text), lower = head.map(h => h.toLowerCase());
  const values = head.map((_, i) => rows.map(r => (r[i] ?? '').trim()).filter(v => !blank(v)));
  const numeric = values.map(v => v.length > 0 && v.filter(x => Number.isFinite(toNumber(x))).length > v.length * 0.95);
  if (lower.includes('action_taken') && lower.some(h => h.startsWith('derived_'))) {
    const at = n => lower.indexOf(n);
    const factors = Object.entries(HMDA.factors).filter(([n]) => at(n) >= 0 && !(n === 'loan_to_value_ratio' && at('combined_loan_to_value_ratio') >= 0))
      .map(([n, rule]) => ({ col: at(n), rule }));
    const group = HMDA.groups.map(at).find(i => i >= 0);
    return { kind: 'hmda', head, delim, numeric, decision: at('action_taken'), approved: HMDA.approved, denied: HMDA.denied, group, reference: HMDA.reference[lower[group]], factors,
      keep: Object.entries(HMDA.keep).filter(([n]) => at(n) >= 0).map(([n, value]) => ({ col: at(n), value })) };
  }
  const find = (names, test) => {
    for (const n of names) { const i = head.findIndex((h, j) => norm(h).includes(n) && (!test || test(j))); if (i >= 0) return i; }
    return -1;
  };
  const few = i => new Set(values[i]).size <= 12;
  const decision = find(['decision', 'approved', 'actiontaken', 'outcome', 'status', 'result', 'action', 'denied'], few);
  const group = find(['race', 'ethnic', 'sex', 'gender', 'agegroup', 'ageband', 'marital', 'group'], few);
  const options = decision < 0 ? [] : [...new Set(values[decision])];
  const yes = options.filter(v => /^(1|y|yes|true|approv|accept|originat|fund|grant)/i.test(v));
  const no = options.filter(v => /^(0|n|no|false|den|declin|reject|refus)/i.test(v));
  const flip = decision >= 0 && norm(head[decision]).startsWith('den');
  const factors = head.map((h, col) => ({ col, rule: ruleFor(h) }))
    .filter(f => f.rule && numeric[f.col] && f.col !== decision && f.col !== group);
  return { kind: 'own', head, delim, numeric, decision, approved: flip ? no : yes, denied: flip ? yes : no, group, reference: undefined, factors, keep: [] };
};

// Every value in a column with its count, biggest first.
export const tally = (text, delim, col) => {
  const n = new Map(); let first = true;
  eachLine(text, l => { if (first) { first = false; return; } const v = (splitLine(l, delim)[col] ?? '').trim(); n.set(v, (n.get(v) || 0) + 1); });
  return [...n].sort((a, b) => b[1] - a[1]);
};

// Returns the files that can be compared, and counts everything it left out and why.
export const load = (text, setup) => {
  const { delim, decision, group, factors, approved, denied, keep = [] } = setup;
  const yes = new Set(approved), no = new Set(denied), out = [];
  const left = { undecided: 0, unlike: 0, group: 0, incomplete: 0 };
  let line = 0, total = 0;
  eachLine(text, l => {
    if (++line === 1) return;
    total++;
    const c = splitLine(l, delim), at = i => (c[i] ?? '').trim();
    if (keep.some(k => at(k.col) !== k.value)) { left.unlike++; return; }
    const d = at(decision);
    if (!yes.has(d) && !no.has(d)) { left.undecided++; return; }
    if (!known(at(group))) { left.group++; return; }
    const x = factors.map(f => f.rule === 'same' ? (blank(at(f.col)) ? null : at(f.col)) : toNumber(at(f.col)));
    if (x.some(v => v === null || Number.isNaN(v))) { left.incomplete++; return; }
    out.push({ row: line, ok: yes.has(d) ? 1 : 0, group: at(group), x });
  });
  return { files: out, left, total };
};
