/**
 * The roadmap: https://maintra.me/roadmap, a road climbing a mountain, one milestone at a time.
 *
 *   node tools/genroadmap.mjs .
 *   node tools/genchrome.mjs .     (the header, footer, section index and language menu)
 *
 * Writes roadmap.html in English and <code>/roadmap.html in each language that has a dictionary
 * in tools/roadmap/i18n/. The words live in the dictionaries, never in the HTML.
 *
 * The page has two halves. The drive: a topographic map drawn here, the same on every build (a
 * seeded generator, no randomness at run time), with a road switchbacking up it; scrolling moves
 * a camera along the road (assets/home/roadmap.js), pulling back between milestones and closing
 * in on each. The list: every milestone as plain text under the map, which is what a screen
 * reader, a search engine, a visitor without JavaScript or with reduced motion reads.
 *
 * The road's order is the dictionaries' order: stages from the nearest (bottom of the map) to the
 * fog (the top), milestones in each in the order given.
 */
import { readFileSync, writeFileSync, readdirSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';

const SITE = process.argv[2] ?? '.';
const read = (p) => readFileSync(join(SITE, p), 'utf8').replace(/\r\n/g, '\n');
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const hashOf = (p) => createHash('sha256').update(read(p)).digest('hex').slice(0, 8);
// roadmap.js loads roadmap3d.js only where WebGL is there: stamp that import with the module's
// hash first, so a new 3D view reaches a cached page (the homepage's modules do the same)
{
  const f = 'assets/home/roadmap.js';
  const src = read(f);
  const re = /import\('\.\/roadmap3d\.js(\?v=[0-9a-f]+)?'\)/;
  if (!re.test(src)) throw new Error(`${f} no longer imports ./roadmap3d.js`);
  writeFileSync(join(SITE, f), src.replace(re, `import('./roadmap3d.js?v=${hashOf('assets/home/roadmap3d.js')}')`), 'utf8');
}
const asset = (p) => `/${p}?v=${createHash('sha256').update(read(p)).digest('hex').slice(0, 8)}`;

const codes = readdirSync(join(SITE, 'tools/roadmap/i18n'))
  .filter((f) => f.endsWith('.json'))
  .map((f) => f.slice(0, -5))
  .sort((a, b) => (a === 'en' ? -1 : b === 'en' ? 1 : a.localeCompare(b)));
const dicts = Object.fromEntries(codes.map((c) => [c, JSON.parse(read(`tools/roadmap/i18n/${c}.json`))]));

// All or nothing, as the site's other dictionaries: the same keys, stages and milestones.
const shape = (d) => JSON.stringify([Object.keys(d).sort(), Object.keys(d.ui).sort(), d.stages.map((s) => [s.id, s.items.map((i) => i.id)])]);
for (const c of codes) {
  if (shape(dicts[c]) !== shape(dicts.en)) throw new Error(`tools/roadmap/i18n/${c}.json: not the same shape as en.json`);
  if (/[—]/.test(JSON.stringify(dicts[c]))) throw new Error(`tools/roadmap/i18n/${c}.json: a long dash`);
}

// ------------------------------------------------------------------ the map
// One world, 2400 × 3200 units, north up. The road starts at the bottom (2.0, where the reader
// is) and climbs in switchbacks to the summit; the mountains sit around and between its bends.
const W = 2400;
const H = 3200;

let seed = 20261117;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);

// Catmull-Rom through points, as cubic Béziers
function smooth(pts, closed = false) {
  const p = closed ? [pts[pts.length - 1], ...pts, pts[0], pts[1]] : [pts[0], ...pts, pts[pts.length - 1]];
  let d = `M${pts[0][0].toFixed(1)},${pts[0][1].toFixed(1)}`;
  for (let i = 1; i < p.length - 2; i++) {
    const [p0, p1, p2, p3] = [p[i - 1], p[i], p[i + 1], p[i + 2]];
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += `C${c1[0].toFixed(1)},${c1[1].toFixed(1)} ${c2[0].toFixed(1)},${c2[1].toFixed(1)} ${p2[0].toFixed(1)},${p2[1].toFixed(1)}`;
  }
  return closed ? `${d}Z` : d;
}

const ROAD = [
  [300, 3150], [640, 3040], [1180, 3010], [1720, 2960], [2050, 2800], [2010, 2590], [1640, 2470],
  [1060, 2430], [580, 2330], [400, 2120], [600, 1930], [1120, 1880], [1700, 1830], [2050, 1660],
  [1980, 1420], [1500, 1320], [900, 1270], [470, 1120], [460, 880], [800, 740], [1380, 700],
  [1820, 560], [1880, 340], [1560, 190],
];
const roadD = smooth(ROAD);

