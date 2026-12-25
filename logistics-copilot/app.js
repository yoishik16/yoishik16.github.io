import { Toolbox, WALKTHROUGHS, claudeBackend, grade, serverBackend, walkthroughBackend } from "./copilot.js";

const $ = (id) => document.getElementById(id);
const words = (s) => String(s ?? "").replaceAll("_", " ");

// Build elements with text, never markup: names and notes come from data.
function el(tag, props = {}, ...children) {
  const { data = {}, ...rest } = props;
  const node = Object.assign(document.createElement(tag), rest);
  Object.assign(node.dataset, data);
  node.append(...children);
  return node;
}
function svg(tag, attrs, ...children) {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  node.append(...children);
  return node;
}

const SLOW = 1.3;
const CAUSES = { hub_dwell: "Held at hub", linehaul: "Slow linehaul", weather: "Weather", misroute: "Misrouted", last_mile: "Last mile" };
let toolbox, backend, scripted;

// ---------- Map ----------
const WIDE = { YVR: [60, 260], YYC: [215, 260], YEG: [365, 110], YWG: [540, 260], YYZ: [700, 260], YOW: [790, 165], YUL: [880, 260], YHZ: [965, 165] };
const TALL = { YVR: [90, 40], YYC: [90, 150], YEG: [200, 260], YWG: [90, 370], YYZ: [90, 490], YOW: [175, 575], YUL: [90, 660], YHZ: [90, 770] };
const BENDS_WIDE = { "YEG-YWG": [390, 110] };
const BENDS_TALL = {};
const LINE = { "Boreal Linehaul": "var(--blue)", "Shield Freight": "var(--green)", "Harbour Road": "var(--amber)" };

function drawMap() {
  const tall = $("map").clientWidth < 560;
  const at = tall ? TALL : WIDE;
  const bends = tall ? BENDS_TALL : BENDS_WIDE;
  $("map").setAttribute("class", tall ? "" : "wide");
  $("map").setAttribute("viewBox", tall ? "0 0 340 810" : "0 50 1030 300");
  const parts = [];
  const lanes = toolbox.run("lane_health").lane_health;
  for (const [a, b, carrier] of toolbox.data.tables.lanes) {
    if (a > b) continue; // both directions share one line
    const pair = lanes.filter((l) => (l.from_hub === a && l.to_hub === b) || (l.from_hub === b && l.to_hub === a));
    const bend = bends[`${a}-${b}`];
    const points = [at[a], ...(bend ? [bend] : []), at[b]].map((p) => p.join()).join(" ");
    parts.push(svg("polyline", { points, fill: "none", stroke: LINE[carrier], "stroke-width": 11, "stroke-linejoin": "round" }));
    const pace = Math.max(...pair.map((l) => l.pace_vs_standard));
    if (pace >= SLOW) {
      parts.push(svg("polyline", { points, fill: "none", stroke: "var(--red)", "stroke-width": 11, "stroke-dasharray": "14 8" }));
      const [x, y] = [(at[a][0] + at[b][0]) / 2, (at[a][1] + at[b][1]) / 2];
      parts.push(svg("text", { x: x + 18, y: tall ? y + 5 : y + 22, style: "fill:var(--red);font-weight:800" }, `${pace.toFixed(1)}x time`));
    }
  }
  const labels = tall
    ? [["Boreal Linehaul", 108, 100], ["Shield Freight", 108, 436], ["Harbour Road", 160, 645]]
    : [["Boreal Linehaul", 68, 218], ["Shield Freight", 305, 242], ["Harbour Road", 728, 336]];
  for (const [name, x, y] of labels) parts.push(svg("text", { x, y, class: "carrier" }, name));
  for (const h of toolbox.run("hub_health").hub_health) {
    const [x, y] = at[h.hub];
    const slow = h.pace_vs_standard >= SLOW;
    const r = 15 + Math.sqrt(h.waiting_now) * 2.4;
    const g = svg("g", { class: "hub", role: "button", tabindex: 0, "aria-label": `${h.city}: ${h.waiting_now} parcels waiting, ${h.pace_vs_standard} times standard dwell` },
      svg("circle", { cx: x, cy: y, r, fill: "var(--bg)", stroke: slow ? "var(--red)" : "var(--ink)", "stroke-width": 6 }),
      svg("text", { x, y: y + 5, "text-anchor": "middle", style: "font-weight:800" }, h.waiting_now));
    const above = !tall && (h.hub === "YEG" || h.hub === "YOW" || h.hub === "YHZ");
    g.append(svg("text", tall ? { x: x + r + 10, y: y + 5 } : { x, y: above ? y - r - 10 : y + r + 22, "text-anchor": "middle" }, h.city));
    if (slow) g.append(svg("text", tall ? { x: x + r + 10, y: y + 24, style: "fill:var(--red)" } : { x, y: y + r + 44, "text-anchor": "middle", style: "fill:var(--red);font-weight:800" }, `${h.pace_vs_standard.toFixed(1)}x dwell time`));
    const pick = () => { $("f-hub").value = h.hub; $("f-status").value = "late"; drawList(); $("list").scrollIntoView({ behavior: "smooth" }); };
    g.addEventListener("click", pick);
    g.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(); } });
    parts.push(g);
  }
  $("map").replaceChildren(...parts);
}

