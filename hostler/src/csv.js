import { COLUMNS, LABELS } from './plan.js';

export function parseCSV(text) {
  const rows = []; let row = [], cell = '', quoted = false;
  text = text.replace(/^\uFEFF/, '');
  const sep = (text.split('\n')[0].match(/;/g) || []).length > (text.split('\n')[0].match(/,/g) || []).length ? ';' : text.split('\n')[0].includes('\t') ? '\t' : ',';
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false; } else cell += c; }
    else if (c === '"') quoted = true;
    else if (c === sep) { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else if (c !== '\r') cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(r => r.some(c => c.trim()));
}

const key = s => s.toLowerCase().replace(/[^a-z]/g, '');
const ALIASES = {
  name: ['part', 'partname', 'commodity', 'description', 'partnumber'],
  perVehicle: ['usage', 'usagepervehicle', 'qtyperunit', 'qtypervehicle', 'piecesperunit'],
  packQty: ['packquantity', 'standardpack', 'snp', 'piecespercontainer', 'qtyperpack'],
  packsPerTrailer: ['containerspertrailer', 'packspertruck', 'containerspertruck'],
  variants: ['variantcount', 'options'], transit: ['transithours', 'drivetime', 'leadtime', 'drivetimeh'],
  late: ['latenessspread', 'latehours', 'transitsd', 'latenessspreadh'], orderMultiple: ['ordermultiplecontainers', 'moq'],
  canSequence: ['suppliercansequence', 'sequenced'], method: ['flowtype', 'deliverymethod'],
};
const NEED = ['name', 'perVehicle', 'packQty', 'packsPerTrailer', 'transit'];

export function readParts(text) {
  const [head, ...rows] = parseCSV(text);
  if (!head) return { parts: [], missing: NEED.map(k => LABELS[k]) };
  const find = k => head.findIndex(h => key(h) === key(k) || key(h) === key(LABELS[k]) || ALIASES[k].includes(key(h)));
  const col = Object.fromEntries(COLUMNS.map(k => [k, find(k)]));
  const missing = NEED.filter(k => col[k] < 0).map(k => LABELS[k]);
  if (missing.length) return { parts: [], missing };
  const num = (r, k, d) => { const v = col[k] < 0 ? '' : (r[col[k]] ?? '').trim(); return v === '' ? d : Number(v.replace(/,/g, '')); };
  const parts = rows.map(r => {
    const m = (r[col.method] ?? 'auto').trim();
    const transit = num(r, 'transit', NaN);
    return {
      name: (r[col.name] ?? '').trim(), perVehicle: num(r, 'perVehicle', NaN), packQty: num(r, 'packQty', NaN), packsPerTrailer: num(r, 'packsPerTrailer', NaN),
      variants: num(r, 'variants', 1), transit, late: num(r, 'late', Math.round(transit * 15) / 100), orderMultiple: num(r, 'orderMultiple', 1),
      canSequence: /^(y|yes|true|1)$/i.test((r[col.canSequence] ?? '').trim()), method: /^(jis|jit|wow|mix)$/i.test(m) ? m.toUpperCase() : m.toLowerCase() || 'auto',
    };
  });
  return { parts, missing: [] };
}

// A leading =, +, - or @ can run as a formula when a spreadsheet opens the file, so quote it.
const cell = v => { let s = String(v ?? ''); if (typeof v === 'string' && /^[=+\-@\t]/.test(s)) s = "'" + s; return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
export const toCSV = (head, rows) => [head, ...rows].map(r => r.map(cell).join(',')).join('\r\n') + '\r\n';
export const partsCSV = parts => toCSV(COLUMNS, parts.map(p => COLUMNS.map(k => k === 'canSequence' ? (p[k] ? 'yes' : 'no') : p[k])));
