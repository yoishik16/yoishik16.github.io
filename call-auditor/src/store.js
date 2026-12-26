// The rulebook is saved in this browser. Calls never are: they hold other people's private details.
import { TYPES } from './engine.js';
const KEY = 'call-auditor-rulebook';
const LISTS = ['phrases', 'like', 'unlike', 'when', 'whenLike', 'whenUnlike', 'given', 'givenLike', 'then', 'words', 'hint'];
const TEXTS = ['answer', 'where', 'fix'];

// Checks a rulebook file before using it, and keeps only the fields the checker knows.
export function readRulebook(text) {
  let data;
  try { data = JSON.parse(text); } catch { throw new Error('That file isn’t a rulebook. Use one saved from this page.'); }
  if (!Array.isArray(data) || !data.length) throw new Error('That rulebook has no rules in it.');
  const ids = new Set();
  return data.map((r, n) => {
    if (!r || typeof r.name !== 'string' || !TYPES.includes(r.type)) throw new Error(`Rule ${n + 1} is missing a name or a type.`);
    let id = String(r.id || `rule-${n + 1}`);
    while (ids.has(id)) id += '-2';
    ids.add(id);
    const rule = { id, name: r.name, type: r.type, critical: !!r.critical, on: r.on !== false };
    for (const k of LISTS) if (Array.isArray(r[k])) rule[k] = r[k].filter(x => typeof x === 'string' && x.trim());
    for (const k of TEXTS) if (typeof r[k] === 'string') rule[k] = r[k];
    if (Number.isInteger(r.within) && r.within > 0) rule.within = r.within;
    return rule;
  });
}
export function loadRules(fallback) {
  try { const kept = localStorage.getItem(KEY); return kept ? readRulebook(kept) : structuredClone(fallback); } catch { return structuredClone(fallback); }
}
export function saveRules(rules) {
  try { localStorage.setItem(KEY, JSON.stringify(rules)); return true; } catch { return false; }
}
