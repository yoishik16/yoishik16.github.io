// CSV reading.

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

