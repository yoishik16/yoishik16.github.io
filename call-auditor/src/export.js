// What leaves the app: a findings spreadsheet and setup instructions for the agent.
const WORDS = { pass: 'Followed', fail: 'Broken', unsure: 'Needs a look', skip: 'Did not come up' };
// A cell that starts with = + - or @ would run as a formula when the file is opened in Excel.
const cell = v => { const s = String(v ?? ''), safe = /^[=+\-@\t]/.test(s) ? `'${s}` : s; return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe; };

export function findingsCsv(calls, audits, rules) {
  const rows = [['Call', 'Rule', 'Critical', 'Result', 'Decided by', 'Reason', 'Line numbers', 'Lines']];
  calls.forEach((call, n) => {
    for (const f of audits[n].findings) {
      const rule = rules.find(r => r.id === f.rule);
      rows.push([call.id, rule.name, rule.critical ? 'yes' : 'no', WORDS[f.verdict], f.reviewed ? 'reviewer' : 'checker', f.why,
        f.lines.map(i => i + 1).join(' '), f.lines.map(i => `${call.turns[i].who}: ${call.turns[i].text}`).join(' | ')]);
    }
  });
  return '\uFEFF' + rows.map(r => r.map(cell).join(',')).join('\r\n');
}
export function instructions(fixes) {
  return ['Follow these rules on every call:', ...fixes.map((f, i) => `${i + 1}. ${f.rule.fix || f.rule.name + '.'}`)].join('\n');
}
