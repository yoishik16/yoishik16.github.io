// Yard drawing in feet. The building is at the bottom, doors along its wall, then an apron,
// then rows of trailer spots with driving aisles between them.
export const SIZE = { stallW: 12, stallL: 55, aisle: 65, apron: 130, doorW: 14, edge: 30 };

export function makeLayout(spots, doors, size = SIZE) {
  const z = { ...SIZE, ...size };
  const perRow = Math.max(8, Math.min(40, Math.ceil(Math.max(doors * z.doorW / z.stallW, Math.sqrt(spots * 4)))));
  const rows = Math.ceil(spots / perRow);
  const width = Math.max(perRow * z.stallW, doors * z.doorW) + 2 * z.edge;
  const doorList = Array.from({ length: doors }, (_, i) => ({ i, x: width / 2 + (i - (doors - 1) / 2) * z.doorW, y: 0 }));
  const list = [];
  let y = z.apron, aisles = [];
  for (let r = 0; r < rows; r++) {
    const n = Math.min(perRow, spots - r * perRow), x0 = (width - perRow * z.stallW) / 2;
    for (let c = 0; c < n; c++) list.push({ x: x0 + (c + 0.5) * z.stallW, y: y + z.stallL / 2, row: r, flip: r > 0 && r % 2 === 0 });
    y += z.stallL;
    if (r % 2 === 0 || r === rows - 1) { aisles.push([y, y + z.aisle]); y += z.aisle; } // rows sit back to back after the first
  }
  const mid = width / 2;
  for (const s of list) s.dist = Math.abs(s.x - mid) + s.y; // drive along the aisle, then down to the doors
  list.sort((a, b) => a.dist - b.dist).forEach((s, i) => { s.i = i; });
  return { width, height: y + z.edge, spots: list, doors: doorList, aisles, size: z };
}

// AutoCAD-readable drawing (DXF R12), one layer per kind of thing, units in feet.
export function toDXF(L, title = 'Yard') {
  const o = [], p = (...a) => { for (let i = 0; i < a.length; i += 2) o.push(String(a[i]), String(a[i + 1])); };
  const layers = { BUILDING: 7, DOORS: 3, SPOTS: 2, AISLES: 8, TEXT: 7 };
  const line = (l, x1, y1, x2, y2) => p(0, 'LINE', 8, l, 10, x1, 20, y1, 30, 0, 11, x2, 21, y2, 31, 0);
  const text = (x, y, ht, t) => p(0, 'TEXT', 8, 'TEXT', 10, x, 20, y, 30, 0, 40, ht, 1, String(t).replace(/[^\x20-\x7e]/g, '?'));
  const { stallW: w, stallL: len } = L.size;
  p(0, 'SECTION', 2, 'HEADER', 9, '$ACADVER', 1, 'AC1009', 9, '$EXTMIN', 10, 0, 20, -60, 30, 0, 9, '$EXTMAX', 10, L.width, 20, L.height, 30, 0, 0, 'ENDSEC');
  p(0, 'SECTION', 2, 'TABLES', 0, 'TABLE', 2, 'LAYER', 70, 5);
  for (const [n, c] of Object.entries(layers)) p(0, 'LAYER', 2, n, 70, 0, 62, c, 6, 'CONTINUOUS');
  p(0, 'ENDTAB', 0, 'ENDSEC', 0, 'SECTION', 2, 'ENTITIES');
  line('BUILDING', 0, 0, L.width, 0); line('BUILDING', 0, -50, L.width, -50); line('BUILDING', 0, 0, 0, -50); line('BUILDING', L.width, 0, L.width, -50);
  for (const d of L.doors) {
    line('DOORS', d.x - 4.5, -2, d.x + 4.5, -2); line('DOORS', d.x - 4.5, 0, d.x - 4.5, -2); line('DOORS', d.x + 4.5, 0, d.x + 4.5, -2);
    text(d.x - 3, -12, 5, 'D' + (d.i + 1));
  }
  for (const s of L.spots) {
    const a = s.x - w / 2, b = s.x + w / 2, c = s.y - len / 2, e = s.y + len / 2;
    line('SPOTS', a, c, a, e); line('SPOTS', b, c, b, e); line('SPOTS', a, s.flip ? c : e, b, s.flip ? c : e);
    text(a + 2, c + 3, 4, s.i + 1);
  }
  for (const [a, b] of L.aisles) line('AISLES', 0, (a + b) / 2, L.width, (a + b) / 2);
  text(2, -45, 8, title);
  p(0, 'ENDSEC', 0, 'EOF');
  return o.join('\r\n') + '\r\n';
}
