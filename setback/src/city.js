// Reads the City of Toronto's public map server. No key and no server of our own:
// the browser asks the City directly.
import { buildSite } from './site.js';
import { ZONES } from './rules.js';

const BASE = 'https://gis.toronto.ca/arcgis/rest/services';
const LAYER = {
  address: 'cot_geospatial27/MapServer/101', parcel: 'cot_geospatial27/MapServer/36', building: 'cot_geospatial3/MapServer/2',
  zone: 'cot_geospatial11/MapServer/3', coverage: 'cot_geospatial11/MapServer/10', height: 'cot_geospatial11/MapServer/9',
  line: 'cot_geospatial/MapServer/2', ravine: 'cot_geospatial13/MapServer/70', heritage: 'cot_geospatial11/MapServer/56', district: 'cot_geospatial11/MapServer/40',
};
const SR = 2952; // MTM zone 10, in metres

export class CityError extends Error {}

async function query(layer, params, tries = 2) {
  const body = new URLSearchParams({ f: 'json', outFields: '*', outSR: SR, ...params });
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(`${BASE}/${LAYER[layer]}/query?${body}`, { signal: AbortSignal.timeout(15000) });
      const j = await r.json();
      if (j.error) throw new Error(j.error.message);
      return j.features ?? [];
    } catch (e) {
      if (i + 1 >= tries) throw new CityError(`The City’s map server didn’t answer (${layer}).`, { cause: e });
    }
  }
}
const at = ([x, y]) => ({ geometry: JSON.stringify({ x, y, spatialReference: { wkid: SR } }), geometryType: 'esriGeometryPoint', inSR: SR, spatialRel: 'esriSpatialRelIntersects' });
const box = (r, pad) => {
  const xs = r.map(p => p[0]), ys = r.map(p => p[1]);
  return { geometry: JSON.stringify({ xmin: Math.min(...xs) - pad, ymin: Math.min(...ys) - pad, xmax: Math.max(...xs) + pad, ymax: Math.max(...ys) + pad, spatialReference: { wkid: SR } }), geometryType: 'esriGeometryEnvelope', inSR: SR, spatialRel: 'esriSpatialRelIntersects' };
};

