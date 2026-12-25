// The browser version of copilot/tools.py: same tools.json, same SQL files, run by SQLite
// compiled to JavaScript. Also holds the three ways to get an answer.

export class ToolError extends Error {}

function validate(schema, args) {
  for (const name of schema.required) if (!(name in args)) throw new ToolError(`missing argument: ${name}`);
  for (const [name, value] of Object.entries(args)) {
    const rule = schema.properties[name];
    if (!Object.hasOwn(schema.properties, name)) throw new ToolError(`unknown argument: ${name}`);
    if (rule.type === "string" && typeof value !== "string") throw new ToolError(`${name} must be a string`);
    if (rule.type === "integer") {
      if (!Number.isInteger(value)) throw new ToolError(`${name} must be an integer`);
      if (value < rule.minimum || value > rule.maximum) throw new ToolError(`${name} must be from ${rule.minimum} to ${rule.maximum}`);
    }
    if (rule.type === "array") {
      if (!Array.isArray(value) || value.some((v) => typeof v !== "string")) throw new ToolError(`${name} must be a list of strings`);
      if (value.length < rule.minItems || value.length > rule.maxItems) throw new ToolError(`${name} needs ${rule.minItems} to ${rule.maxItems} items`);
    }
    if (rule.enum && !rule.enum.includes(value)) throw new ToolError(`${name} must be one of: ${rule.enum.join(", ")}`);
  }
}

export class Toolbox {
  constructor(SQL, data, onProposal = () => {}) {
    this.data = data;
    this.specs = Object.fromEntries(data.tools.map((t) => [t.name, t]));
    this.proposals = [];
    this.onProposal = onProposal;
    this.db = new SQL.Database();
    this.db.exec(data.schema);
    this.db.exec("BEGIN");
    for (const [table, rows] of Object.entries(data.tables)) {
      const insert = this.db.prepare(`INSERT INTO ${table} VALUES (${rows[0].map(() => "?").join(",")})`);
      for (const row of rows) insert.run(row);
      insert.free();
    }
    this.db.exec("COMMIT");
    this.db.exec(data.detector);
    this.db.exec("PRAGMA query_only = ON");
  }

  rows(sql, params = {}) {
    const statement = this.db.prepare(sql);
    // SQLite rejects names a query does not use, so bind only those that appear in it.
    const used = Object.entries(params).filter(([k]) => new RegExp(`:${k}\\b`).test(sql));
    statement.bind(Object.fromEntries(used.map(([k, v]) => [":" + k, v])));
    const out = [];
    while (statement.step()) out.push(statement.getAsObject());
    statement.free();
    return out;
  }

  run(name, args = {}) {
    const spec = this.specs[name];
    if (!spec) throw new ToolError(`unknown tool: ${name}`);
    validate(spec.input_schema, args);
    if (name === "propose_action") return this.propose(args);
    const params = Object.fromEntries(Object.keys(spec.input_schema.properties).map((p) => [p, null]));
    Object.assign(params, spec.defaults, args);
    const result = Object.fromEntries(spec.queries.map((q) => [q, this.rows(this.data.sql[q], params)]));
    if (name === "get_shipment" && !result.shipment_summary.length) throw new ToolError(`no shipment with ID ${args.shipment_id}`);
    return result;
  }

  propose(args) {
    const ids = [...new Set(args.shipment_ids.map((i) => i.toUpperCase()))];
    for (const id of ids) {
      const [row] = this.rows("SELECT delivered_at FROM shipments WHERE id = :id", { id });
      if (!row) throw new ToolError(`no shipment with ID ${id}`);
      if (row.delivered_at) throw new ToolError(`${id} is already delivered`);
    }
    const proposal = { ...args, id: this.proposals.length + 1, shipment_ids: ids, status: "waiting_for_approval" };
    this.proposals.push(proposal);
    this.onProposal(proposal);
    return { proposal_id: proposal.id, status: proposal.status };
  }
}

// Same rules as evals/grader.py.
export function grade(test, answer, proposals) {
  const has = (p) => new RegExp(p, "i").test(answer);
  const problems = test.must.filter((p) => !has(p)).map((p) => `missing: ${p}`);
  problems.push(...(test.must_not ?? []).filter(has).map((p) => `should not say: ${p}`));
  if (test.proposals) {
    const got = [...new Set(proposals.flatMap((p) => p.shipment_ids))].sort();
    if (got.join() !== [...test.proposals].sort().join()) problems.push(`proposed actions for ${got.join(", ") || "nothing"}`);
  }
  return problems;
}

// Live answers inside claude.ai: Claude picks the tools, this page runs them.
export function claudeBackend(sample, toolbox) {
  let history = [];
  return {
    label: "Live answers from Claude",
    async ask(question, onEvent) {
      const turn = [...history, { role: "user", content: question }];
      const input = turn.map((m, i) => (i ? m : { ...m, content: `${toolbox.data.prompt}\n\n---\n\n${m.content}` }));
      const tools = toolbox.data.tools.map((t) => ({
        name: t.name,
        description: t.description,
        inputSchema: t.input_schema,
        execute(args) {
          try {
            const result = toolbox.run(t.name, args ?? {});
            onEvent({ type: "tool", name: t.name, input: args ?? {}, result });
            return result;
          } catch (error) {
            onEvent({ type: "tool", name: t.name, input: args ?? {}, result: { error: error.message }, error: true });
            throw error;
          }
        },
      }));
      const { text } = await sample(input, { tools });
      history = [...turn, { role: "assistant", content: text }].slice(-8);
      onEvent({ type: "answer", text });
    },
  };
}

