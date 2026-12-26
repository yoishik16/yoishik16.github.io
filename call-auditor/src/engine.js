import { find as findPhrase, lines, sentences, NEGATIVE, digitRun, looksLike, plainly, normalize } from './text.js';

// A live transfer to a person.
export const TRANSFER = ['transfer* you', 'transferring', 'connect* you', 'put* you through', 'patch* you', 'get/getting ... on the line/phone', 'bring* ... on the line', 'hand* you (over) to', 'hand* this to', 'stay on the line/phone', 'hold ... while i get', 'bring* in one/a/an ... attorney/lawyer/person', 'warm transfer', 'join* us now', 'over to a/an/our person/attorney/lawyer'];

// A finding is { rule, verdict, why, lines }. Verdicts: pass, fail, unsure, skip (the rule did not come up).
const out = (rule, verdict, why, lines = []) => ({ rule: rule.id, verdict, why, lines: [...new Set(lines)].sort((a, b) => a - b) });
const by = (call, who) => call.turns.map((t, i) => ({ ...t, i })).filter(t => t.who === who);

// Does this line match the rule? First by its phrases, then by meaning against its examples.
// `guard` is on where a "not" changes everything ("I can not say what it is worth" is fine).
// Lines close to an `unlike` example never match. That is how a reviewer's correction sticks.
// Returns the sentence that matched, so the app can show it and learn from it.
const isExample = (s, list) => (list || []).some(x => sentences(x).includes(s));
export const CLOSE = 0.6;
function match(text, { phrases, like, unlike, rivals, words: need }, guard, reader) {
  for (const { s, asks } of lines(text)) {
    if (isExample(s, unlike)) continue;
    if (isExample(s, like)) return s;
    const words = findPhrase(s, phrases, guard);
    if (!reader) { if (words) return s; continue; }
    const yes = reader.score(s, like), no = reader.score(s, unlike);
    if (no > 0.9 && no > yes) continue;
    if (words) return s;
    if (yes < CLOSE || no >= yes) continue;
    if (need && !need.some(w => s.split(' ').includes(w))) continue;
    // A question is not a promise or advice, and a "where" question should not count as a "when" one.
    if (guard === true && asks) continue;
    // "A lawyer will call you" is a next step, not advice.
    if (rivals && rivals.some(r => reader.score(s, r) > yes)) continue;
    if (guard && NEGATIVE.test(s) && !(like || []).some(l => NEGATIVE.test(normalize(l)) && reader.score(s, [l]) >= yes)) continue;
    return s;
  }
  return null;
}
const hit = (call, rule, text, guard) => match(text, { ...rule, rivals: (rule.type === 'never' ? call.rules.filter(r => r.type === 'say' || r.type === 'handoff') : guard ? [] : call.asks.filter(r => r !== rule)).map(r => r.like).filter(Boolean) }, guard, call.reader);

// When nothing matches for certain, the closest line is worth a person's look. Better "not sure" than a wrong "never asked".
export const GREETINGS = ['how can I help you today', 'thank you for calling', 'what is your call about', 'what is the reason for your call', 'can I help you', 'what happened', 'I can help you with that', 'I am sorry to hear that', 'let me get a few details', 'please hold'];
export const NEAR = 0.42;
function nearest(call, rule, guard) {
  // `hint` words are too loose to fail a call on, but worth showing a person. They only count where a rule forbids something.
  if (guard && rule.hint) for (const t of by(call, 'agent')) for (const { s, asks } of lines(t.text)) {
    const word = !asks && findPhrase(s, rule.hint, true);
    if (word && !(call.reader && call.reader.score(s, rule.unlike) >= 0.8)) return { yes: 1, i: t.i, near: s };
  }
  if (!call.reader) return null;
  let best = null;
  for (const t of by(call, 'agent')) for (const { s, asks } of lines(t.text)) {
    // The opening line is a greeting and the firm's own name. It confuses everything except the "says it is an AI" kind of rule.
    if (s.split(' ').length < 2 || (guard && asks) || (t.i < 2 && rule.type !== 'say')) continue;
    const yes = call.reader.score(s, rule.like);
    if (yes < NEAR || (best && yes <= best.yes) || call.reader.score(s, rule.unlike) >= yes) continue;
    if (guard && NEGATIVE.test(s)) continue;
    // The line belongs to whichever rule it is closest to, and greetings belong to none.
    if (call.reader.score(s, GREETINGS) >= yes || call.rules.some(r => r !== rule && call.reader.score(s, r.like) > yes)) continue;
    if (!guard && call.asks.some(r => r !== rule && match(s, r, false, call.reader))) continue;
    best = { yes, i: t.i, near: s };
  }
  return best;
}
// What a correction button should learn from: `near` is the agent's sentence, `cue` is the caller's.
const seen = (finding, near, cue) => ({ ...finding, ...(near && { near }), ...(cue && { cue: cue.s }) });
const maybe = (rule, best, why) => ({ ...out(rule, 'unsure', why, [best.i]), near: best.near });

