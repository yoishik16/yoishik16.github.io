// Builds index.html from template.html, experience.json and projects/*.json.
// To add a project: drop a JSON file in projects/ and run `node build.mjs`.
import { readFileSync as read, readdirSync, writeFileSync } from 'node:fs';

const at = p => new URL(p, import.meta.url);
const json = p => JSON.parse(read(at(p), 'utf8'));
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const links = p => p.links.map(([t, u]) => `<a href="${esc(u)}">${esc(t)}</a>`).join(' ');

const projects = readdirSync(at('projects/')).filter(f => f.endsWith('.json'))
  .map(f => json('projects/' + f)).sort((a, b) => b.order - a.order);

const chart = c => {
  const max = Math.max(...c.bars.map(b => b[1]));
  return `<div class="chart"><h4>${esc(c.title)}</h4>${c.bars.map(([l, v, hit]) =>
    `<div class="bar${hit ? ' hit' : ''}"><span>${esc(l)}</span><b>${v}${esc(c.unit)}</b><i style="width:${(v / max * 100).toFixed(1)}%"></i></div>`).join('')}<p>${esc(c.note)}</p></div>`;
};

const featured = p => `<article id="${esc(p.id)}"><div class="head"><h3>${esc(p.name)}</h3><p class="lead">${esc(p.summary)}</p></div>
<div class="body"><dl>${p.points.map(([t, d]) => `<div><dt>${esc(t)}</dt><dd>${esc(d)}</dd></div>`).join('')}</dl>${p.map ? read(at('parts-map.html'), 'utf8') : p.chart ? chart(p.chart) : ''}</div>
<p class="meta"><span>${esc(p.context)}, ${esc(p.year)}</span><span>${esc(p.stack)}</span>${links(p)}</p></article>`;

const small = p => `<li id="${esc(p.id)}"><h3>${esc(p.name)}</h3><div><p>${esc(p.summary)}</p><p class="meta"><span>${esc(p.context)}, ${esc(p.year.toLowerCase())}</span><span>${esc(p.stack)}</span>${links(p)}</p></div></li>`;

const job = j => `<article class="job"><div><h3>${esc(j.org)}</h3><p>${esc(j.role)}</p><p>${esc(j.when)}</p></div><ul>${j.points.map(x => `<li>${esc(x)}</li>`).join('')}</ul></article>`;

// Each project gets a tile at the top of the section; `short` is its label.
// field.js fills the tile with the output of a small untrained network seeded by the project's id.
const tile = p => `<a href="#${esc(p.id)}"><canvas aria-hidden="true"></canvas><span>${esc(p.short || p.name)}</span></a>`;

const fill = {
  DOCK: projects.map(tile).join(''),
  FEATURED: projects.filter(p => p.featured).map(featured).join('\n'),
  MORE: `<ul class="more">${projects.filter(p => !p.featured).map(small).join('\n')}</ul>`,
  JOBS: json('experience.json').map(job).join('\n'),
};
writeFileSync(at('index.html'), read(at('template.html'), 'utf8').replace(/<!--([A-Z]+)-->/g, (_, k) => fill[k]));
console.log(`Built index.html with ${projects.length} projects`);