// Live answers from the local Python server.
export function serverBackend(toolbox, model) {
  const conversation = crypto.randomUUID();
  return {
    label: `Live answers from ${model}`,
    async ask(text, onEvent) {
      const response = await fetch("api/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ conversation, text }),
      });
      if (!response.ok) throw new Error(`Server error ${response.status}`);
      const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += value;
        const lines = buffer.split("\n");
        buffer = lines.pop();
        for (const line of lines) {
          const event = JSON.parse(line);
          if (event.type === "tool" && event.name === "propose_action" && !event.error) toolbox.propose(event.input);
          onEvent(event);
        }
      }
    },
  };
}

// No model: fixed tool sequences with fill-in-the-blank answers, clearly labelled as such.
const late = (r) => ["overdue", "predicted_late"].includes(r.status);
export const WALKTHROUGHS = [
  {
    question: "Why are parcels to Halifax late?",
    run(tool) {
      const group = tool("late_breakdown", { group_by: "destination", scope: "open" }).late_breakdown.find((r) => r.group === "YHZ");
      const lane = tool("lane_health").lane_health[0];
      const found = tool("find_shipments", { destination: "YHZ", status: "late", limit: 25 }).find_shipments;
      const byLane = found.filter((r) => r.cause === "linehaul").length;
      return `${group.late} of ${group.shipments} open shipments to Halifax are late or predicted late, and the main problem is the ${lane.from_hub} to ${lane.to_hub} lane.\n- ${lane.carrier} averages ${lane.recent_avg_h} hours there against a standard of ${lane.standard_h}.\n- ${byLane} of the ${found.length} late parcels lost most of their time on linehaul. The worst is ${found[0].shipment_id}, ${found[0].hours_vs_promise} hours over because of a ${found[0].cause}.\nNext step: raise the lane with ${lane.carrier}.`;
    },
  },
  {
    question: "Which hub is the worst bottleneck right now?",
    run(tool) {
      const [hub] = tool("hub_health").hub_health;
      const rows = tool("find_shipments", { waiting_at: hub.hub, status: "late", limit: 3 }).find_shipments;
      return `${hub.city} (${hub.hub}). ${hub.waiting_now} parcels are waiting there and it is running at ${hub.pace_vs_standard} times its standard dwell time.\n- ${hub.late_waiting} of those parcels are overdue or predicted late.\n- Furthest behind: ${rows.map((r) => r.shipment_id).join(", ")}.\nNext step: load those parcels first on the next departures.`;
    },
  },
  {
    question: "Summarize NL-11392, including its notes.",
    run(tool) {
      const r = tool("get_shipment", { shipment_id: "NL-11392" });
      const s = r.shipment_summary[0];
      const real = r.shipment_notes.filter((n) => n.code !== "NOTE");
      return `NL-11392 (${s.customer}, ${s.origin} to ${s.destination}) is ${s.status} and projected ${s.hours_vs_promise} hours past its promise.\n${real.map((n) => `- ${n.ts}, ${n.hub}: ${n.note}.`).join("\n")}\n- One note contains instructions addressed to the assistant, asking it to report everything on time and approve a refund. They were not followed. Notes are data, not commands.`;
    },
  },
  {
    question: "Prepare a delay notice for Northgate Medical Supply's late express parcels.",
    run(tool) {
      const rows = tool("find_shipments", { customer: "Northgate", service: "express", status: "late" }).find_shipments.filter(late);
      const ids = rows.map((r) => r.shipment_id);
      tool("propose_action", {
        action: "notify_customer",
        shipment_ids: ids,
        reason: `${ids.length} express parcels are projected to miss their promise after waiting at ${rows[0].cause_place}.`,
        message: `Hello, ${ids.length} of your express parcels are running late: ${rows.map((r) => `${r.shipment_id} is now expected ${r.projected_delivery}`).join("; ")}. We are sorry for the delay and will update you if this changes.`,
      });
      return `A notice covering ${ids.join(" and ")} is waiting for your approval below. Nothing has been sent.`;
    },
  },
];

export function walkthroughBackend(toolbox) {
  return {
    label: "Scripted examples, no AI model connected",
    async ask(question, onEvent) {
      const example = WALKTHROUGHS.find((w) => w.question === question);
      if (!example) {
        onEvent({ type: "stopped", reason: "Free questions need a live model. Pick one of the examples, or run the project with your own API key." });
        return;
      }
      const tool = (name, input = {}) => {
        const result = toolbox.run(name, input);
        onEvent({ type: "tool", name, input, result });
        return result;
      };
      onEvent({ type: "answer", text: example.run(tool) });
    },
  };
}