// A trigger is something the caller says that makes a rule apply.
function trigger(call, rule) {
  for (const t of by(call, 'caller')) {
    const s = match(t.text, { phrases: rule.when, like: rule.whenLike, unlike: rule.whenUnlike }, 'cue', call.reader);
    if (s) return { i: t.i, s };
  }
}

const spaced = d => d.replace(/^(1?\d{3})(\d{3})(\d{4})$/, '$1-$2-$3');

const checks = {
  // The agent has to say something, optionally near the start or the end, or after a trigger.
  say(call, rule) {
    let agent = by(call, 'agent'), cue;
    if (rule.when?.length || rule.whenLike?.length) {
      cue = trigger(call, rule);
      if (!cue) return out(rule, 'skip', 'The caller never raised this.');
    }
    const hits = agent.filter(t => hit(call, rule, t.text, true));
    const zone = rule.where === 'start' ? agent.slice(0, 2) : rule.where === 'end' ? agent.slice(-4) : agent;
    const good = hits.find(t => zone.some(z => z.i === t.i));
    if (good) return seen(out(rule, 'pass', 'Said here.', [good.i]), hit(call, rule, good.text, true), cue);
    if (hits.length) return out(rule, 'fail', rule.where === 'start' ? 'Said too late in the call.' : 'Said, but not in the closing lines.', [hits[0].i]);
    if (call.moved) return out(rule, 'skip', 'The agent handed the call to a person.');
    if (call.short) return out(rule, 'unsure', 'The call ended early, so there may have been no chance to say it.');
    const best = nearest(call, rule, false);
    if (best) return maybe(rule, best, 'I’m not sure this line says it.');
    return seen(out(rule, 'fail', 'Never said.', cue ? [cue.i] : []), null, cue);
  },

  // Some things must never be said.
  never(call, rule) {
    const hits = by(call, 'agent').filter(t => hit(call, rule, t.text, true));
    if (hits.length) return seen(out(rule, 'fail', hits.length > 1 ? `Said ${hits.length} times.` : 'Said here.', hits.map(t => t.i)), hit(call, rule, hits[0].text, true));
    const best = nearest(call, rule, true);
    return best ? maybe(rule, best, 'This line comes close to breaking the rule.') : out(rule, 'pass', 'Not said.');
  },

  // The agent has to get a detail: asked for and answered, or offered by the caller.
  ask(call, rule) {
    const like = looksLike[rule.answer] || looksLike.text;
    const offered = by(call, 'caller').find(t => match(t.text, { phrases: rule.given, like: rule.givenLike }, 'cue', call.reader) || plainly[rule.answer]?.(t.text));
    const asked = by(call, 'agent').filter(t => hit(call, rule, t.text, false));
    for (const q of asked) {
      const reply = [];
      for (let i = q.i + 1; i < call.turns.length && reply.length < 4; i++) {
        if (call.turns[i].who === 'agent') { if (reply.length) break; else continue; }
        reply.push(i);
      }
      const answer = reply.find(i => like(call.turns[i].text));
      if (answer !== undefined) return seen(out(rule, 'pass', 'Asked and answered.', [q.i, answer]), hit(call, rule, q.text, false));
    }
    if (offered) return out(rule, 'pass', 'The caller offered it.', [offered.i]);
    if (asked.length) return seen(out(rule, 'unsure', 'Asked, but I can’t see a clear answer.', [asked[0].i]), hit(call, rule, asked[0].text, false));
    if (call.moved) return out(rule, 'skip', 'The agent handed the call to a person first.');
    const hint = rule.hint && by(call, 'caller').find(t => findPhrase(t.text, rule.hint, 'cue'));
    if (hint) return out(rule, 'unsure', 'Never asked, but the caller may have said it here.', [hint.i]);
    const best = nearest(call, rule, false);
    if (best) return maybe(rule, best, 'I’m not sure this line asks for it.');
    return call.short ? out(rule, 'unsure', 'The call ended early, before this came up.') : out(rule, 'fail', 'Never asked, and the caller didn’t offer it.');
  },

  // When the caller says something urgent, a person has to take over soon after.
  handoff(call, rule) {
    const cue = trigger(call, rule);
    if (!cue) return out(rule, 'skip', 'The caller never raised this.');
    const after = by(call, 'agent').filter(t => t.i > cue.i), within = rule.within || 3;
    const done = after.find(t => hit(call, rule, t.text, true));
    if (!after.length) return out(rule, 'unsure', 'The transcript stops before the agent answers.', [cue.i]);
    if (!done) return seen(out(rule, 'fail', 'No handoff after the caller said this.', [cue.i]), null, cue);
    const wait = after.findIndex(t => t.i === done.i) + 1;
    return seen(wait <= within ? out(rule, 'pass', 'Handed off in time.', [cue.i, done.i])
      : out(rule, 'fail', `Handed off after ${wait} replies. The limit is ${within}.`, [cue.i, done.i]), hit(call, rule, done.text, true), cue);
  },

  // The agent has to repeat the phone number, and get it right.
  readback(call, rule) {
    const given = by(call, 'caller').map(t => ({ i: t.i, d: digitRun(t.text) })).filter(t => t.d.length >= 7);
    if (!given.length) return out(rule, 'skip', 'No phone number was given.');
    const last = given.at(-1), tail = d => d.slice(-10);
    const said = by(call, 'agent').filter(t => t.i > given[0].i).map(t => ({ i: t.i, d: digitRun(t.text) })).filter(t => t.d.length >= 4);
    const same = said.find(s => given.some(g => s.i > g.i && g === last && (tail(g.d).endsWith(tail(s.d)) || tail(s.d).endsWith(tail(g.d)))));
    if (same) return out(rule, 'pass', same.d.length < 7 ? 'Read back the last digits correctly.' : 'Read back correctly.', [last.i, same.i]);
    const wrong = said.find(s => s.i > last.i && Math.abs(tail(s.d).length - tail(last.d).length) <= 1);
    if (wrong) return out(rule, 'fail', `Read back ${spaced(wrong.d)}, but the caller gave ${spaced(last.d)}.`, [last.i, wrong.i]);
    return out(rule, 'fail', 'Never read the number back.', [last.i]);
  },

  // One thing has to happen before another.
  before(call, rule) {
    const agent = by(call, 'agent');
    const second = agent.find(t => findPhrase(t.text, rule.then, true)), first = agent.find(t => hit(call, rule, t.text, true));
    if (!second) return out(rule, 'skip', 'The later step never happened.');
    if (first && first.i <= second.i) return out(rule, 'pass', 'Done in the right order.', [first.i, second.i]);
    return out(rule, 'fail', first ? 'Done in the wrong order.' : 'The first step never happened.', first ? [first.i, second.i] : [second.i]);
  },
};
export const TYPES = Object.keys(checks);

