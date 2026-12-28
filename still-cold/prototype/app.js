import { HOUR, MIN_TEMP, STANDARD, inSeason, reportable, nextStep, deadlines, parseTemp, coldest, landlordMessage } from './rules.js';

const KEY = 'still-cold-prototype';
const fresh = () => ({ screen: 'start', back: [], skip: 0, kind: null, payer: null, toldAt: null, since: 'yesterday', readings: [], contact: 'text', sentAt: null, stage: null, reopened: 0 });
let s = fresh();
try { s = { ...s, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { /* private mode: keep it in memory */ }

const $ = q => document.querySelector(q);
const esc = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const now = () => new Date(Date.now() + s.skip);
const when = d => new Date(d).toLocaleString('en-CA', { weekday: 'long', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* same */ } };

const choice = (name, value, title, note = '') => `<button class="choice" type="button" data-set="${name}" data-value="${value}"><b>${title}</b>${note ? `<span>${note}</span>` : ''}</button>`;
const go = (screen, label, cls = 'main') => `<button class="${cls}" type="button" data-go="${screen}">${label}</button>`;

const readingList = () => s.readings.length
  ? `<ul class="readings">${s.readings.map((r, i) => `<li class="${r.temp < MIN_TEMP ? 'under' : ''}"><b>${r.temp}°C</b><span>${esc(r.room)}<br>${when(r.at)}</span><button type="button" data-drop="${i}" aria-label="Remove the ${esc(r.room)} reading">Remove</button></li>`).join('')}</ul>`
  : '';

const screens = {
  start: () => `<h1>Is your rental too cold?</h1>
    <p>Landlords who pay for the heat must keep every room at ${MIN_TEMP}°C or warmer from October 1 to May 15.</p>
    ${inSeason(now()) ? '' : `<p class="note">Today is outside those dates, so the ${MIN_TEMP}°C rule does not apply right now.</p>`}
    <p>Report it here, then follow what happens until your home is warm.</p>
    ${go('kind', 'Start a report')}
    <p class="danger"><b>Smell gas, or is a carbon monoxide alarm sounding?</b> Get outside, then call 911.</p>`,

  kind: () => `<h1>What is the heat doing?</h1>
    <p>The City handles these two differently, so pick the closest one.</p>
    ${choice('kind', 'none', 'No heat at all', 'City aims to contact you within 24 hours')}
    ${choice('kind', 'low', 'Some heat, but still cold', 'City aims to contact you within 5 days')}`,

  payer: () => `<h1>Who pays for your heating?</h1>
    ${choice('payer', 'landlord', 'My landlord', 'It is included in the rent')}
    ${choice('payer', 'me', 'I do', 'I pay the gas or electricity bill for it')}
    ${choice('payer', 'unsure', 'I am not sure', 'You can still report. An officer can check.')}`,

  'not-covered': () => `<h1>The ${MIN_TEMP}°C rule may not cover you</h1>
    <p>It only applies when the landlord normally pays for the heat.</p>
    <p>If the heating equipment is broken, tell your landlord in writing. You can also call 311 and ask about a repair.</p>
    ${go('payer', 'Change my answer')}`,

  told: () => `<h1>Have you told your landlord?</h1>
    <p>The City asks you to do this first and give them 24 hours.</p>
    ${choice('told', 'over', 'Yes, more than 24 hours ago')}
    ${choice('told', 'under', 'Yes, in the last 24 hours')}
    ${choice('told', 'no', 'Not yet', 'We will write the message for you')}`,

  'tell-landlord': () => `<h1>Send this to your landlord</h1>
    <p>A text or email is best, because it shows when you asked.</p>
    <label for="msg">Message (you can edit it)</label>
    <textarea id="msg" rows="13">${esc(landlordMessage(s))}</textarea>
    <button class="main" type="button" data-act="copy">Copy the message</button>
    <button class="plain" type="button" data-act="told-now">I have sent it</button>
    <p id="copied" role="status"></p>`,

  wait: () => `<h1>You can report this from ${when(reportable(new Date(s.toldAt)))}</h1>
    <p>That gives your landlord 24 hours to reply. Your answers are saved on this phone.</p>
    <p>Until then, write down how cold it gets.</p>
    ${go('readings', 'Add a temperature')}
    <p class="note">Is someone in your home very young, elderly or ill? Call 311 now and say so.</p>`,

  readings: () => `<h1>How cold is it?</h1>
    <p>Optional, but it shows what your home was like before an officer arrives. Hold a thermometer at about chest height (1.5 m).</p>
    ${readingList()}
    <form id="reading"><div><label for="room">Room</label><select id="room"><option>Bedroom</option><option>Living room</option><option>Kitchen</option><option>Bathroom</option></select></div>
    <div><label for="temp">Temperature, °C</label><input id="temp" inputmode="decimal" autocomplete="off" aria-describedby="temp-err"></div>
    <button class="plain" type="submit">Add reading</button><p id="temp-err" role="alert"></p></form>
    ${s.toldAt && now() < reportable(new Date(s.toldAt)) ? go('wait', 'Done for now') : go(s.back.at(-1) === 'review' ? 'review' : 'contact', s.readings.length ? 'Continue' : 'Continue without a reading')}`,

  contact: () => `<h1>How should the officer reach you?</h1>
    <p>We will send every update the same way.</p>
    ${choice('contact', 'text', 'Text me')}${choice('contact', 'call', 'Call me')}${choice('contact', 'email', 'Email me')}`,

  review: () => { const c = coldest(s.readings); return `<h1>Check your report</h1>
    <dl>
    <div><dt>Problem</dt><dd>${STANDARD[s.kind].label}</dd>${go('kind', 'Change', 'link')}</div>
    <div><dt>Address</dt><dd>Unit 4, 100 Example Street<br><small>Made up for this prototype</small></dd></div>
    <div><dt>Landlord told</dt><dd>${when(s.toldAt)}</dd>${go('told', 'Change', 'link')}</div>
    <div><dt>Coldest reading</dt><dd>${c ? `${c.temp}°C, ${esc(c.room.toLowerCase())}` : 'None added'}</dd>${go('readings', 'Change', 'link')}</div>
    <div><dt>Updates by</dt><dd>${{ text: 'Text', call: 'Phone call', email: 'Email' }[s.contact]}</dd>${go('contact', 'Change', 'link')}</div>
    </dl>
    <button class="main" type="button" data-act="send">Send report</button>
    <p class="fine">This is a prototype. Pressing the button sends nothing.</p>`; },

  track: () => track(),
};

function track() {
  const sent = new Date(s.sentAt), d = deadlines(s.kind, sent), std = STANDARD[s.kind];
  const line = (state, title, body) => `<li class="${state}"><b>${title}</b><span>${body}</span></li>`;
  const contactBy = `An officer should contact you by <strong>${when(d.contact)}</strong>`;
  const visitBy = d.visit ? `For no heat, an officer should visit by <strong>${when(d.visit)}</strong>` : 'The City does not publish a visit time for low heat. The officer should give you one when they contact you.';
  const head = {
    sent: ['Report sent', contactBy],
    late: ['The City is late', `Nobody contacted you within ${std.contactText}. You did nothing wrong, and you do not need to report it again.`],
    escalated: ['A supervisor has your report', 'In a finished service, you would see their name and phone number here.'],
    visit: ['An officer is coming', 'They will check the temperature. You can ask them to measure every room that is cold.'],
    decided: ['Your landlord has been ordered to fix it', `Deadline: ${std.fix}.`],
    fixed: ['Your landlord says it is fixed', 'We will not close this report until you have had a chance to answer.'],
    closed: ['Report closed', 'You told us your home is warm. If it gets cold again, reopen this report and keep your history.'],
  }[s.stage];
  const order = ['sent', 'late', 'escalated', 'visit', 'decided', 'fixed', 'closed'];
  const at = order.indexOf(s.stage), past = x => at > order.indexOf(x);
  return `<p class="ref">Report EXAMPLE-0417${s.reopened ? ' (reopened)' : ''}</p><h1>${head[0]}</h1><p>${head[1]}</p>
    ${s.stage === 'late' ? '<button class="main" type="button" data-act="escalate">Ask a supervisor to step in</button>' : ''}
    ${s.stage === 'decided' ? `<div class="letter"><b>What we found</b><p>Example: bedroom 16.5°C, living room 18°C.</p><b>What we decided</b><p>This is below ${MIN_TEMP}°C, so it breaks the bylaw. We ordered your landlord to fix it.</p><b>If you disagree</b><p>Ask for a supervisor to review this, or make a complaint about how it was handled.</p></div>` : ''}
    ${s.stage === 'fixed' ? `<h2>Is your home warm now?</h2><button class="main" type="button" data-act="warm">Yes, it is warm</button><button class="cold" type="button" data-act="still-cold">No, still cold</button>` : ''}
    ${s.stage === 'closed' ? '<button class="cold" type="button" data-act="still-cold">It is cold again</button>' : ''}
    <h2>What happens next</h2>
    <ol class="steps">
    ${line('done', 'You sent the report', when(sent))}
    ${line(past('escalated') ? 'done' : s.stage === 'late' ? 'late' : 'next', 'An officer contacts you', past('escalated') ? 'Done' : s.stage === 'late' ? `Should have happened by <strong>${when(d.contact)}</strong>` : contactBy)}
    ${line(past('visit') ? 'done' : s.stage === 'visit' ? 'next' : 'todo', 'An officer visits', past('visit') ? 'Done' : visitBy)}
    ${line(past('decided') ? 'done' : s.stage === 'decided' ? 'next' : 'todo', 'You get the decision in writing', past('visit') ? 'Sent to you' : 'You will be told what was found, what was decided and why.')}
    ${line(s.stage === 'closed' ? 'done' : s.stage === 'fixed' ? 'next' : 'todo', 'You confirm it is warm', 'We ask you before closing the report.')}
    </ol>`;
}

// The grey box under the phone moves the story along. It is not part of the design.
function demo() {
  const moves = s.screen === 'wait' ? [['ready', 'Skip to when you can report']]
    : s.screen !== 'track' ? []
    : { sent: [['late', 'Skip ahead: nobody contacts you'], ['visit', 'Skip ahead: an officer contacts you']], escalated: [['visit', 'Skip ahead: an officer contacts you']], visit: [['decided', 'Skip ahead: after the visit']], decided: [['fixed', 'Skip ahead: landlord says it is fixed']] }[s.stage] || [];
  const box = $('#demo');
  box.hidden = !moves.length;
  box.innerHTML = moves.length ? `<p><b>Prototype controls</b> Time does not really pass here, so jump ahead:</p>${moves.map(([v, t]) => `<button type="button" data-move="${v}">${t}</button>`).join('')}` : '';
}

function render(focus = true) {
  if (!screens[s.screen]) s = fresh();
  $('#app').innerHTML = (s.back.length && s.screen !== 'track' ? '<button class="back" type="button" data-act="back">Back</button>' : '') + screens[s.screen]();
  demo(); save();
  if (focus) { const h = $('#app h1'); h.tabIndex = -1; h.focus({ preventScroll: true }); scrollTo(0, 0); }
}
const show = screen => { s.back.push(s.screen); s.screen = screen; render(); };

const afterTold = () => { const step = nextStep({ payer: s.payer, toldAt: s.toldAt && new Date(s.toldAt) }, now()); show(step === 'ready' ? 'readings' : step); };
const set = {
  kind(v) { s.kind = v; show(s.back.at(-1) === 'review' ? 'review' : 'payer'); },
  payer(v) { s.payer = v; show(v === 'me' ? 'not-covered' : 'told'); },
  told(v) { s.toldAt = v === 'no' ? null : now().getTime() - (v === 'over' ? 26 : 6) * HOUR; afterTold(); },
  contact(v) { s.contact = v; show('review'); },
};
const act = {
  back() { s.screen = s.back.pop() || 'start'; render(); },
  async copy() {
    const box = $('#msg');
    try { await navigator.clipboard.writeText(box.value); $('#copied').textContent = 'Copied. Paste it into a text or email.'; }
    catch { box.select(); $('#copied').textContent = 'Press copy on the selected text.'; }
  },
  'told-now'() { s.toldAt = now().getTime(); show('wait'); },
  send() { s.sentAt = now().getTime(); s.stage = 'sent'; s.back = []; s.screen = 'track'; render(); },
  escalate() { s.stage = 'escalated'; render(); },
  warm() { s.stage = 'closed'; render(); },
  'still-cold'() { s.reopened++; s.stage = 'escalated'; render(); },
};
const move = {
  ready() { s.skip += Math.max(0, reportable(new Date(s.toldAt)) - now()); show('readings'); },
  late() { s.skip += deadlines(s.kind, new Date(s.sentAt)).contact - now() + HOUR; s.stage = 'late'; render(); },
  visit() { s.skip += 3 * HOUR; s.stage = 'visit'; render(); },
  decided() { s.skip += 20 * HOUR; s.stage = 'decided'; render(); },
  fixed() { s.skip += 20 * HOUR; s.stage = 'fixed'; render(); },
};

document.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.id === 'restart') { s = fresh(); render(); }
  else if (b.dataset.set) set[b.dataset.set](b.dataset.value);
  else if (b.dataset.go) show(b.dataset.go);
  else if (b.dataset.act) act[b.dataset.act]();
  else if (b.dataset.move) move[b.dataset.move]();
  else if (b.dataset.drop) { s.readings.splice(+b.dataset.drop, 1); render(); }
});
document.addEventListener('submit', e => {
  e.preventDefault();
  const temp = parseTemp($('#temp').value);
  if (temp === null) { $('#temp-err').textContent = 'Enter a temperature in Celsius, such as 17.5'; $('#temp').focus(); return; }
  s.readings.push({ room: $('#room').value, temp, at: now().getTime() });
  render(false); $('#temp').focus();
});
render(false);