// A mountain: rings of a noisy radius, tighter towards the top. Peaks rise to the north.
function mountain(cx, cy, R, rings) {
  const harm = Array.from({ length: 4 }, (_, k) => ({ a: (0.06 + rnd() * 0.1) / (k + 1), f: k + 2, ph: rnd() * Math.PI * 2 }));
  const lean = [(rnd() - 0.5) * 0.25 * R, (rnd() - 0.5) * 0.25 * R];
  const out = [];
  for (let k = 0; k < rings; k++) {
    const t = k / rings;
    const r = R * (1 - t) ** 0.9;
    if (r < 14) break;
    const pts = [];
    for (let j = 0; j < 36; j++) {
      const a = (j / 36) * Math.PI * 2;
      const n = 1 + harm.reduce((s, h) => s + h.a * Math.sin(h.f * a + h.ph + t * 1.6), 0);
      pts.push([cx + lean[0] * t + Math.cos(a) * r * n, cy + lean[1] * t + Math.sin(a) * r * n * 0.82]);
    }
    out.push({ d: smooth(pts, true), index: k % 4 === 0, level: k });
  }
  const top = [cx + lean[0], cy + lean[1]];
  const height = Math.round((900 + (1 - cy / H) * 2300 + R * 1.4) / 10) * 10;
  return { rings: out, top, height };
}

// Where the mountains stand: inside the switchbacks and along the edges, the big ones up north.
const PEAKS = [
  [1250, 2730, 300], [2300, 3000, 260], [60, 2700, 340], [1220, 2150, 330], [2260, 2250, 300],
  [80, 1700, 300], [1250, 1580, 320], [2300, 1150, 330], [700, 1020, 220], [1150, 990, 230],
  [80, 520, 380], [1120, 420, 360], [2250, 380, 360], [1650, 1050, 220], [500, 2750, 200],
  [1900, 2150, 160], [2000, 860, 180],
];
const mountains = PEAKS.map(([x, y, r]) => mountain(x, y, r, Math.round(r / 26) + 2));

// Every ring of every mountain, lowest first, each filled with its height's shade: one opaque
// layer per level, so where two mountains meet, the higher ground is the one that shows.
const topo = mountains
  .flatMap((m) => m.rings)
  .sort((a, b) => a.level - b.level)
  .map((r) => `<path d="${r.d}" style="--l:${r.level}"${r.index ? ' class="ix"' : ''}/>`)
  .join('');

const fmt = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
const grid = [];
for (let x = 400; x < W; x += 400) grid.push(`<path d="M${x},0V${H}"/>`);
for (let y = 400; y < H; y += 400) grid.push(`<path d="M0,${y}H${W}"/>`);

const mapSvg = (d) => `<svg class="rm-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="${esc(d.ui.map)}">
  <rect class="rm-ground" width="${W}" height="${H}"/>
  <g class="rm-grid">${grid.join('')}</g>
  <g class="rm-topo">${topo}</g>
  <g class="rm-peaks">${mountains
    .filter((m) => m.rings.length > 6)
    .map((m) => `<g transform="translate(${m.top[0].toFixed(0)} ${m.top[1].toFixed(0)})"><path d="M0,-9L8,5H-8Z"/><text y="26">${fmt(m.height)}</text></g>`)
    .join('')}</g>
  <g class="rm-road">
    <path class="casing" d="${roadD}"/>
    <path class="asphalt" d="${roadD}"/>
    <path class="dash" d="${roadD}"/>
    <path class="driven" id="rm-driven" d="${roadD}"/>
    <path class="line" id="rm-road" d="${roadD}"/>
  </g>
  <g class="rm-car" id="rm-car"><circle r="20"/><path d="M0,-11L8,7L0,3L-8,7Z"/></g>
  <g class="rm-pins" id="rm-pins"></g>
</svg>`;

// ------------------------------------------------------------------ the page
// The stops in order: where the reader is, every milestone, the summit. Each knows its place
// on the road as a share of its length, stages spaced out with a gap between them.
function stops(d) {
  const out = [{ id: 'start', stage: 'start', chip: d.start.chip, title: d.start.title, body: d.start.body, link: d.start.link, href: 'updates', f: 0.012 }];
  const bands = [[0.07, 0.3], [0.35, 0.57], [0.62, 0.79], [0.84, 0.965]];
  d.stages.forEach((s, si) => {
    const [a, b] = bands[si];
    s.items.forEach((it, k) => {
      out.push({ id: it.id, stage: s.id, chip: s.id === 'ideas' ? d.ui.idea : s.name, title: it.title, body: it.body, f: a + ((b - a) * k) / Math.max(1, s.items.length - 1) });
    });
  });
  out.push({ id: 'summit', stage: 'end', chip: d.end.chip, title: d.end.title, body: d.end.body, link: d.end.link, href: 'support', f: 1 });
  return out;
}