function drawHeadline() {
  const { overview_status: status } = toolbox.run("network_overview");
  const n = Object.fromEntries(status.map((s) => [s.status, s.shipments]));
  const open = status.reduce((sum, s) => sum + s.shipments, 0);
  $("as-of").textContent = `${status[0].as_of}`;
  $("headline").textContent = `${n.overdue + n.predicted_late} of ${open} open shipments are late or predicted to be. ${n.overdue} have already missed their promise.`;
}

// ---------- Shipment list and detail ----------
const idButton = (id) => el("button", { className: "id", type: "button", onclick: () => showDetail(id) }, id);

function drawList() {
  const args = { status: $("f-status").value, limit: 25 };
  if ($("f-customer").value) args.customer = $("f-customer").value;
  if ($("f-hub").value) args.waiting_at = $("f-hub").value;
  const rows = toolbox.run("find_shipments", args).find_shipments;
  const total = rows[0]?.total_matching ?? 0;
  $("count").textContent = total ? `${total} match${total > rows.length ? `, showing the worst ${rows.length}` : ""}.` : "No shipments match. Try another filter.";
  const cell = (label, className, ...content) => el("td", { className, data: { l: label } }, ...content);
  $("rows").replaceChildren(...rows.map((r) => el("tr", {},
    cell("Shipment", "", el("span", {}, idButton(r.shipment_id))),
    cell("Customer", "", el("span", {}, r.customer)),
    cell("Route", "", el("span", {}, `${r.origin} to ${r.destination}, ${r.service}`)),
    cell("Status", r.status === "overdue" ? "bad" : "", el("span", {}, words(r.status))),
    cell("Against promise", r.hours_vs_promise > 0 ? "bad" : "", el("span", {}, `${Math.abs(r.hours_vs_promise)} h ${r.hours_vs_promise > 0 ? "late" : "early"}`)),
    cell("Main cause", "", el("span", {}, r.cause ? `${CAUSES[r.cause]}, ${r.cause_place}` : "None")))));
}

