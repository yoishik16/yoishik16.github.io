import D from "./data.js";
import { price, toSegment } from "./model.js";

const $ = (id) => document.getElementById(id);
const usd = (x) => (x < 0 ? "−$" : "$") + Math.abs(Math.round(x)).toLocaleString("en-US");
const millions = (x) => (x < 0 ? "−$" : "$") + (Math.abs(x) / 1e6).toFixed(1) + " million";
const pct = (x) => Math.round(x * 100) + "%";
const segments = D.segments.map(toSegment);
const name = (s) => D.counties[s.county].name;

const ZONES = {
  X: ["X: outside the high-risk area", "FEMA doesn't count these homes as high risk, so mortgage lenders usually don't require flood cover."],
  AH: ["AH: shallow ponding", "A high-risk zone on paper, but floods are usually one to three feet deep. Most of these homes are in Miami-Dade and Broward."],
  A: ["A: high risk", "At least a 1% chance of flooding every year. This is where most of the claims come from."],
  V: ["V: coastal waves", "Beachfront homes that face storm waves as well as rising water."],
};
const INPUTS = [
  ["weight", "Trust in 16 years of claims", 0, 1, 0.05],
  ["loss_share", "Share of FEMA's price that pays losses", 0.3, 0.9, 0.05],
  ["discount", "Discount needed to win a customer", 0, 0.3, 0.01],
  ["capital_rate", "Yearly cost of holding money for a bad year", 0, 0.25, 0.01],
  ["commission", "Agent commission", 0, 0.3, 0.01],
  ["expenses", "Other running costs", 0, 0.3, 0.01],
  ["claim_costs", "Claim handling, on top of losses", 0, 0.3, 0.01],
  ["profit", "Target profit", 0, 0.2, 0.01],
];
const state = { ...D.assumptions };
const SHARE = 0.05; // share of the homes a new insurer wins, for the totals line
let zone = "X", picked = "12099", priced = [];

const NS = "http://www.w3.org/2000/svg";
function el(tag, attrs, parent, text) {
  const e = document.createElementNS(NS, tag);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  if (text != null) e.textContent = text;
  return parent.appendChild(e);
}

const tip = $("tip");
function showTip(html, x, y) {
  tip.innerHTML = html; tip.hidden = false;
  const r = tip.getBoundingClientRect();
  tip.style.left = Math.max(8, Math.min(x + 14, innerWidth - r.width - 8)) + "px";
  tip.style.top = (y + r.height + 24 > innerHeight ? y - r.height - 12 : y + 16) + "px";
}
const hideTip = () => { tip.hidden = true; };

// Map
const paths = {};
for (const id of Object.keys(D.counties)) {
  const p = (paths[id] = el("path", { d: D.counties[id].path }, $("map")));
  const pick = () => { if (find(id)) { picked = id; draw(); } };
  p.addEventListener("click", pick);
  p.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(); } });
  p.addEventListener("pointermove", (e) => {
    const s = find(id);
    showTip(`<b>${D.counties[id].name}</b><br>` + (s ? `${s.call}<br>Margin ${usd(s.margin)} a home` : "Fewer than 500 homes insured here"), e.clientX, e.clientY);
  });
  p.addEventListener("pointerleave", hideTip);
}
const find = (id) => priced.find((s) => s.county === id && s.zone === zone);

for (const z of Object.keys(ZONES)) {
  const b = document.createElement("button");
  b.type = "button"; b.textContent = ZONES[z][0]; b.dataset.z = z;
  b.onclick = () => { zone = z; draw(); };
  document.querySelector(".tabs").append(b);
}
const outputs = {};
for (const [k, label, min, max, step] of INPUTS) {
  const l = document.createElement("label");
  l.innerHTML = `<span>${label}</span><output></output><input type="range" min="${min}" max="${max}" step="${step}">`;
  const i = l.querySelector("input");
  outputs[k] = { i, o: l.querySelector("output") };
  i.oninput = () => { state[k] = +i.value; draw(); };
  document.querySelector(".controls").append(l);
}
$("reset").onclick = () => { Object.assign(state, D.assumptions); draw(); };

function detail(s) {
  const trust = s.margin >= 0 && s.breakEven <= 0 ? "It works even if you ignore the claims record and use FEMA's price alone."
    : s.breakEven <= 1 ? `It works ${s.margin >= 0 ? "as long as" : "only if"} you put at least ${Math.ceil(s.breakEven * 100)}% of your trust in the claims record.`
    : "It doesn't work at any level of trust in the claims record.";
  const row = (a, b, c = "") => `<tr class="${c}"><td>${a}</td><td>${b}</td></tr>`;
  $("detail").innerHTML = `<h3>${name(s)}, zone ${s.zone}</h3><p class="call"><b>${s.call}.</b> ${trust}</p><table>`
    + row("Expected loss", usd(s.expected)) + row("Claim handling", usd(s.handling)) + row("Cost of holding money for a bad year", usd(s.capital))
    + row("Commission, running costs, profit", usd(s.overhead)) + row("Price you need", usd(s.needed), "sum")
    + row("Government policy costs today", usd(s.street)) + row("Price that wins the customer", usd(s.winning)) + row("Margin per home", usd(s.margin), "sum")
    + `</table><p class="note">${Math.round(s.policies).toLocaleString("en-US")} insured homes in 2025. A bad year would cost about ${usd(s.badYear)} a home.</p>`;
}

