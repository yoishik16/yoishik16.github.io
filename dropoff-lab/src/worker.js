import { load, funnel, eventList, heaviest } from './funnel.js';
let data;
onmessage = ({ data: m }) => {
  try {
    if (m.text !== undefined) {
      data = load(m.text, m.setup);
      postMessage({ id: m.id, ok: { rows: data.rows, unreadable: data.unreadable, duplicates: data.duplicates, people: data.people.length, list: eventList(data), heavy: heaviest(data) } });
    } else postMessage({ id: m.id, ok: funnel(data, m.options) });
  } catch (e) { postMessage({ id: m.id, error: e.message }); }
};
