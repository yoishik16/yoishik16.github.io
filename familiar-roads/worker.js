importScripts("engine.js");
onmessage = ({ data: d }) => {
  const C = Float64Array.from(d.T), n = d.n;
  if (d.weight) for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const a = d.lab[i], b = d.lab[j]; if (a !== b) C[i * n + j] += d.weight * d.habit[a][b];
  }
  const { route } = Engine.solve(C, d.T, n, { ms: d.ms, day: d.day, seed: 1 });
  postMessage({ job: d.job, route });
};
