{
  const FAULTS = {
    outage: ["Warehouse goes down", "Offline for 36 minutes"],
    rate_limit: ["Warehouse slows us down", "Only 12 new shipments a minute"],
    lost_reply: ["Replies get lost", "The work is done but no answer arrives"],
    moving_pages: ["Orders change mid-read", "Edits shift the pages being read"],
    crash: ["The sync crashes", "Killed twice while sending"],
    renamed_field: ["A field is renamed", "“status” becomes “state” without notice"],
  };
  const STATE = {
    ok: ["", "correct", "Finished correctly."],
    duplicate: ["2×", "sent twice", "Two shipments for one order."],
    missing: ["?", "never sent", "Never sent. The order moved to another page during the read, so it was never seen."],
    wrong_status: ["!", "wrong status", "Shipped, but the customer record still says “Processing”. The script found no “status” field and carried on."],
    held: ["II", "held", "The warehouse’s answer couldn’t be read, so the kit kept the last status it was sure of."],
    still_active: ["×", "not cancelled", "Cancelled, but not stopped everywhere."],
  };
  const RATES = [["Warehouse goes down", 0], ["Warehouse slows us down", 0], ["Orders change mid-read", 53],
    ["The sync crashes", 56], ["Replies get lost", 219], ["A field is renamed", 1664]];
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  const on = new Set(["lost_reply", "moving_pages"]);
  let mapped = false, picked = null, open = 2;
  const done = new Set();

  const runFor = (engine) => {
    const mask = DATA.faults.reduce((m, f, i) => m + (on.has(f) ? 1 << i : 0), 0);
    return DATA.runs[engine + mask + (engine === "k" && mapped && on.has("renamed_field") ? "f" : "")];
  };
  const stateOf = (run, i) => DATA.states[run.s[i]];

  function board(engine, title) {
    const run = runFor(engine), count = {};
    const tiles = [...run.s].map((_, i) => {
      const s = stateOf(run, i);
      count[s] = (count[s] || 0) + 1;
      const kind = s === "ok" ? "" : s === "held" ? "held" : "bad";
      return `<button id="${engine}${i}" data-i="${i}" class="${kind}" aria-pressed="${i === picked}" aria-label="Order ${DATA.first + i}, ${STATE[s][1]}">${STATE[s][0]}</button>`;
    }).join("");
    const rest = Object.entries(count).filter(([s]) => s !== "ok").map(([s, n]) => `${n} ${STATE[s][1]}`).join(", ");
    return `<div><h3>${title}</h3><p class="score"><b>${count.ok || 0}</b><span>of 60 correct${rest ? `<br>${rest}` : ""}</span></p><div class="tiles">${tiles}</div></div>`;
  }

  function story(engine, title) {
    const run = runFor(engine), s = stateOf(run, picked);
    const rows = run.n[picked].map(([t, k]) => {
      const at = 8 * 60 + Math.floor(t);
      return `<li><time>${Math.floor(at / 60)}:${String(at % 60).padStart(2, "0")}</time><span>${esc(DATA.texts[k]).replace(" (ReadTimeout)", "")}</span></li>`;
    }).join("");
    return `<div><h3>${title}</h3><ol>${rows}</ol><p class="verdict">${STATE[s][2]}</p></div>`;
  }

  function draw() {
    const script = runFor("s");
    if (picked === null) picked = Math.max(0, [...script.s].findIndex((_, i) => stateOf(script, i) !== "ok"));
    $("faults").innerHTML = DATA.faults.map((f) =>
      `<button id="f-${f}" data-f="${f}" aria-pressed="${on.has(f)}">${FAULTS[f][0]}<small>${FAULTS[f][1]}</small></button>`).join("");
    $("boards").innerHTML = board("s", "A script that retries") + board("k", "The rescue kit");
    $("alert").hidden = !on.has("renamed_field");
    $("alert").innerHTML = mapped
      ? `<h3>New name supplied</h3><p>The held records were read again and every order was finished.</p><button id="map">Take the mapping away</button>`
      : `<h3>The kit is asking for help</h3><p>Warehouse records arrived without “status”. They do have a new field called “state”. Updates to those customers are on hold.</p><button id="map" class="go">Tell it “status” is now “state”</button>`;
    $("story").innerHTML = `<h2>What happened to order ${DATA.first + picked}</h2><p class="lead">Select any square to follow that order.</p><div class="two">${story("s", "Script")}${story("k", "Rescue kit")}</div>`;
  }

  const items = (lines) => Object.entries(lines).map(([s, q]) => `${q} × ${esc(s)}`).join("<br>");
  function desk() {
    $("list").innerHTML = DATA.findings.map((f, i) =>
      `<button id="p${i}" data-p="${i}" aria-pressed="${i === open}"><span>${esc(f.title)}</span><span>${done.has(i) ? "Fixed" : f.fix ? "Fix ready" : "Your call"}</span></button>`).join("");
    const f = DATA.findings[open], e = f.evidence;
    const parcels = e.warehouse.map((p) => `<p><strong>${esc(p.id)}, ${esc(p.status)}</strong><br>${items(p.lines)}<br>Filed as ${esc(p.ref)}</p>`).join("");
    const accounts = e.accounts || {};
    $("case").innerHTML = `<h3>${esc(f.title)}</h3><div class="sides">
      <div><h4>Order system</h4>${e.order ? `<p><strong>${esc(f.order_no)}, ${esc(e.order.state)}</strong><br>${items(e.order.lines)}${accounts.order ? `<br>Customer ${esc(accounts.order)}` : ""}</p>` : "<p>No such order</p>"}</div>
      <div><h4>Warehouse</h4>${parcels || "<p>Nothing on file</p>"}</div>
      <div><h4>Customer system</h4><p><strong>${esc(e.customer === "no record" ? "No record" : e.customer)}</strong>${accounts.customer ? `<br>Customer ${esc(accounts.customer)}` : ""}</p></div></div>
      <p>${esc(f.advice)}</p>` + (done.has(open)
      ? `<p class="verdict">${esc(f.result)} The evidence above is from before the fix.</p>`
      : f.fix ? `<button id="approve" class="go">Approve this fix</button>` : `<p class="verdict">No automatic fix. A person has to decide.</p>`);
  }

  const keep = (fn) => { const id = document.activeElement?.id; fn(); if (id) $(id)?.focus(); };
  document.addEventListener("click", (event) => {
    const b = event.target.closest("button");
    if (!b) return;
    if (b.dataset.f) {
      on.has(b.dataset.f) ? on.delete(b.dataset.f) : on.add(b.dataset.f);
      mapped = false; picked = null; keep(draw);
    } else if (b.dataset.i) { picked = +b.dataset.i; keep(draw); }
    else if (b.id === "map") { mapped = !mapped; keep(draw); }
    else if (b.dataset.p) { open = +b.dataset.p; keep(desk); }
    else if (b.id === "approve") { done.add(open); desk(); $("p" + open).focus(); }
  });
  $("bars").innerHTML = RATES.map(([name, n]) => {
    const share = 100 * n / 1800;
    return `<div class="bar"><span>${name}</span><i class="${n ? "" : "zero"}" style="width:${share}%"></i><b>${n ? share.toFixed(share < 10 ? 1 : 0) : 0}%</b></div>`;
  }).join("");
  draw(); desk();
}
