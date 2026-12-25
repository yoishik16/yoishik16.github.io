// Dates are plain 'YYYY-MM-DD' strings everywhere, so nothing shifts with the time zone.
const DAY = 86400000;
const num = d => Date.parse(d + 'T00:00:00Z');
const str = n => new Date(n).toISOString().slice(0, 10);

export const isDate = d => typeof d === 'string' && /^\d{4}-\d\d-\d\d$/.test(d) && !Number.isNaN(num(d)) && str(num(d)) === d;
export const today = (now = new Date()) =>
  `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
export const addDays = (d, n) => str(num(d) + n * DAY);
export const daysBetween = (a, b) => Math.round((num(b) - num(a)) / DAY);
export const later = (...ds) => ds.filter(Boolean).sort().at(-1);

const nth = (y, m, weekday, n) => {            // n-th weekday of a month, or the last when n is -1
  if (n < 0) {
    const last = new Date(Date.UTC(y, m, 0));
    return str(last.getTime() - ((last.getUTCDay() - weekday + 7) % 7) * DAY);
  }
  const first = new Date(Date.UTC(y, m - 1, 1));
  return str(first.getTime() + (((weekday - first.getUTCDay() + 7) % 7) + (n - 1) * 7) * DAY);
};

// Days the US Federal Reserve banks close. A Sunday holiday moves to Monday; a Saturday one isn't moved.
const cache = {};
export function fedHolidays(y) {
  if (cache[y]) return cache[y];
  const fixed = ['01-01', '06-19', '07-04', '11-11', '12-25'].map(md => `${y}-${md}`)
    .map(d => new Date(num(d)).getUTCDay() === 0 ? addDays(d, 1) : d);
  return cache[y] = new Set([...fixed, nth(y, 1, 1, 3), nth(y, 2, 1, 3), nth(y, 5, 1, -1), nth(y, 9, 1, 1), nth(y, 10, 1, 2), nth(y, 11, 4, 4)]);
}

export function isBusinessDay(d, holidays = 'us') {
  const w = new Date(num(d)).getUTCDay();
  return w !== 0 && w !== 6 && !(holidays === 'us' && fedHolidays(+d.slice(0, 4)).has(d));
}
export function addBusinessDays(d, n, holidays) {
  while (n > 0) { d = addDays(d, 1); if (isBusinessDay(d, holidays)) n--; }
  return d;
}
/** Business days after a, up to and including b. */
export function businessDays(a, b, holidays) {
  let n = 0;
  for (let d = addDays(a, 1); d <= b; d = addDays(d, 1)) if (isBusinessDay(d, holidays)) n++;
  return n;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const make = (y, m, d) => {
  y = +y; if (y < 100) y += 2000;
  const s = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  return isDate(s) ? s : null;
};
/** Reads the date formats Notion, Sheets and Excel export. dayFirst settles 03/04/2026. */
export function parseDate(text, dayFirst = false) {
  const t = String(text ?? '').trim().split('→')[0].trim();   // Notion writes ranges as "start → end"
  let m;
  if ((m = t.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T ].*)?$/))) return make(m[1], m[2], m[3]);
  if ((m = t.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})(?:,?\s.*)?$/))) return dayFirst ? make(m[3], m[2], m[1]) : make(m[3], m[1], m[2]);
  const month = s => MONTHS.indexOf(s.slice(0, 3).toLowerCase()) + 1;
  if ((m = t.match(/^([A-Za-z]{3,9})\.? (\d{1,2})(?:st|nd|rd|th)?,? (\d{4})(?:\s.*)?$/)) && month(m[1])) return make(m[3], month(m[1]), m[2]);
  if ((m = t.match(/^(\d{1,2})[ -]([A-Za-z]{3,9})\.?,?[ -](\d{4})(?:\s.*)?$/)) && month(m[2])) return make(m[3], month(m[2]), m[1]);
  return null;
}
export const usDate = d => d ? `${d.slice(5, 7)}/${d.slice(8)}/${d.slice(0, 4)}` : '';
export const say = (d, withYear = false) => d ? new Date(num(d)).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric', ...(withYear ? { year: 'numeric' } : {}) }) : '';
