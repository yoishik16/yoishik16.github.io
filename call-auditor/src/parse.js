// Reads transcripts from the formats phone and AI-agent tools export.
const AGENT = /^(ai|agent|assistant|bot|receptionist|rep|representative|operator|virtual assistant|ai agent|ai employee|voice agent|system agent|host)\b/i;
const CALLER = /^(caller|customer|client|user|human|lead|contact|prospect|guest|patient)\b/i;

function assign(id, rows) {
  const names = [...new Set(rows.map(r => r.name.trim()))];
  let agent = names.filter(n => AGENT.test(n)), guessed = false;
  if (!agent.length) {
    const others = names.filter(n => !CALLER.test(n));
    agent = [names.some(n => CALLER.test(n)) && others.length ? others[0] : names[0]];
    guessed = !names.some(n => CALLER.test(n));
  }
  return { id, guessed, turns: rows.map(r => ({ who: agent.includes(r.name.trim()) ? 'agent' : 'caller', text: r.text.trim() })).filter(t => t.text) };
}

const LINE = /^\s*(?:[[(]?\d{1,2}:\d\d(?::\d\d)?(?:\.\d+)?[\])]?\s*[-–]?\s*)?([A-Za-z][\w .'-]{0,30}?)\s*(?:[[(]\d{1,2}:\d\d(?::\d\d)?[\])])?\s*:\s+(.*)$/;
function fromText(text, name) {
  const calls = []; let id = name, rows = [];
  const push = () => { if (rows.length) calls.push(assign(id, rows)); rows = []; };
  for (const line of text.split(/\r?\n/)) {
    const head = /^\s*(?:={3,}|-{3,}|#{1,3})\s*(.*?)\s*[=\-#]*\s*$/.exec(line);
    if (head) { push(); id = head[1] || `${name} ${calls.length + 1}`; continue; }
    if (!line.trim() || /^WEBVTT/.test(line) || /-->/.test(line) || /^\s*\d+\s*$/.test(line)) continue;
    const m = LINE.exec(line.replace(/^\s*<v ([^>]+)>/, '$1: ').replace(/<\/v>\s*$/, ''));
    if (m) rows.push({ name: m[1], text: m[2] });
    else if (rows.length) rows.at(-1).text += ' ' + line.trim();
  }
  push();
  return calls;
}

export function csvRows(text) {
  const rows = [[]]; let cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false; } else cell += c; }
    else if (c === '"') quoted = true;
    else if (c === ',') { rows.at(-1).push(cell); cell = ''; }
    else if (c === '\n') { rows.at(-1).push(cell.replace(/\r$/, '')); cell = ''; rows.push([]); }
    else cell += c;
  }
  rows.at(-1).push(cell.replace(/\r$/, ''));
  return rows.filter(r => r.some(x => x.trim()));
}
const pick = (o, names) => names.map(n => o[n]).find(v => v !== undefined && v !== null);
const WHO = ['speaker', 'role', 'who', 'name', 'from', 'participant'], TEXT = ['text', 'content', 'message', 'utterance', 'transcript', 'words'], ID = ['call_id', 'callid', 'call', 'conversation_id', 'id', 'session_id'];

function fromCsv(text, name) {
  const [head, ...rows] = csvRows(text), keys = head.map(h => h.trim().toLowerCase().replace(/\s+/g, '_'));
  if (!WHO.some(k => keys.includes(k)) || !TEXT.some(k => keys.includes(k))) throw new Error('This CSV needs a speaker column and a text column.');
  const calls = new Map();
  for (const r of rows) {
    const o = Object.fromEntries(keys.map((k, i) => [k, r[i] ?? ''])), id = String(pick(o, ID) || name);
    if (!calls.has(id)) calls.set(id, []);
    calls.get(id).push({ name: String(pick(o, WHO)), text: String(pick(o, TEXT)) });
  }
  return [...calls].map(([id, r]) => assign(id, r));
}
function fromJson(data, name) {
  const turns = v => Array.isArray(v) && v.length && typeof v[0] === 'object' && pick(v[0], WHO) !== undefined && pick(v[0], TEXT) !== undefined;
  if (turns(data)) return [assign(name, data.map(t => ({ name: String(pick(t, WHO)), text: String(pick(t, TEXT)) })).filter(t => !/^(system|tool)/i.test(t.name)))];
  if (Array.isArray(data)) return data.flatMap((d, i) => fromJson(d, String((d && pick(d, ID)) || `${name} ${i + 1}`)));
  if (data && typeof data === 'object') {
    const id = String(pick(data, ID) || name);
    for (const k of ['turns', 'messages', 'transcript', 'conversation', 'utterances', 'transcript_object', 'calls']) {
      if (Array.isArray(data[k])) return fromJson(data[k], id);
      if (typeof data[k] === 'string') return fromText(data[k], id);
    }
  }
  return [];
}

export function parse(text, filename = 'Pasted call') {
  const name = filename.replace(/\.[a-z]+$/i, ''), trimmed = text.replace(/^\uFEFF/, '').trim();
  if (!trimmed) throw new Error('There is nothing in that file.');
  let calls;
  if (/^[[{]\s*["{[\]}]/.test(trimmed)) {
    try { calls = fromJson(JSON.parse(trimmed), name); } catch { throw new Error('This looks like JSON, but it has a typo or was cut off.'); }
  } else if (/\.csv$/i.test(filename) || /^[^\n:]*\b(speaker|role)\b[^\n:]*,/i.test(trimmed)) calls = fromCsv(trimmed, name);
  else calls = fromText(trimmed, name);
  calls = calls.filter(c => c.turns.length > 1);
  if (!calls.length) throw new Error('I couldn’t find a conversation. Each line should start with who is speaking, like “Agent: Hello”.');
  const seen = {};
  for (const c of calls) { seen[c.id] = (seen[c.id] || 0) + 1; if (seen[c.id] > 1) c.id += ` (${seen[c.id]})`; }
  return calls;
}
