import { makeFlows } from './plan.js';
import { replicate, simulate, findSmallest, tuneBuffers } from './sim.js';

const withBuffers = (flows, b) => { for (const f of flows) if (b?.[f.name] != null) f.buffer = b[f.name]; return flows; };

onmessage = ({ data: { id, kind, parts, s, buffers } }) => {
  let steps = 0;
  const onStep = () => postMessage({ id, step: ++steps });
  try {
    const flows = withBuffers(makeFlows(parts, s).flows, buffers);
    let out;
    if (kind === 'check') {
      const r = replicate(flows, s, { reps: 20, days: 10, seed: 501 });
      const one = simulate(flows, s, { days: 3, warm: 1, seed: 501, log: true });
      out = { r, events: one.events, hours: 96 };
    } else if (kind === 'solve') {
      const a = findSmallest(flows, s, { onStep });
      out = { ok: a.ok, best: pick(a.best), r: a.result, ideal: a.ideal.stop.mean, buffers: Object.fromEntries(a.flows.map(f => [f.name, f.buffer])) };
    } else if (kind === 'rules') {
      const tuned = tuneBuffers(flows, s, { onStep });
      out = ['metered', 'fifo', 'push'].map(policy => { const a = findSmallest(flows, { ...s, policy }, { tuned, onStep }); return { policy, ok: a.ok, ...pick(a.best), stop: a.result.stop.mean, dwell: a.result.dwellMean }; });
    } else if (kind === 'rates') {
      const fixed = parts.map((p, i) => ({ ...p, method: makeFlows(parts, s).rows[i].method }));
      out = [0.8, 0.9, 1, 1.05, 1.1, 1.15, 1.2, 1.3].map(k => {
        const x = { ...s, rate: s.rate * k }, r = replicate(withBuffers(makeFlows(fixed, x).flows, buffers), x, { reps: 16, days: 10, seed: 501 });
        onStep();
        return { rate: x.rate, stop: r.stop.mean, half: r.stop.half, held: r.heldPct, door: r.doorUse };
      });
    }
    postMessage({ id, out });
  } catch (e) { postMessage({ id, error: e.message }); }
};
const pick = b => ({ spots: b.spots, doors: b.doors, drivers: b.drivers, crew: b.crew });
