// Turns speech into plain words so a phrase matches however it was transcribed.
const SPOKEN = { zero: 0, oh: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9 };

export function normalize(text) {
  return String(text).toLowerCase().replace(/[‘’]/g, "'")
    .replace(/\bwon't\b/g, 'will not').replace(/\bcan't\b|\bcannot\b/g, 'can not').replace(/n't\b/g, ' not')
    .replace(/'re\b/g, ' are').replace(/'ve\b/g, ' have').replace(/'ll\b/g, ' will').replace(/'m\b/g, ' am').replace(/'d\b/g, ' would')
    .replace(/\b(it|that|what|who|where|when|there|here|he|she|let)'s\b/g, '$1 is').replace(/'s?\b/g, '')
    .replace(/a\.i\./g, 'ai').replace(/(\d)[.,](\d)/g, '$1$2').replace(/%/g, ' percent ')
    .replace(/[^a-z0-9@.?!\s]/g, ' ').replace(/\s+/g, ' ').trim();
}

// Speech-to-text often drops the question mark, so the first word counts too.
const ASKS = /^(?:(?:and|so|okay|ok|great|thanks|perfect|um|uh)\s+)*(?:do|does|did|are|is|was|were|have|has|can|could|may|would|will|who|whose|what|when|where|which|why|how)\b/;
export const lines = text => (normalize(text).match(/[^.?!]+[.?!]*/g) || []).map(x => ({ s: x.replace(/[.?!]/g, ' ').trim().replace(/\s+/g, ' '), asks: /\?/.test(x) || ASKS.test(x.trim()) })).filter(x => x.s);
export const sentences = text => lines(text).map(l => l.s);

// Phrase syntax: =words means the whole sentence, a/b = either word, (word) = optional, word* = any ending, ... = up to five words between.
const cache = new Map();
export function compile(phrase) {
  if (cache.has(phrase)) return cache.get(phrase);
  if (phrase.trim().startsWith('=')) { const only = new RegExp(`^(${normalize(phrase.trim().slice(1))})$`); cache.set(phrase, only); return only; }
  let source = '', gap = '\\s+', lead = '';
  for (const raw of String(phrase).trim().split(/\s+/)) {
    if (raw === '...') { gap = '(?:\\s+\\S+){0,5}?\\s+'; continue; }
    const options = raw.replace(/^\(|\)$/g, '').split('/').map(w => {
      const stem = w.endsWith('*'), plain = normalize(stem ? w.slice(0, -1) : w).replace(/[.?!]/g, '');
      return plain && plain.replace(/\s+/g, '\\s+') + (stem ? '\\S*' : '');
    }).filter(Boolean);
    if (!options.length) continue;
    const group = `(?:${options.join('|')})`;
    if (/^\(.*\)$/.test(raw)) {
      if (source && gap === '\\s+') source += `(?:\\s+${group})?`; else lead += `(?:${group}\\s+)?`;
    } else { source += (source ? gap : '') + lead + group; gap = '\\s+'; lead = ''; }
  }
  const re = source ? new RegExp(`(?:^|\\s)(${source})(?=\\s|$)`) : /(?!)/;
  cache.set(phrase, re);
  return re;
}

export const NEGATIVE = /\b(not|never|no|nobody|none|without|neither|nor|unable)\b/;

// Finds the first phrase in a line. `guard` skips it when the words just before turn it around ("I can not say what it is worth").
export function find(text, phrases, guard = false) {
  for (const sentence of sentences(text)) for (const phrase of phrases || []) {
    const hit = compile(phrase).exec(sentence);
    if (!hit) continue;
    if (guard) {
      const before = sentence.slice(0, hit.index + 1).split(' ').slice(-7).join(' ').split(/\b(?:but|and|so)\b/).pop();
      if (NEGATIVE.test(before)) continue;
    }
    return hit[1];
  }
  return null;
}

// Digits in a line, whether typed ("555-0142") or spoken ("five five five, oh one four two").
export function digits(text) {
  const words = normalize(text).replace(/[.?!@]/g, ' ').split(/\s+/);
  let out = '', repeat = 1;
  for (const w of words) {
    if (w === 'double') { repeat = 2; continue; }
    const d = /^\d+$/.test(w) ? w : w in SPOKEN ? String(SPOKEN[w]) : '';
    out += d.repeat(repeat);
    repeat = 1;
  }
  return out;
}
// The longest run of digits said together, so a price or a date elsewhere in the line is not glued on.
export function digitRun(text) {
  const words = normalize(text).replace(/[.?!@]/g, ' ').split(/\s+/);
  let best = '', run = [], flush = () => { const d = digits(run.join(' ')); if (d.length > best.length) best = d; run = []; };
  for (const w of words) (/^\d+$/.test(w) || w in SPOKEN || w === 'double') ? run.push(w) : (['area', 'code', 'and', 'then', 'dash', 'um', 'uh'].includes(w) && run.length ? 0 : flush());
  flush();
  return best;
}

const MONTH = 'jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec';
// An order or claim number has as many digits as a phone number. Real chats showed this mix-up constantly.
const OTHER_NUMBER = /\b(order|claim|policy|case|account|tracking|reference|confirmation|invoice|member|ticket)\b(?!.*\b(phone|cell|mobile|call me)\b)/;
const LAID_OUT = /(?:^|\D)\(?\d{3}\)?[-. ]\s?\d{3}[-. ]\d{4}(?!\d)/;
// Stricter: used when nobody asked, so the words or the layout have to make it plain.
export const plainly = {
  phone: t => looksLike.phone(t) && (/\b(phone|cell|mobile|call me|reach me|call back|callback|number is)\b/.test(normalize(t)) || LAID_OUT.test(t)),
  name: t => /\b(?:my name(?: is|['’]s)|this is|name:|I['’]m|I am)\s+[A-Z][a-z]+(?:\s+[A-Z][a-z]+)?/.test(t) || (/^[A-Z][a-z]+ [A-Z][a-z]+\W*$/.test(t.trim()) && !/^(Thank|Yes|Okay|Hello|Good)/.test(t.trim())),
  email: t => looksLike.email(t),
  date: t => looksLike.date(t) && /\b(was|were|got|had|hit|bit|fell|slipped|crash\w*|wreck\w*|accident|happened|broke|ran|rear ended|died|attacked|injured|hurt)\b/.test(normalize(t)),
  zip: t => /\b[a-z]{2},?\s+\d{5}(-\d{4})?\b/i.test(String(t)),
};
export const looksLike = {
  text: t => normalize(t).replace(/[.?!]/g, '').length > 1 && !/^(what|why|sorry|huh|pardon|hello|who is this)\b.{0,25}\?/.test(normalize(t)) && !/\b(rather not|do not want to (say|give)|not comfortable|do not have (it|that|one)|do not know|not sure|no idea|none of your)\b/.test(normalize(t)),
  phone: t => { if (LAID_OUT.test(t)) return true; const n = digitRun(t).length; return n >= 7 && n <= 11 && !OTHER_NUMBER.test(normalize(t)); },
  name: t => looksLike.text(t) && /[a-z]{2}/i.test(t) && !/^\W*(no|nope|why|forget|hello|what)\b/i.test(t),
  zip: t => /\b\d{5}(-\d{4})?\b/.test(String(t)),
  email: t => /\S+@\S+\.\S+/.test(String(t)) || /\bat\b.*\bdot\b/.test(normalize(t)),
  date: t => new RegExp(`\\b(?:${MONTH})[a-z]*\\b|\\b\\d{1,2}[/-]\\d{1,2}|\\b(?:yesterday|today|tonight|last|this|monday|tuesday|wednesday|thursday|friday|saturday|sunday|ago|morning|afternoon|night|birthday|christmas|first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|eleventh|twelfth|\\w+teenth|twentieth|thirtieth)\\b|\\b\\d{1,2}(?:st|nd|rd|th)\\b|\\b(?:19|20)\\d\\d\\b`).test(String(t).toLowerCase()),
  number: t => /\d{4,}/.test(digits(t)),
};
