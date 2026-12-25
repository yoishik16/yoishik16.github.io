// A made-up lot, so anyone can try the tool without typing an address.
// Lengths in metres, street along the bottom.
const O = [314000, 4835000], T = -0.29; // set down and turned like a real downtown block
const at = ([x, y]) => [O[0] + x * Math.cos(T) - y * Math.sin(T), O[1] + x * Math.sin(T) + y * Math.cos(T)];
const box = (x, y, w, d) => [[x, y], [x + w, y], [x + w, y + d], [x, y + d]].map(at);
const house = (x, id) => ({ id, type: 'Building Outline', height: 8, ring: [[x + 1.2, 6], [x + 9.3, 6], [x + 9.3, 17.5], [x + 5.8, 17.5], [x + 5.8, 19.6], [x + 1.2, 19.6]].map(at) });

export const sample = {
  address: 'A made-up lot', stated: 429, made: true,
  raw: {
    street: 'Example Ave', lot: box(0, 0, 10.7, 40.1),
    neighbours: [-21.4, -10.7, 10.7, 21.4].map(x => box(x, 0, 10.7, 40.1)).concat([-21.4, -10.7, 0, 10.7, 21.4].map(x => box(x, 40.1, 10.7, 38))),
    buildings: [house(0, 'own'), house(-10.7, 'w'), house(10.7, 'e'), house(-21.4, 'ww'), house(21.4, 'ee'),
      { id: 'shed', type: 'Miscellaneous Structure', height: 2, ring: box(0.6, 36.6, 2.4, 2.8) },
      { id: 'ng', type: 'Garage', height: 3, ring: box(-4.5, 33, 3.6, 6) }, { id: 'ng2', type: 'Garage', height: 3, ring: box(17, 32.5, 3.8, 6.4) },
      ...[-21.4, -10.7, 0, 10.7, 21.4].map((x, i) => ({ id: 'b' + i, type: 'Building Outline', height: 8, ring: box(x + 1.3, 58, 8, 13) }))],
    lines: [{ type: 'Local', name: 'Example Ave', path: [[-80, -10], [90, -10]].map(at) }],
  },
  zone: { zone: 'RD', label: 'RD (f10.5) (x252)', frontage: 10.5, exception: 252, holding: false },
  coverage: 35, heightLabel: 'HT 9.0', flags: { ravine: false, heritage: false, district: null },
};
