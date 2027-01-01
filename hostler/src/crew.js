// People needed each hour and how the work splits between them (a Yamazumi chart).
// Task times are starting guesses for a reader to replace with their own time study.
export const TASKS = [
  { id: 'in', role: 'Gate', name: 'Check in', min: 3, per: 'load' },
  { id: 'seal', role: 'Gate', name: 'Seal and damage check', min: 2, per: 'load' },
  { id: 'out', role: 'Gate', name: 'Check out', min: 1.5, per: 'load' },
  { id: 'hook', role: 'Yard driver', name: 'Hook and drop', min: 5, per: 'move' },
  { id: 'drive', role: 'Yard driver', name: 'Drive', min: null, per: 'move' },
  { id: 'open', role: 'Dock', name: 'Chock and open', min: 3, per: 'load' },
  { id: 'unload', role: 'Dock', name: 'Unload', min: 18, per: 'load' },
  { id: 'scan', role: 'Dock', name: 'Scan and receive', min: 6, per: 'load' },
  { id: 'hand', role: 'Dock', name: 'Hand off to line delivery', min: 5, per: 'load' },
  { id: 'close', role: 'Dock', name: 'Close and release', min: 3, per: 'load' },
];
export const LOADED = 0.85; // plan people to 85% of the hour

const sum = (tasks, ids) => tasks.filter(x => ids.includes(x.id)).reduce((a, x) => a + x.min, 0);
export const simTimes = tasks => ({ checkIn: sum(tasks, ['in', 'seal']), hook: sum(tasks, ['hook']), unload: sum(tasks, ['open', 'unload', 'scan', 'hand', 'close']) });

export function balance(tasks, { loadsPerHour, movesPerHour, driveMin }) {
  return [...new Set(tasks.map(t => t.role))].map(role => {
    const mine = tasks.filter(t => t.role === role).map(t => {
      const count = t.per === 'move' ? movesPerHour : loadsPerHour, min = t.min ?? driveMin;
      return { ...t, min, count, total: min * count };
    });
    const total = mine.reduce((a, t) => a + t.total, 0), limit = 60 * LOADED;
    const split = n => { // longest job first, always to the person with the least work so far
      const people = Array.from({ length: n }, () => ({ total: 0, tasks: {} }));
      const jobs = mine.flatMap(t => { const k = Math.ceil(t.count); return Array.from({ length: k }, () => ({ id: t.id, min: t.total / k })); }).sort((a, b) => b.min - a.min);
      for (const j of jobs) { const p = people.reduce((a, b) => b.total < a.total - 1e-9 ? b : a); p.total += j.min; p.tasks[j.id] = (p.tasks[j.id] || 0) + j.min; }
      return people;
    };
    let n = Math.max(1, Math.ceil(total / limit - 1e-9)), people = split(n);
    while (Math.max(...people.map(p => p.total)) > limit + 1e-9 && n < 99) people = split(++n);
    return { role, total, people, tasks: mine };
  });
}