function draw() {
  priced = segments.map((s) => price(s, state));
  for (const [k] of INPUTS) { outputs[k].i.value = state[k]; outputs[k].o.textContent = pct(state[k]); }
  document.querySelectorAll(".tabs button").forEach((b) => b.setAttribute("aria-pressed", b.dataset.z === zone));
  $("zoneNote").textContent = ZONES[zone][1];
  const here = priced.filter((s) => s.zone === zone);
  if (!find(picked)) picked = here.reduce((a, b) => (b.policies > a.policies ? b : a)).county;
  for (const id in paths) {
    const s = find(id), p = paths[id];
    p.setAttribute("class", (s ? s.call.split(" ")[0] : "none") + (id === picked ? " on" : ""));
    if (s) { p.setAttribute("tabindex", 0); p.setAttribute("role", "button"); p.setAttribute("aria-label", `${name(s)}: ${s.call}, margin ${usd(s.margin)}`); }
    else for (const a of ["tabindex", "role", "aria-label"]) p.removeAttribute(a);
  }
  $("map").append(paths[picked]);
  detail(find(picked));

  const write = priced.filter((s) => s.call === "Write");
  const sum = (f) => write.reduce((t, s) => t + s.policies * f(s), 0);
  const homes = sum(() => 1);
  $("totals").innerHTML = write.length
    ? `<b>${Math.round(homes).toLocaleString("en-US")} homes</b> look worth writing. Win 1 in 20 of them and you'd collect about ${millions(sum((s) => s.winning) * SHARE)} a year. A bad year would cost about ${millions(sum((s) => s.badYear) * SHARE)} in claims.`
    : "Nothing is worth writing with these settings.";
}

// Text that depends on the default settings, not the sliders
const base = segments.map((s) => price(s, D.assumptions)).filter((s) => s.call === "Write").sort((a, b) => b.margin * b.policies - a.margin * a.policies);
const topCounties = [...new Set(base.map(name))].slice(0, 3);
$("top").textContent = topCounties.slice(0, 2).join(", ") + " and " + topCounties[2];
for (const [id, z] of [["lrx", "X"], ["lrah", "AH"], ["lra", "A"]]) $(id).textContent = pct(D.zoneRatio[z]);

// Yearly chart
{
  const svg = $("years"), W = 900, left = 56, bottom = 290, top = 26, max = 10;
  const y = (v) => bottom - (v / max) * (bottom - top), step = (W - left) / D.years.length;
  for (const v of [0, 2, 4, 6, 8, 10]) {
    el("line", { x1: left, x2: W, y1: y(v), y2: y(v), stroke: v ? "#dfe4ea" : "#14263d" }, svg);
    el("text", { x: left - 8, y: y(v) + 5, "text-anchor": "end" }, svg, v * 100 + "%");
  }
  D.years.forEach(([yr, low, high], i) => {
    const x = left + i * step, w = 17;
    [[high, "#c4452d", 0], [low, "#1d6fa5", w + 2]].forEach(([v, c, dx]) => {
      const h = Math.max(1, bottom - y(v)), r = Math.min(4, h), x0 = x + 9 + dx;
      el("path", { d: `M${x0},${bottom}v${-(h - r)}q0,${-r} ${r},${-r}h${w - 2 * r}q${r},0 ${r},${r}v${h - r}z`, fill: c }, svg);
      if (high > 4 && v === high) el("text", { x: x0 + w / 2, y: y(v) - 7, "text-anchor": "middle", class: "val" }, svg, pct(v));
    });
    el("text", { x: x + step / 2, y: bottom + 20, "text-anchor": "middle" }, svg, yr);
    const hit = el("rect", { x, y: top, width: step, height: bottom - top + 26, fill: "transparent" }, svg);
    hit.addEventListener("pointermove", (e) => showTip(`<b>${yr}</b><br>High-risk zones ${pct(high)}<br>Lower-risk zones ${pct(low)}`, e.clientX, e.clientY));
    hit.addEventListener("pointerleave", hideTip);
  });
  el("line", { x1: left, x2: W, y1: y(1), y2: y(1), stroke: "#14263d", "stroke-width": 1.5 }, svg);
  el("text", { x: left + 4, y: y(1) - 6, class: "val" }, svg, "100%: claims equal premium");
  $("yearTable").innerHTML = "<tr><th>Year</th><th>High-risk zones</th><th>Lower-risk zones</th></tr>" + D.years.map(([a, l, h]) => `<tr><td>${a}</td><td>${pct(h)}</td><td>${pct(l)}</td></tr>`).join("");
}
$("back").innerHTML = "<tr><th>How the homes were chosen</th><th>Share of premium</th><th>Claims / premium</th></tr>"
  + D.backtest.map(([a, , s, r]) => `<tr class="${a.startsWith("Simple") ? "best" : ""}"><td>${a}</td><td>${pct(s)}</td><td>${pct(r)}</td></tr>`).join("");

draw();