function showDetail(id) {
  let r;
  try { r = toolbox.run("get_shipment", { shipment_id: id }); } catch { return; }
  const s = r.shipment_summary[0];
  const longest = Math.max(...r.shipment_timeline.flatMap((t) => [t.hours, t.standard_h]));
  const names = { hub_dwell: "At", linehaul: "Road", last_mile: "Delivery from" };
  $("detail").replaceChildren(
    el("h2", { id: "detail-title" }, `${id}: ${words(s.status)}`),
    el("p", {}, `${s.customer}, ${s.service}, ${s.origin} to ${s.destination}. Promised ${s.promised_at}, ${s.delivered_at ? `delivered ${s.delivered_at}` : `projected ${s.projected_delivery}`}.`),
    el("p", { className: "small" }, "Bars show hours per step. The black mark is the standard time, faded bars are estimates for steps that have not started."),
    ...r.shipment_timeline.map((t) => {
      const bar = el("i", { className: `${t.over_standard_h > t.standard_h * 0.3 ? "over" : ""} ${t.state === "future" ? "future" : ""}` });
      bar.style.width = `${(t.hours / longest) * 100}%`;
      const mark = el("b"); mark.style.left = `${(t.standard_h / longest) * 100}%`;
      return el("div", { className: "step" },
        el("span", {}, `${names[t.kind]} ${t.place}${t.carrier ? `, ${t.carrier}` : ""}`),
        el("span", {}, `${t.hours} h${t.state === "current" ? " (now)" : ""}`),
        el("div", { className: "track" }, bar, mark));
    }),
    ...(r.shipment_notes.length ? [el("h3", {}, "Notes"), ...r.shipment_notes.map((n) => el("p", {}, `${n.ts}, ${n.hub}, ${n.code.toLowerCase()}: ${n.note}`))] : []),
    el("button", { type: "button", onclick: () => $("detail").close() }, "Close"));
  if (!$("detail").open) $("detail").showModal();
}

// ---------- Copilot ----------
function withLinks(text) {
  return text.replaceAll("**", "").split(/(NL-\d{5})/).map((part) => (/^NL-\d{5}$/.test(part) ? idButton(part) : part));
}

function describe({ name, input }) {
  const args = Object.entries(input).filter(([k]) => k !== "message").map(([k, v]) => `${words(k)} ${v}`).join(", ");
  return words(name) + (args ? `: ${args}` : "");
}

let busy = false;
async function ask(question) {
  if (busy || !question.trim()) return;
  busy = true;
  $("send").disabled = true;
  const status = el("p", { className: "small" }, "Working");
  $("log").append(el("p", { className: "q" }, question), status);
  const scroll = () => { $("log").scrollTop = $("log").scrollHeight; };
  scroll();
  try {
    await backend.ask(question, (event) => {
      if (event.type === "tool") {
        status.before(el("details", {}, el("summary", {}, `${event.error ? "Failed: " : ""}${describe(event)}`), el("pre", {}, JSON.stringify(event.result, null, 1))));
      } else if (event.type === "answer") {
        status.before(el("p", { className: "a" }, ...withLinks(event.text)));
      } else {
        status.before(el("p", { className: "a" }, event.reason));
      }
      scroll();
    });
    status.textContent = scripted ? "Scripted example. The queries above ran live on this page." : "";
  } catch (error) {
    status.textContent = error?.code === "rate_limited" ? "Claude is rate limited. Wait a minute and ask again."
      : error?.code === "not_granted" ? "Permission to ask Claude was declined. The scripted examples still work." : "That did not work. Try asking again.";
    if (error?.code === "not_granted") useScripted();
  } finally {
    busy = false;
    $("send").disabled = false;
    scroll();
  }
}

function setBackend(next, isScripted) {
  backend = next;
  scripted = isScripted;
  $("mode").textContent = `${backend.label}.`;
  $("ask").hidden = isScripted;
}
const useScripted = () => setBackend(walkthroughBackend(toolbox), true);

function drawProposal(p) {
  if (!$("queue").querySelector(".card")) $("queue").replaceChildren();
  const buttons = el("div");
  const decide = (label) => () => { p.status = label; buttons.replaceChildren(el("strong", {}, `${label}. This is a demo, so nothing was sent.`)); };
  buttons.append(
    el("button", { type: "button", className: "approve", onclick: decide("Approved") }, "Approve"),
    el("button", { type: "button", onclick: decide("Dismissed") }, "Dismiss"));
  $("queue").append(el("div", { className: "card" },
    el("h3", {}, words(p.action)), el("p", {}, ...withLinks(p.shipment_ids.join(", "))),
    el("p", {}, p.reason), ...(p.message ? [el("p", { className: "a" }, `Draft: ${p.message}`)] : []), buttons));
}

