// Reads pasted stops: either one address per line, or CSV with a header row.
(function (root) {
  "use strict";
  function csv(text) {
    const tab = (text.split("\n")[0].match(/\t/g) || []).length > 0, sep = tab ? "\t" : ",", rows = [];
    let row = [], cell = "", q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
      else if (c === '"' && cell.trim() === "") { q = true; cell = ""; }
      else if (c === sep) { row.push(cell); cell = ""; }
      else if (c === "\n") { row.push(cell); rows.push(row); row = []; cell = ""; }
      else if (c !== "\r") cell += c;
    }
    row.push(cell); rows.push(row);
    return rows.map((r) => r.map((c) => c.trim())).filter((r) => r.some((c) => c));
  }
  const NAMES = { address: ["address", "stop", "name", "location", "destination"], lat: ["lat", "latitude"], lng: ["lng", "lon", "long", "longitude"],
    area: ["area", "zone", "neighbourhood", "neighborhood", "cluster"], minutes: ["minutes", "service", "service minutes", "mins"],
    open: ["open", "after", "earliest", "start"], close: ["close", "before", "latest", "end", "by"], route: ["route", "route id", "day", "date"] };
  function header(row) {
    const at = {}; row.forEach((h, i) => { const k = h.toLowerCase().replace(/_/g, " ").trim();
      for (const f in NAMES) if (at[f] === undefined && NAMES[f].includes(k)) at[f] = i; });
    return at;
  }
  // "9:30", "17:00" or "5:15 pm" to seconds after midnight
  function clock(s) {
    if (!s) return null;
    const m = /^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/i.exec(s.trim()); if (!m || (!m[2] && !m[3])) return NaN;
    let h = +m[1]; const min = +(m[2] || 0);
    if (m[3]) { if (h < 1 || h > 12) return NaN; h = h % 12 + (/pm/i.test(m[3]) ? 12 : 0); }
    return h > 23 || min > 59 ? NaN : h * 3600 + min * 60;
  }
  function read(text, defaultMinutes) {
    const rows = csv(text.trim()), problems = []; if (!rows.length) return { stops: [], problems: ["Add at least three stops."] };
    let at = header(rows[0]); const has = at.address !== undefined || (at.lat !== undefined && at.lng !== undefined);
    const lines = has ? rows.slice(1).map((r, i) => [r, i + 2]) : text.trim().split("\n").map((l) => l.trim()).filter(Boolean).map((l, i) => [[l.replace(/^"|"$/g, "")], i + 1]);
    if (!has) at = { address: 0 };
    const stops = [];
    for (const [r, line] of lines) {
      const v = (f) => at[f] === undefined ? "" : r[at[f]] || "", bad = (m) => problems.push(`Line ${line}: ${m}`);
      const s = { address: v("address"), area: v("area"), lat: null, lng: null };
      if (v("lat") || v("lng")) {
        s.lat = +v("lat"); s.lng = +v("lng");
        if (!v("lat") || !v("lng") || !(Math.abs(s.lat) <= 90 && Math.abs(s.lng) <= 180)) { bad("latitude and longitude don't look right."); continue; }
      } else if (!s.address) { bad("no address or position."); continue; }
      const mins = v("minutes") === "" ? defaultMinutes : +v("minutes"); if (!(mins >= 0)) { bad(`"${v("minutes")}" isn't a number of minutes.`); continue; }
      s.service = mins * 60; s.open = clock(v("open")); s.close = clock(v("close"));
      if (Number.isNaN(s.open) || Number.isNaN(s.close)) { bad("write times like 9:30 or 5:15 pm."); continue; }
      if (s.open != null && s.close != null && s.close < s.open) { bad("it closes before it opens."); continue; }
      if (!s.address) s.address = `${s.lat}, ${s.lng}`;
      stops.push(s);
    }
    return { stops, problems };
  }
  // Past routes: a CSV with route and area columns, stops in the order driven.
  function readPast(text) {
    if (!text.trim()) return { routes: [], problem: null };
    const rows = csv(text.trim()), at = header(rows[0]);
    if (at.route === undefined || at.area === undefined) return { routes: [], problem: "Past routes need a header row with route and area columns." };
    const by = new Map(); for (const r of rows.slice(1)) { const k = r[at.route] || ""; if (!by.has(k)) by.set(k, []); by.get(k).push(r[at.area] || ""); }
    return { routes: [...by.values()], problem: null };
  }
  root.Stops = { read, readPast, clock, csv };
  if (typeof module !== "undefined") module.exports = root.Stops;
})(typeof self !== "undefined" ? self : globalThis);
