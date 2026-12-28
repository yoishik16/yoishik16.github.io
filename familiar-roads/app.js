"use strict";
const $ = (id) => document.getElementById(id);
const WEIGHTS = [120, 60, 30, 15, 0];           // seconds of driving one unit of surprise is worth, by slider step
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const span = (s) => { const m = Math.round(Math.abs(s) / 60); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")} min`; };
const clock = (s) => { const m = Math.round(s / 60) % 1440, h = Math.floor(m / 60); return `${h % 12 || 12}:${String(m % 60).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`; };
const say = (t) => { $("status").textContent = t; };

let day = null, plan = null, job = 0, mode = "real", failed = null;
const worker = new Worker("worker.js");
worker.onerror = () => say("The planner stopped. Reload the page and try again.");
worker.onmessage = ({ data }) => { if (data.job === job) { plan = data.route; say(failed || ""); show(); } };

/* map */
const map = L.map("map", { zoomSnap: 0.5, preferCanvas: false }).setView([43.65, -79.38], 11);
L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, opacity: 0.55, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' }).addTo(map);
map.attributionControl.setPrefix(false);
const layers = { plan: L.layerGroup().addTo(map), old: L.layerGroup() };

function draw() {
  const at = (s) => [day.lat[s], day.lng[s]], loop = (r) => day.oneWay ? r.map(at) : [...r, 0].map(at);
  layers.plan.clearLayers(); layers.old.clearLayers();
  L.polyline(loop(day.driver), { color: "#c2410c", weight: 3, dashArray: "7 6" }).addTo(layers.old);
  L.polyline(loop(plan), { color: "#123f38", weight: day.n > 45 ? 2.5 : 4 }).addTo(layers.plan);
  const many = day.n > 45;                     // numbers would overlap, so show dots and put the number in the tooltip
  plan.forEach((s, i) => (many && i ? L.circleMarker(at(s), { radius: 5, color: "#fff", weight: 1.5, fillColor: "#123f38", fillOpacity: 1 })
    : L.marker(at(s), { keyboard: false, icon: L.divIcon({ className: i ? "pin" : "pin first", html: i ? String(i) : "S", iconSize: [20, 20] }) }))
    .bindTooltip(i ? `${i}. ${esc(day.label(s))}` : "Start").addTo(layers.plan));
}
function frame() { map.invalidateSize(); map.fitBounds(L.latLngBounds(day.lat.map((a, i) => [a, day.lng[i]]).slice(mode === "real" ? 1 : 0)), { padding: [24, 24] }); }
const toggle = () => { for (const [k, id] of [["plan", "showplan"], ["old", "showold"]]) $(id).checked ? layers[k].addTo(map) : layers[k].remove(); };
$("showplan").onchange = $("showold").onchange = toggle;

/* results */
function numbers(route) {
  const T = day.T, n = day.n, s = Engine.schedule(route, T, n, day), next = new Map();
  day.driver.forEach((x, i) => next.set(x, day.driver[(i + 1) % n]));
  let same = 0; route.forEach((x, i) => { if (next.get(x) === route[(i + 1) % n]) same++; });
  return { ...s, drive: Engine.routeCost(route, T, n), same: same / n };
}
function show() {
  const a = numbers(day.driver), b = numbers(plan), saved = a.drive - b.drive, base = day.start || 0, base1 = day.hasOrder;
  $("result").hidden = false;
  $("saving").textContent = !base1 ? `${span(b.drive)} of driving` : Math.abs(saved) < 30 ? "Same driving time" : `${span(saved)} ${saved > 0 ? "less" : "more"} driving (${Math.abs(saved / a.drive * 100).toFixed(0)}%)`;
  const old = mode === "real" ? "Driver" : "Your order";
  const rows = [["Driving", span(a.drive), span(b.drive)], ["Whole route", span(a.end), span(b.end)]];
  if (day.close.some((x) => x != null)) rows.push(["Late stops", a.lateStops, b.lateStops]);
  if (b.wait > 30 || a.wait > 30) rows.push(["Waiting", span(a.wait), span(b.wait)]);
  rows.push([mode === "real" ? "Same next stop as the driver" : "Same next stop as before", "", `${Math.round(b.same * 100)}%`]);
  $("compare").innerHTML = `<thead><tr><th></th>${base1 ? `<th scope="col">${old}</th>` : ""}<th scope="col">Plan</th></tr></thead><tbody>${rows.filter((r) => base1 || r[1] !== "").map((r) => `<tr><th scope="row">${r[0]}</th>${base1 ? `<td>${r[1]}</td>` : ""}<td>${r[2]}</td></tr>`).join("")}</tbody>`;
  $("order").innerHTML = plan.map((s, i) => i === 0 ? `<li><span>S</span><div>Start</div><span>${day.start != null ? clock(base) : "0:00"}</span></li>`
    : `<li><span>${i}</span><div>${esc(day.label(s))}</div><span class="${day.close[s] != null && b.arrive[s] > day.close[s] ? "late" : ""}">${when(b.arrive[s])}</span></li>`).join("");
  $("listname").textContent = day.start != null ? "Stop order and arrival times" : "Stop order and time since leaving the station";
  phoneLinks(); draw(); toggle();
}
const when = (t) => day.start != null ? clock(day.start + t) : `${Math.floor(t / 3600)}:${String(Math.floor(t / 60) % 60).padStart(2, "0")}`;
function phoneLinks() {                        // Google Maps takes a start, an end and nine stops between them
  const p = $("phone"); p.hidden = mode === "real"; if (p.hidden) return;
  const r = day.oneWay ? plan : [...plan, 0], parts = [], q = (s) => `${day.lat[s]},${day.lng[s]}`;
  for (let i = 0; i < r.length - 1; i += 10) parts.push(r.slice(i, i + 11));
  p.innerHTML = "Drive it in Google Maps: " + parts.map((c, i) => `<a target="_blank" rel="noopener" href="https://www.google.com/maps/dir/?api=1&travelmode=driving&origin=${q(c[0])}&destination=${q(c[c.length - 1])}${c.length > 2 ? "&waypoints=" + c.slice(1, -1).map(q).join("%7C") : ""}">part ${i + 1}</a>`).join(", ");
}
function solve() {
  if (!day) return;
  const w = WEIGHTS[+$("blend").value]; job++;
  $("blend").setAttribute("aria-valuetext", ["Closest to the driver’s habits", "Close to habits", "Balanced", "Close to fastest", "Fastest on paper"][+$("blend").value]);
  say("Planning…");
  worker.postMessage({ job, T: day.T, n: day.n, lab: day.lab, habit: day.habit, weight: w, ms: day.n > 60 ? 900 : 350, day: { service: day.service, open: day.open, close: day.close } });
}
$("blend").oninput = solve;

/* real routes */
async function openReal(file) {
  say("Loading the route…"); const token = ++job;
  try {
    const r = await fetch("routes/" + file); if (!r.ok) throw 0; const d = await r.json(); if (token !== job) return;
    const n = d.lat.length;
    day = { ...d, n, T: Float64Array.from(d.times), hasOrder: true, start: null, label: (s) => `${d.area[s] || "No area code"}, ${d.packages[s]} ${d.packages[s] === 1 ? "package" : "packages"}` };
    failed = null; frame(); solve();
  } catch { say("That route didn’t load. Check your connection and pick it again."); }
}
$("route").onchange = () => openReal($("route").value);

/* your own stops */
const EXAMPLE = `address,lat,lng,area,minutes,open,close
City Hall (start),43.6534,-79.3841,,0,,
St. Lawrence Market,43.6487,-79.3715,Old Town,5,,
Distillery District,43.6503,-79.3596,Old Town,5,,
Art Gallery of Ontario,43.6536,-79.3925,Kensington,5,10:30,
Kensington Market,43.6547,-79.4005,Kensington,5,,
Casa Loma,43.6780,-79.4094,Annex,5,,
Royal Ontario Museum,43.6677,-79.3948,Annex,5,,11:00
Christie Pits,43.6646,-79.4207,Annex,5,,
Trinity Bellwoods Park,43.6473,-79.4138,West End,5,,
High Park,43.6465,-79.4637,West End,5,,
Riverdale Farm,43.6672,-79.3613,East,5,,
Evergreen Brick Works,43.6846,-79.3650,East,5,,`;
$("example").onclick = () => { $("stops").value = EXAMPLE; $("stops").focus(); };
for (const [f, t] of [["stopfile", "stops"], ["pastfile", "past"]]) $(f).onchange = async (e) => { const x = e.target.files[0]; if (x) $(t).value = await x.text(); e.target.value = ""; };

const pause = (ms) => new Promise((r) => setTimeout(r, ms));
let lastLookup = 0;
async function lookup(address) {               // OpenStreetMap allows one lookup a second; answers are kept in this browser
  const key = "place:" + address.toLowerCase().replace(/\s+/g, " ");
  try { const hit = localStorage.getItem(key); if (hit) return JSON.parse(hit); } catch {}
  await pause(Math.max(0, lastLookup + 1100 - Date.now())); lastLookup = Date.now();
  const r = await fetch("https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&q=" + encodeURIComponent(address));
  if (!r.ok) throw new Error("lookup");
  const [m] = await r.json(); if (!m) return null;
  const p = { lat: +m.lat, lng: +m.lon }; try { localStorage.setItem(key, JSON.stringify(p)); } catch {}
  return p;
}
function crowTimes(stops) {                    // fallback: straight line, 30% longer, at 25 km/h
  const R = 6371000, k = Math.PI / 180;
  return stops.map((a) => stops.map((b) => { const x = (b.lng - a.lng) * k * Math.cos((a.lat + b.lat) / 2 * k), y = (b.lat - a.lat) * k; return Math.hypot(x, y) * R * 1.3 / (25 / 3.6); }));
}
async function driveTimes(stops) {
  const r = await fetch("https://router.project-osrm.org/table/v1/driving/" + stops.map((s) => `${s.lng.toFixed(5)},${s.lat.toFixed(5)}`).join(";") + "?annotations=duration");
  if (!r.ok) throw new Error("times");
  const d = await r.json(); if (d.code !== "Ok" || !d.durations) throw new Error("times");
  return d.durations;
}
$("plan").onclick = async () => {
  const token = ++job, live = () => token === job, btn = $("plan");
  const { stops, problems } = Stops.read($("stops").value, Math.max(0, +$("mins").value || 0)), past = Stops.readPast($("past").value);
  if (past.problem) problems.push(past.problem);
  if (problems.length) return say(problems.slice(0, 4).join(" "));
  if (stops.length < 4) return say("Add a starting point and at least three stops.");
  if (stops.length > 100) return say(`That is ${stops.length - 1} stops. The limit is 99, so split it into two routes.`);
  btn.disabled = true; failed = null;
  try {
    const missing = [], need = stops.filter((s) => s.lat == null);
    for (let i = 0; i < need.length; i++) {
      say(`Finding address ${i + 1} of ${need.length}…`);
      let p; try { p = await lookup(need[i].address); } catch { if (live()) say("The address lookup isn’t answering. Try again in a minute, or add lat and lng columns."); return; }
      if (!live()) return;
      if (p) Object.assign(need[i], p); else missing.push(need[i].address);
    }
    if (missing.length) return say(`Couldn’t find: ${missing.join("; ")}. Fix the spelling, or add the city.`);
    say("Getting drive times…");
    let M; try { M = await driveTimes(stops); } catch { M = crowTimes(stops); failed = "Drive times are rough guesses from straight-line distance, because the drive time service didn’t answer."; }
    if (!live()) return;
    const cut = stops.filter((s, i) => i && (M[0][i] == null || M.every((r, j) => j === i || r[i] == null))); if (cut.length) return say(`No road found to: ${cut.map((s) => s.address).join("; ")}.`);
    const n = stops.length, T = Float64Array.from(M.flat(), (x) => x == null ? 1e6 : x), oneWay = !$("back").checked;
    if (oneWay) for (let i = 0; i < n; i++) T[i * n] = 0;
    const start = Stops.clock($("leave").value) || 0, rel = (t) => t == null ? null : t - start;
    const lat = stops.map((s) => s.lat), lng = stops.map((s) => s.lng);
    let g; if (stops.slice(1).every((s) => s.area)) { const names = ["*", ...new Set(stops.slice(1).map((s) => s.area))]; g = { names, lab: stops.map((s, i) => i ? names.indexOf(s.area) : 0) }; }
    else { g = Habits.groupByPlace(lat, lng); if (past.routes.length) failed = [failed, "Past routes weren’t used, because every stop needs an area for that."].filter(Boolean).join(" "); }
    day = { n, T, lat, lng, lab: g.lab, habit: Habits.penalties(T, n, g.names, g.lab, Habits.learn(past.routes)), oneWay, start, hasOrder: true, driver: stops.map((_, i) => i),
      service: stops.map((s, i) => i ? s.service : 0), open: stops.map((s) => rel(s.open)), close: stops.map((s) => rel(s.close)), label: (s) => stops[s].address, stops };
    frame(); solve();
  } finally { btn.disabled = false; }
};

/* downloads and tabs */
$("csv").onclick = () => {
  const s = Engine.schedule(plan, day.T, day.n, day), q = (v) => { v = String(v); if (/^[=+\-@\t]/.test(v) && isNaN(v)) v = "'" + v; return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; };
  const text = ["order,stop,area,lat,lng,arrive", ...plan.map((x, i) => [i, i ? day.label(x) : "Start", day.stops ? day.stops[x].area : day.area[x] || "", day.lat[x], day.lng[x], when(s.arrive[x])].map(q).join(","))].join("\n");
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([text], { type: "text/csv" })); a.download = "route.csv"; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};
$("print").onclick = () => print();
function pick(m) {
  mode = m; job++; day = plan = null; say(""); $("result").hidden = true; $("order").innerHTML = ""; layers.plan.clearLayers(); layers.old.clearLayers();
  for (const k of ["real", "own"]) { const on = k === m; $("tab-" + k).setAttribute("aria-selected", on); $("tab-" + k).tabIndex = on ? 0 : -1; $("pane-" + k).hidden = !on; }
  $("whose").textContent = m === "real" ? "the driver’s" : "your"; $("oldname").textContent = m === "real" ? "Driver’s order" : "Your order";
  if (m === "real") openReal($("route").value);
}
$("tab-real").onclick = () => pick("real"); $("tab-own").onclick = () => pick("own");
document.querySelector(".tabs").onkeydown = (e) => { if (/Arrow(Left|Right)/.test(e.key)) { const m = mode === "real" ? "own" : "real"; pick(m); $("tab-" + m).focus(); } };

fetch("routes/index.json").then((r) => r.json()).then((list) => {
  $("route").innerHTML = list.map((r) => `<option value="${r.file}">${r.city}, ${r.stops} stops</option>`).join("");
  $("route").value = "seattle.json"; if (mode === "real") openReal($("route").value);
}).catch(() => say("The example routes didn’t load. You can still plan your own stops."));
