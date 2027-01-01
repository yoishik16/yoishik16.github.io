// Small seeded random generator, so the same seed always gives the same yard.
export function rng(seed) {
  let a = (seed * 2654435761) >>> 0;
  const u = () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const normal = () => Math.sqrt(-2 * Math.log(1 - u())) * Math.cos(2 * Math.PI * u());
  const exp = mean => -mean * Math.log(1 - u());
  const tri = (lo, mode, hi) => {
    const x = u(), c = (mode - lo) / (hi - lo || 1);
    return x < c ? lo + Math.sqrt(x * (hi - lo) * (mode - lo)) : hi - Math.sqrt((1 - x) * (hi - lo) * (hi - mode));
  };
  return { u, normal, exp, tri };
}

export class Heap {
  constructor() { this.a = []; this.n = 0; }
  get size() { return this.a.length; }
  peek() { return this.a[0]; }
  push(key, val) {
    const a = this.a, e = { key, val, n: this.n++ };
    let i = a.push(e) - 1;
    while (i) { const p = (i - 1) >> 1; if (less(a[p], e)) break; a[i] = a[p]; i = p; }
    a[i] = e;
  }
  pop() {
    const a = this.a, top = a[0], e = a.pop();
    if (a.length) {
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= a.length) break;
        if (c + 1 < a.length && less(a[c + 1], a[c])) c++;
        if (less(e, a[c])) break;
        a[i] = a[c]; i = c;
      }
      a[i] = e;
    }
    return top;
  }
}
const less = (x, y) => x.key < y.key || (x.key === y.key && x.n < y.n);