const SHORT = { street: 'St', avenue: 'Ave', road: 'Rd', drive: 'Dr', crescent: 'Cres', boulevard: 'Blvd', court: 'Crt', ct: 'Crt', place: 'Pl', lane: 'Lane', terrace: 'Ter', gardens: 'Gdns', circle: 'Crcl', square: 'Sq', trail: 'Trl', parkway: 'Pkwy', heights: 'Hts', gate: 'Gt', grove: 'Grv', east: 'E', west: 'W', north: 'N', south: 'S' };
export function normalise(text) {
  const words = text.split(',')[0].replace(/[.%_'"]/g, m => (m === "'" ? "'" : ' ')).replace(/\b(toronto|on|ontario|m\d[a-z] ?\d[a-z]\d)\b/gi, ' ').trim().split(/\s+/);
  return words.map((w, i) => (i > 1 && SHORT[w.toLowerCase()]) || w).join(' ');
}

export async function suggest(text) {
  const q = normalise(text);
  if (!/^\d+\S*\s+\S{2,}/.test(q)) return [];
  const find = t => query('address', { where: `LO_NUM = ${parseInt(t, 10)} AND UPPER(ADDRESS_FULL) LIKE '${t.toUpperCase().replace(/'/g, "''")}%' AND ADDRESS_CLASS = 'L'`, outFields: 'ADDRESS_FULL,MUNICIPALITY_NAME,LINEAR_NAME_FULL', resultRecordCount: 8, orderByFields: 'ADDRESS_FULL' });
  let fs = await find(q);
  const words = q.split(' ');
  if (!fs.length && words.length > 2) fs = await find(words.slice(0, -1).join(' ') + ' '); // a half-typed or unusual street type
  const seen = new Set();
  return fs.map(f => ({ address: f.attributes.ADDRESS_FULL, area: f.attributes.MUNICIPALITY_NAME, street: f.attributes.LINEAR_NAME_FULL, point: [f.geometry.x, f.geometry.y] }))
    .filter(a => !seen.has(a.address + a.area) && seen.add(a.address + a.area));
}

const open = r => r.slice(0, -1);
const biggest = rings => rings.map(open).reduce((a, b) => (Math.abs(areaOf(b)) > Math.abs(areaOf(a)) ? b : a));
const areaOf = r => r.reduce((s, p, i) => { const q = r[(i + 1) % r.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0) / 2;

// Everything the checks need to know about one address.
export async function loadLot(a) {
  const [parcel] = await query('parcel', at(a.point));
  if (!parcel) throw new CityError('The City’s map has no lot at that address.');
  const lot = biggest(parcel.geometry.rings), mid = a.point;
  const [near, buildings, lines, zones, cover, height, ravine, district, heritage] = await Promise.all([
    query('parcel', box(lot, 12)), query('building', box(lot, 12)), query('line', { ...box(lot, 45), outFields: 'LINEAR_NAME_FULL,FEATURE_CODE_DESC' }),
    query('zone', { ...at(mid), returnGeometry: 'false' }), query('coverage', { ...at(mid), returnGeometry: 'false' }), query('height', { ...at(mid), returnGeometry: 'false' }),
    query('ravine', { ...box(lot, 0), returnGeometry: 'false' }), query('district', { ...at(mid), returnGeometry: 'false' }), query('heritage', { ...box(lot, 0), outFields: 'ADDRESS,STATUS' }),
  ]);
  const z = zones[0]?.attributes;
  const ringsOf = f => f.geometry.rings.map(open).filter(r => areaOf(r) < 0); // the City winds outer rings clockwise
  const raw = {
    lot, street: a.street,
    neighbours: near.filter(f => f.attributes.PARCELID !== parcel.attributes.PARCELID).flatMap(ringsOf),
    buildings: buildings.flatMap(f => ringsOf(f).map((ring, i) => ({ id: `${f.attributes.OBJECTID}-${i}`, type: f.attributes.SUBTYPE_DESC, height: f.attributes.DERIVED_HEIGHT, ring }))),
    lines: lines.flatMap(f => f.geometry.paths.map(path => ({ path, type: f.attributes.FEATURE_CODE_DESC, name: f.attributes.LINEAR_NAME_FULL }))),
  };
  return {
    address: a.address, raw, stated: parseFloat(parcel.attributes.STATEDAREA) || null,
    zone: z && { zone: z.ZN_ZONE, label: z.ZN_STRING, frontage: z.ZN_FRONTAGE > 0 ? z.ZN_FRONTAGE : null, exception: z.ZN_EXCPTN === 'Y' && z.ZN_EXCPTN_NO > 0 ? z.ZN_EXCPTN_NO : null, holding: z.ZN_HOLDING === 'Y' },
    coverage: cover[0]?.attributes.ZN_COVERAGE > 0 ? cover[0].attributes.ZN_COVERAGE : null,
    heightLabel: height[0]?.attributes.HT_STRING ?? null,
    flags: { ravine: ravine.length > 0, heritage: heritage.some(f => near.length && inRing([f.geometry.x, f.geometry.y], lot)), district: district[0]?.attributes.DISTRICT_NAME ?? null },
  };
}
const inRing = (p, r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > p[1]) !== (r[j][1] > p[1]) && p[0] < (r[j][0] - r[i][0]) * (p[1] - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) c = !c; return c; };

// Why a lot can't be checked at all, or null.
export function blocker(info, site) {
  if (!info.zone) return 'This lot isn’t covered by Zoning By-law 569-2013. An older bylaw still applies here, and this tool doesn’t read those.';
  if (!ZONES.includes(info.zone.zone)) return `This lot is zoned ${info.zone.label}. The tool only covers low-rise residential zones (R, RD, RS, RT and RM).`;
  if (site.problems.includes('no-street')) return 'The tool couldn’t work out which side of this lot faces a street.';
  if (site.problems.includes('no-rear')) return 'This lot has no clear rear lot line, which the rules are measured from.';
  if (site.problems.includes('no-house')) return 'The City’s map shows no house on this lot, and every rule here depends on where the house is.';
  if (site.problems.includes('two-houses')) return 'This lot has more than one main building. The tool only handles lots with a single house.';
  return null;
}
export { buildSite };