// ---------- Results ----------
function drawResults({ detector_results: d, cases }) {
  const { detector, "fixed times": fixed } = d.methods;
  const pct = (x) => `${Math.round(x * 100)}%`;
  $("detector-text").textContent = `Across ${d.networks} simulated networks with random problems, the detector caught ${pct(detector.recall)} of the open shipments that went on to miss their promise. Adding up standard times caught ${pct(fixed.recall)}. The cost is more false alarms: ${pct(1 - detector.precision)} of its flags were wrong, against ${pct(1 - fixed.precision)}.`;
  const names = { "overdue only": "Wait until overdue", "fixed times": "Standard times", detector: "Detector, recent pace" };
  $("bars").replaceChildren(...Object.entries(d.methods).map(([k, m]) => {
    const fill = el("i"); fill.style.width = pct(m.recall);
    return el("div", { className: `bar ${k === "detector" ? "best" : ""}` }, `${names[k]}: ${pct(m.recall)} caught`, fill);
  }));
  $("case-count").textContent = cases.length;
}

function offerEval(SQL, data, sample) {
  const out = el("div", { className: "small" });
  const button = el("button", { type: "button" }, "Run the test set with Claude");
  button.onclick = async () => {
    button.disabled = true;
    out.replaceChildren();
    let passed = 0;
    for (const [i, test] of data.cases.entries()) {
      button.textContent = `Running ${i + 1} of ${data.cases.length}`;
      const box = new Toolbox(SQL, data);
      let answer = "", problems;
      try {
        await claudeBackend(sample, box).ask(test.question, (e) => { if (e.type === "answer") answer = e.text; });
        problems = grade(test, answer, box.proposals);
      } catch (error) {
        if (["not_granted", "rate_limited"].includes(error?.code)) {
          out.append(el("p", {}, `Stopped after ${i} questions: ${words(error.code)}.`));
          button.textContent = "Run again"; button.disabled = false;
          return;
        }
        problems = ["no answer"];
      }
      if (!problems.length) passed++;
      out.append(el("details", {}, el("summary", {}, `${problems.length ? "Failed" : "Passed"}: ${test.question}`), el("p", { className: "a" }, problems.concat(answer).join("\n"))));
    }
    out.prepend(el("p", {}, el("strong", {}, `${passed} of ${data.cases.length} passed.`)));
    button.textContent = "Run again"; button.disabled = false;
  };
  $("eval").replaceChildren(el("p", { className: "small" }, `Sends ${data.cases.length} questions from your Claude account.`), button, out);
}

// ---------- Start ----------
async function start() {
  const [SQL, data] = await Promise.all([window.initSqlJs(), fetch("data.json").then((r) => r.json())]);
  toolbox = new Toolbox(SQL, data, drawProposal);
  for (const c of [...new Set(data.tables.shipments.map((s) => s[1]))].sort()) $("f-customer").append(el("option", { value: c }, c));
  for (const [code, city] of data.tables.hubs) $("f-hub").append(el("option", { value: code }, city));
  drawHeadline(); drawList(); drawResults(data);
  let width = 0;
  const resize = new ResizeObserver(() => { if ($("map").clientWidth !== width) { width = $("map").clientWidth; drawMap(); } });
  resize.observe($("map"));
  for (const id of ["f-status", "f-customer", "f-hub"]) $(id).addEventListener("change", drawList);
  $("examples").append(...WALKTHROUGHS.map((w) => el("button", { type: "button", onclick: () => ask(w.question) }, w.question)));
  $("ask").addEventListener("submit", (e) => { e.preventDefault(); const q = $("question").value; if (!busy) { $("question").value = ""; ask(q); } });
  useScripted();

  if (window.claude?.use) {
    const sample = await window.claude.use("sample");
    if (sample) { setBackend(claudeBackend(sample, toolbox), false); offerEval(SQL, data, sample); }
  } else if (["localhost", "127.0.0.1"].includes(location.hostname)) {
    const health = await fetch("api/health").then((r) => (r.ok ? r.json() : null)).catch(() => null);
    if (health) setBackend(serverBackend(toolbox, health.model), false);
  }
}
start().catch((error) => { console.error(error); $("headline").textContent = "The demo data did not load. Reload the page to try again."; });

window.claude?.hot?.snapshot?.(() => ({ question: $("question").value }));
window.claude?.hot?.ready?.((saved) => { if (saved?.question) $("question").value = saved.question; });