const pageUrl = (code, name) => (code === 'en' ? `/${name}.html` : `/${code}/${name}.html`);

function page(code) {
  const d = dicts[code];
  const all = stops(d);
  const data = {
    stops: all.map((s) => ({ ...s, href: s.href ? pageUrl(code, s.href) : undefined })),
    stages: d.stages.map((s) => ({ id: s.id, name: s.name })),
    ui: d.ui,
    // the land for the 3D view: the road's points and the mountains, in map units
    road: ROAD,
    peaks: PEAKS,
  };
  // numbered on from stage to stage, as the pins on the map are
  let before = 0;
  const list = d.stages
    .map(
      (s) => `      <h2 id="${s.id}">${esc(s.name)}</h2>
      <p class="muted">${esc(s.note)}</p>
      <ol class="rm-list" style="counter-reset: li ${(before += s.items.length) - s.items.length}">
${s.items.map((it) => `        <li id="m-${it.id}"><strong>${esc(it.title)}</strong> ${esc(it.body)}</li>`).join('\n')}
      </ol>`,
    )
    .join('\n\n');
  return `<!DOCTYPE html>
<html lang="${code}">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${esc(d.title)} · Maintra</title>
  <meta name="description" content="${esc(d.desc)}" />
  <meta property="og:type" content="article" />
  <meta property="og:site_name" content="Maintra" />
  <meta property="og:title" content="${esc(d.title)} · Maintra" />
  <meta property="og:description" content="${esc(d.desc)}" />
  <meta property="og:url" content="https://maintra.me${pageUrl(code, 'roadmap')}" />
  <meta property="og:image" content="https://maintra.me/assets/home/og/${code}.jpg" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="theme-color" content="#0B0B0A" />
  <link rel="stylesheet" href="${asset('assets/home/roadmap.css')}" />
  <script type="module" src="${asset('assets/home/roadmap.js')}"></script>
<!-- chrome:head --><!-- /chrome:head -->
</head>
<body>
<!-- chrome:top --><!-- /chrome:top -->
<main id="main" class="doc">
  <header class="doc-head">
    <h1 class="h1">${esc(d.title)}</h1>
    <p class="lede">${esc(d.lede)}</p>
  </header>
  <section class="rm-drive" aria-label="${esc(d.ui.map)}">
    <div class="rm-stage">
      ${mapSvg(d)}
      <div class="rm-mist" aria-hidden="true"></div>
      <a class="rm-skip" href="#rm-list">${esc(d.ui.skip)}</a>
      <div class="rm-hud">
        <button class="rm-over" type="button" data-over="${esc(d.ui.overview)}" data-back="${esc(d.ui.back)}">${esc(d.ui.overview)}</button>
      </div>
      <ol class="rm-rail" aria-hidden="true">${d.stages.map((s) => `<li data-stage="${s.id}"><span>${esc(s.name)}</span></li>`).join('')}</ol>
      <div class="rm-card" aria-hidden="true">
        <p class="rm-meta"><span class="rm-chip"></span><span class="rm-count"></span></p>
        <h3 class="rm-title"></h3>
        <p class="rm-body"></p>
        <a class="rm-link" hidden></a>
        <div class="rm-nav">
          <button class="rm-prev" type="button" aria-label="${esc(d.ui.prev)}"><svg viewBox="0 0 24 24"><path d="M15 4l-8 8 8 8"/></svg></button>
          <button class="rm-next" type="button" aria-label="${esc(d.ui.next)}"><svg viewBox="0 0 24 24"><path d="M9 4l8 8-8 8"/></svg></button>
        </div>
      </div>
      <p class="rm-hint" aria-hidden="true">${esc(d.ui.hint)}<svg viewBox="0 0 24 24"><path d="M5 8.5l7 7 7-7"/></svg></p>
    </div>
  </section>
  <script type="application/json" id="rm-data">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>
  <div class="doc-grid" id="rm-list">
    <!-- chrome:toc --><!-- /chrome:toc -->
    <article class="doc-body">
      <p class="lede">${esc(d.ui.list)}</p>
${list}
    </article>
  </div>
</main>
<!-- chrome:foot --><!-- /chrome:foot -->
</body>
</html>
`;
}

for (const code of codes) {
  if (code !== 'en') mkdirSync(join(SITE, code), { recursive: true });
  const file = code === 'en' ? 'roadmap.html' : `${code}/roadmap.html`;
  writeFileSync(join(SITE, file), page(code), 'utf8');
  console.log(file);
}