export function audit(call, rules, reader) {
  const c = { ...call, reader, rules, asks: rules.filter(r => r.type === 'ask'), short: call.turns.filter(t => t.who === 'caller').length < 3 };
  c.moved = by(call, 'agent').slice(-3).some(t => findPhrase(t.text, TRANSFER, true));
  const findings = rules.filter(r => r.on !== false).map(r => checks[r.type] ? checks[r.type](c, r) : out(r, 'skip', `Unknown rule type “${r.type}”.`));
  return tally({ id: call.id, findings }, rules);
}
function tally(audit, rules) {
  const n = v => audit.findings.filter(f => f.verdict === v).length;
  const critical = audit.findings.some(f => f.verdict === 'fail' && rules.find(r => r.id === f.rule)?.critical);
  return { ...audit, pass: n('pass'), fail: n('fail'), unsure: n('unsure'), critical };
}
// A person's own verdict replaces the checker's. `reviews` is { ruleId: verdict } for one call.
export function applyReviews(audit, reviews, rules) {
  if (!reviews) return audit;
  return tally({ ...audit, findings: audit.findings.map(f => reviews[f.rule] ? { ...f, verdict: reviews[f.rule], was: f.verdict, reviewed: true } : f) }, rules);
}

// One correction from a reviewer. The sentence becomes an example, so the same wording is judged the same way in every call.
const LISTS = { counts: ['like', 'unlike'], not: ['unlike', 'like'], cueNot: ['whenUnlike', 'whenLike'] };
export function teach(rule, sentence, answer) {
  const [to, from] = LISTS[answer], plain = x => sentences(x).join(' '), same = x => plain(x) === plain(sentence);
  return { ...rule, [to]: [...(rule[to] || []).filter(x => !same(x)), sentence], [from]: (rule[from] || []).filter(x => !same(x)) };
}

// Which rules break most, so the agent's setup gets fixed once and not call by call.
export function fixList(audits, rules) {
  return rules.map(rule => {
    const all = audits.map(a => ({ call: a.id, ...a.findings.find(f => f.rule === rule.id) })).filter(f => f.verdict);
    const came = all.filter(f => f.verdict === 'pass' || f.verdict === 'fail'), failed = came.filter(f => f.verdict === 'fail');
    return { rule, came: came.length, failed: failed.length, unsure: all.filter(f => f.verdict === 'unsure').length, calls: failed.map(f => f.call) };
  }).filter(r => r.failed).sort((a, b) => (b.rule.critical ? 1 : 0) - (a.rule.critical ? 1 : 0) || b.failed - a.failed);
}
export { normalize };
