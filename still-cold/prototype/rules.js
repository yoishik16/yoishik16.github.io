// The rules behind the prototype. No page code in here, so it can be tested alone.
// Sources for every number are listed in the README.
export const HOUR = 3600e3;
export const MIN_TEMP = 21;

// The bylaw's heating season runs from October 1 to May 15.
export function inSeason(date) {
  const m = date.getMonth() + 1, d = date.getDate();
  return m >= 10 || m <= 4 || (m === 5 && d <= 15);
}

// What the City says it aims for. "visit" is its internal rule for urgent files,
// as quoted by the Ombudsman. For low heat no visit time is published.
export const STANDARD = {
  none: { label: 'No heat', contact: 24, contactText: '24 hours', visit: 48, fix: 'right away' },
  low: { label: 'Low heat', contact: 120, contactText: '5 days', visit: null, fix: 'within 5 days' },
};

export const reportable = toldAt => new Date(toldAt.getTime() + 24 * HOUR);

// Decides which screen follows the opening questions.
export function nextStep({ payer, toldAt }, now) {
  if (payer === 'me') return 'not-covered';
  if (!toldAt) return 'tell-landlord';
  return now < reportable(toldAt) ? 'wait' : 'ready';
}

export function deadlines(kind, sentAt) {
  const s = STANDARD[kind], after = h => h === null ? null : new Date(sentAt.getTime() + h * HOUR);
  return { contact: after(s.contact), visit: after(s.visit) };
}

export function parseTemp(text) {
  const n = Number(String(text).trim().replace(',', '.').replace(/\s*°?\s*c?$/i, ''));
  return String(text).trim() !== '' && Number.isFinite(n) && n >= -30 && n <= 45 ? n : null;
}

export const coldest = readings => readings.length ? readings.reduce((a, b) => b.temp < a.temp ? b : a) : null;

export function landlordMessage({ kind, since, readings = [] }) {
  const cold = coldest(readings);
  return [
    'Hello,',
    kind === 'none'
      ? `The heat in my unit has not been working since ${since}.`
      : `The heat in my unit has not been keeping it warm enough since ${since}.`,
    cold && cold.temp < MIN_TEMP ? `The lowest reading I have taken is ${cold.temp}°C (${cold.room.toLowerCase()}).` : '',
    `Toronto's bylaw says a rented home heated by the landlord must be at least ${MIN_TEMP}°C from October 1 to May 15. Please reply within 24 hours and tell me when it will be fixed.`,
    'Thank you.',
  ].filter(Boolean).join('\n\n');
}
