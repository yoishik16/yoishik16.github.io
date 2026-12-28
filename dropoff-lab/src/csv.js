// CSV reading that only keeps the columns it is asked for, so multi-million row files fit in a browser.

export const splitLine = (line, d) => {
  if (!line.includes('"')) return line.split(d);
  const out = [];
  let cell = '', quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (line[i + 1] === '"') { cell += '"'; i++; }
      else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === d) { out.push(cell); cell = ''; }
    else cell += c;
  }
  out.push(cell);
  return out;
};

// Calls fn(line, start, end) for each record. A line break inside quotes does not end the record.
export const eachLine = (text, fn, limit = Infinity) => {
  let at = text.charCodeAt(0) === 0xfeff ? 1 : 0, n = 0;
  const anyQuotes = text.includes('"');
  while (at < text.length && n < limit) {
    let end = text.indexOf('\n', at);
    if (end < 0) end = text.length;
    if (anyQuotes) {
      let quotes = 0, from = at;
      for (;;) {
        for (let q = text.indexOf('"', from); q >= 0 && q < end; q = text.indexOf('"', q + 1)) quotes++;
        if (quotes % 2 === 0 || end === text.length) break;
        from = end + 1;
        end = text.indexOf('\n', from);
        if (end < 0) end = text.length;
      }
    }
    const stop = text.charCodeAt(end - 1) === 13 ? end - 1 : end, line = text.slice(at, stop);
    if (line.trim()) { fn(line, at, stop); n++; }
    at = end + 1;
  }
};

export const peek = text => {
  const lines = [];
  eachLine(text, l => lines.push(l), 201);
  if (lines.length < 2) throw new Error('This file needs a header row and at least one row of data.');
  const delim = [',', ';', '\t', '|'].map(d => [splitLine(lines[0], d).length, d]).sort((a, b) => b[0] - a[0])[0][1];
  const head = splitLine(lines[0], delim).map(h => h.trim());
  if (head.length < 2) throw new Error('Only one column was found. Save the file as CSV and try again.');
  return { delim, head, rows: lines.slice(1).map(l => splitLine(l, delim)) };
};

const norm = s => s.toLowerCase().replace(/[^a-z0-9]/g, '');
const find = (head, names) => {
  const h = head.map(norm);
  for (const n of names) { const i = h.indexOf(n); if (i >= 0) return i; }
  for (const n of names) { const i = h.findIndex(x => x.includes(n)); if (i >= 0) return i; }
  return -1;
};

export const guessEvents = ({ head }) => ({
  user: find(head, ['visitorid', 'userpseudoid', 'userid', 'distinctid', 'anonymousid', 'customerid', 'clientid', 'personid', 'user', 'visitor', 'customer', 'session']),
  event: find(head, ['eventname', 'event', 'eventtype', 'action', 'activity', 'step', 'page']),
  time: find(head, ['eventtimestamp', 'timestamp', 'eventtime', 'time', 'createdat', 'datetime', 'date']),
});

export const guessTest = ({ head, rows }) => {
  const values = head.map((_, i) => rows.map(r => (r[i] ?? '').trim()).filter(Boolean));
  const numeric = values.map(v => v.length > 0 && v.every(x => Number.isFinite(+x)));
  let group = find(head, ['variant', 'segment', 'experimentgroup', 'testgroup', 'group', 'version', 'arm', 'treatment', 'bucket']);
  const text = i => i >= 0 && !numeric[i] && new Set(values[i]).size <= 8;
  if (head.filter(h => norm(h) === 'segment').length) group = head.findIndex(h => norm(h) === 'segment');
  if (!text(group)) { const t = head.findIndex((_, i) => text(i) && new Set(values[i]).size > 1); if (t >= 0) group = t; }
  return { group, numeric };
};
