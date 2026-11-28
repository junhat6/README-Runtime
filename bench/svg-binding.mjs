#!/usr/bin/env node
// Which SVG attributes can follow a view as CSS (#12)? For each case, an element keeps a
// different attribute value and gets the bound value from a CSS property, calc(var(--v) * k),
// with --v a registered <integer> as on a card (40, static or from a paused animation). It is
// compared, pixel for pixel, with the same element written with the expected attribute
// ("ref") and with the attribute it keeps ("base"):
//   yes      bound == ref != base   the property applies and follows the variable
//   no       bound == base          the property is ignored (the attribute wins)
//   differs  neither               applies, but draws differently from the attribute
// Two places: native SVG in the card, and inline <svg> inside the card's <foreignObject> HTML
// (where a React component's SVG ends up). As on GitHub: <img>, image/svg+xml, GitHub's CSP,
// JavaScript off, device pixel ratio 1.
//
//   node bench/svg-binding.mjs [--browsers chromium,firefox,webkit] [--out bench/results/svg-binding.json]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';
import { chromium, firefox, webkit } from 'playwright';
import { PNG } from 'pngjs';

const root = path.resolve(path.dirname(url.fileURLToPath(import.meta.url)), '..');
const arg = (name, dflt) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : dflt; };
const browsers = arg('browsers', 'chromium,firefox,webkit').split(',');
const out = arg('out', path.join(root, 'bench/results/svg-binding.json'));

// a 4x4 black PNG
const black = new PNG({ width: 4, height: 4 });
for (let i = 0; i < 16; i++) black.data[i * 4 + 3] = 255;
const PNG_URI = `data:image/png;base64,${PNG.sync.write(black).toString('base64')}`;
const S = 'fill="#000"';
// [id, element(attrs, style, uid), bound style, ref attrs, base attrs, html?]
const CASES = [
  ['circle cx', (a, s) => `<circle cy="50" r="12" ${S} ${a} ${s}/>`, 'cx: calc(var(--v) * 1px)', 'cx="40"', 'cx="75"'],
  ['circle cy', (a, s) => `<circle cx="50" r="12" ${S} ${a} ${s}/>`, 'cy: calc(var(--v) * 1px)', 'cy="40"', 'cy="75"'],
  ['circle r', (a, s) => `<circle cx="50" cy="50" ${S} ${a} ${s}/>`, 'r: calc(var(--v) * 0.5px)', 'r="20"', 'r="8"'],
  ['ellipse rx', (a, s) => `<ellipse cx="50" cy="50" ry="10" ${S} ${a} ${s}/>`, 'rx: calc(var(--v) * 1px)', 'rx="40"', 'rx="15"'],
  ['ellipse ry', (a, s) => `<ellipse cx="50" cy="50" rx="10" ${S} ${a} ${s}/>`, 'ry: calc(var(--v) * 1px)', 'ry="40"', 'ry="15"'],
  ['ellipse cx', (a, s) => `<ellipse cy="50" rx="12" ry="8" ${S} ${a} ${s}/>`, 'cx: calc(var(--v) * 1px)', 'cx="40"', 'cx="75"'],
  ['ellipse cy', (a, s) => `<ellipse cx="50" rx="12" ry="8" ${S} ${a} ${s}/>`, 'cy: calc(var(--v) * 1px)', 'cy="40"', 'cy="75"'],
  ['rect x', (a, s) => `<rect y="40" width="20" height="20" ${S} ${a} ${s}/>`, 'x: calc(var(--v) * 1px)', 'x="40"', 'x="70"'],
  ['rect y', (a, s) => `<rect x="40" width="20" height="20" ${S} ${a} ${s}/>`, 'y: calc(var(--v) * 1px)', 'y="40"', 'y="70"'],
  ['rect width', (a, s) => `<rect x="10" y="40" height="20" ${S} ${a} ${s}/>`, 'width: calc(var(--v) * 1px)', 'width="40"', 'width="15"'],
  ['rect height', (a, s) => `<rect x="40" y="10" width="20" ${S} ${a} ${s}/>`, 'height: calc(var(--v) * 1px)', 'height="40"', 'height="15"'],
  ['rect rx', (a, s) => `<rect x="20" y="20" width="60" height="60" ${S} ${a} ${s}/>`, 'rx: calc(var(--v) * 0.5px)', 'rx="20"', 'rx="0"'],
  ['rect ry', (a, s) => `<rect x="20" y="20" width="60" height="60" ${S} ${a} ${s}/>`, 'ry: calc(var(--v) * 0.5px)', 'ry="20"', 'ry="0"'],
  ['nested svg x', (a, s) => `<svg y="40" width="20" height="20" ${a} ${s}><rect width="20" height="20" ${S}/></svg>`, 'x: calc(var(--v) * 1px)', 'x="40"', 'x="70"'],
  ['nested svg width', (a, s) => `<svg x="10" y="10" height="40" viewBox="0 0 10 10" preserveAspectRatio="none" ${a} ${s}><rect width="10" height="10" ${S}/></svg>`, 'width: calc(var(--v) * 1px)', 'width="40"', 'width="15"'],
  ['image x', (a, s) => `<image href="${PNG_URI}" y="40" width="20" height="20" preserveAspectRatio="none" ${a} ${s}/>`, 'x: calc(var(--v) * 1px)', 'x="40"', 'x="70"'],
  ['foreignObject x', (a, s) => `<foreignObject y="40" width="20" height="20" ${a} ${s}><div xmlns="http://www.w3.org/1999/xhtml" style="width:20px;height:20px;background:#000"></div></foreignObject>`, 'x: calc(var(--v) * 1px)', 'x="40"', 'x="70"', false],
  ['use x', (a, s, u) => `<defs><rect id="${u}" width="20" height="20" ${S}/></defs><use href="#${u}" y="40" ${a} ${s}/>`, 'x: calc(var(--v) * 1px)', 'x="40"', 'x="70"'],
  ['text x', (a, s) => `<text y="60" font-size="24" font-family="sans-serif" ${S} ${a} ${s}>A</text>`, 'x: calc(var(--v) * 1px)', 'x="40"', 'x="70"'],
  ['line x1', (a, s) => `<line y1="10" x2="90" y2="90" stroke="#000" stroke-width="6" ${a} ${s}/>`, 'x1: calc(var(--v) * 1px)', 'x1="40"', 'x1="0"'],
  ['transform translate', (a, s) => `<rect width="20" height="20" ${S} ${a} ${s}/>`, 'transform: translate(calc(var(--v) * 1px), 40px)', 'transform="translate(40, 40)"', 'transform="translate(70, 40)"'],
  ['transform rotate', (a, s) => `<rect y="-5" width="40" height="10" ${S} ${a} ${s}/>`, 'transform: translate(50px, 50px) rotate(calc(var(--v) * 1deg))', 'transform="translate(50, 50) rotate(40)"', 'transform="translate(50, 50)"'],
  ['transform scale', (a, s) => `<rect width="10" height="10" ${S} ${a} ${s}/>`, 'transform: translate(30px, 30px) scale(calc(var(--v) / 20))', 'transform="translate(30, 30) scale(2)"', 'transform="translate(30, 30)"'],
  ['opacity', (a, s) => `<rect x="20" y="20" width="60" height="60" ${S} ${a} ${s}/>`, 'opacity: calc(var(--v) / 100)', 'opacity="0.4"', 'opacity="1"'],
  ['fill-opacity', (a, s) => `<rect x="20" y="20" width="60" height="60" ${S} ${a} ${s}/>`, 'fill-opacity: calc(var(--v) / 100)', 'fill-opacity="0.4"', 'fill-opacity="1"'],
  ['stroke-opacity', (a, s) => `<rect x="30" y="30" width="40" height="40" fill="none" stroke="#000" stroke-width="10" ${a} ${s}/>`, 'stroke-opacity: calc(var(--v) / 100)', 'stroke-opacity="0.4"', 'stroke-opacity="1"'],
  ['g opacity', (a, s) => `<g ${a} ${s}><rect x="20" y="20" width="60" height="60" ${S}/></g>`, 'opacity: calc(var(--v) / 100)', 'opacity="0.4"', 'opacity="1"'],
  ['circle stroke-width', (a, s) => `<circle cx="50" cy="50" r="25" fill="none" stroke="#000" ${a} ${s}/>`, 'stroke-width: calc(var(--v) * 0.25px)', 'stroke-width="10"', 'stroke-width="2"'],
  ['stroke-width', (a, s) => `<rect x="30" y="30" width="40" height="40" fill="none" stroke="#000" ${a} ${s}/>`, 'stroke-width: calc(var(--v) * 0.25px)', 'stroke-width="10"', 'stroke-width="2"'],
  ['stroke-dasharray', (a, s) => `<line x1="5" y1="50" x2="95" y2="50" stroke="#000" stroke-width="6" ${a} ${s}/>`, 'stroke-dasharray: calc(var(--v) * 0.25px)', 'stroke-dasharray="10"', 'stroke-dasharray="none"'],
  ['stroke-dashoffset', (a, s) => `<line x1="5" y1="50" x2="95" y2="50" stroke="#000" stroke-width="6" stroke-dasharray="20" ${a} ${s}/>`, 'stroke-dashoffset: calc(var(--v) * 0.25px)', 'stroke-dashoffset="10"', 'stroke-dashoffset="0"'],
  ['fill rgb()', (a, s) => `<rect x="20" y="20" width="60" height="60" ${a} ${s}/>`, 'fill: rgb(calc(var(--v) * 5), 0, 0)', 'fill="rgb(200, 0, 0)"', 'fill="#000"'],
  ['font-size', (a, s) => `<text x="10" y="80" font-family="sans-serif" ${S} ${a} ${s}>A</text>`, 'font-size: calc(var(--v) * 1px)', 'font-size="40"', 'font-size="12"'],
  ['d path() (static)', (a, s) => `<path stroke="#000" stroke-width="6" fill="none" ${a} ${s}/>`, "d: path('M 10 90 L 90 10')", 'd="M 10 90 L 90 10"', 'd="M 10 10 L 30 10"'],
];

const COLS = 7;
const CELL = 100;
const rows = Math.ceil(CASES.length / COLS);
const W = COLS * CELL, H = rows * CELL;
const at = (i) => ({ x: (i % COLS) * CELL, y: Math.floor(i / COLS) * CELL });

// kind: bound | ref | base; place: native | html; mode: static | animation
function card(kind, place, mode) {
  const cells = CASES.map(([, el, style, ref, base, html = true], i) => {
    const u = `u${i}`;
    if (place === 'html' && !html) return '';
    const shape = kind === 'bound' ? el(base, `style="${style}"`, u) : el(kind === 'ref' ? ref : base, '', u);
    const { x, y } = at(i);
    return place === 'native'
      ? `<svg x="${x}" y="${y}" width="${CELL}" height="${CELL}" overflow="hidden"><rect width="${CELL}" height="${CELL}" fill="#eee"/>${shape}</svg>`
      : `<svg xmlns="http://www.w3.org/2000/svg" width="${CELL}" height="${CELL}" style="position:absolute;left:${x}px;top:${y}px;overflow:hidden;background:#eee">${shape}</svg>`;
  }).join('\n');
  const value = mode === 'static' ? ':root{--v:40}' : mode === 'running' ? ':root{animation:rrk 2s linear infinite}@keyframes rrk{from{--v:0}to{--v:100}}' : ':root{animation:rrk 100s linear -40s paused}@keyframes rrk{from{--v:0}to{--v:100}}';
  const css = `@property --v{syntax:'<integer>';inherits:true;initial-value:0}${value}`;
  const body = place === 'native' ? cells
    : `<foreignObject width="${W}" height="${H}"><div xmlns="http://www.w3.org/1999/xhtml" style="position:relative;width:${W}px;height:${H}px">${cells}</div></foreignObject>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><style><![CDATA[${css}]]></style><rect width="${W}" height="${H}" fill="#fff"/>${body}</svg>`;
}

const docs = new Map();
for (const place of ['native', 'html']) for (const mode of ['static', 'animation']) for (const kind of ['bound', 'ref', 'base']) docs.set(`${place}-${mode}-${kind}`, card(kind, place, mode));
for (const place of ['native', 'html']) docs.set(`${place}-running-bound`, card('bound', place, 'running'));
const server = http.createServer((req, res) => {
  const m = /^\/(card|page)\/([\w-]+)\.(svg|html)$/.exec(new URL(req.url, 'http://x').pathname);
  if (!m || !docs.has(m[2])) { res.writeHead(404); res.end(); return; }
  if (m[1] === 'card') {
    res.writeHead(200, { 'Content-Type': 'image/svg+xml', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox", 'Cache-Control': 'no-cache' });
    res.end(docs.get(m[2]));
  } else {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(`<!doctype html><body style="margin:0;background:#fff"><img id="card" src="/card/${m[2]}.svg" width="${W}" height="${H}"></body>`);
  }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const origin = `http://127.0.0.1:${server.address().port}`;

const launchers = { chromium: () => chromium.launch(), firefox: () => firefox.launch(), webkit: () => webkit.launch() };
const crop = (png, i) => {
  const { x, y } = at(i);
  const px = [];
  for (let yy = y; yy < y + CELL; yy++) for (let xx = x; xx < x + CELL; xx++) { const o = (yy * png.width + xx) * 4; px.push(png.data[o], png.data[o + 1], png.data[o + 2]); }
  return px;
};
const diff = (a, b) => { let n = 0; for (let k = 0; k < a.length; k += 3) if (a[k] !== b[k] || a[k + 1] !== b[k + 1] || a[k + 2] !== b[k + 2]) n++; return n; };

const results = { date: new Date().toISOString().slice(0, 10), conditions: 'img, image/svg+xml, GitHub CSP, JavaScript off, DPR 1; --v is a registered <integer> (40)', browsers: {}, cases: CASES.map(([id]) => id) };
for (const b of browsers) {
  const browser = await launchers[b]();
  const context = await browser.newContext({ javaScriptEnabled: false, viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  const shots = {};
  for (const key of [...docs.keys()].filter((k) => !k.includes('running'))) {
    await page.goto(`${origin}/page/${key}.html`);
    await page.waitForTimeout(150);
    shots[key] = PNG.sync.read(await page.locator('#card').screenshot());
  }
  // running: a bound element must move while --v animates (style recomputed on every frame)
  const moving = {};
  for (const place of ['native', 'html']) {
    await page.goto(`${origin}/page/${place}-running-bound.html`);
    await page.waitForTimeout(300);
    const first = PNG.sync.read(await page.locator('#card').screenshot());
    await page.waitForTimeout(600);
    const second = PNG.sync.read(await page.locator('#card').screenshot());
    moving[place] = Object.fromEntries(CASES.map(([id, , , , , html = true], i) => [id, place === 'html' && !html ? null : diff(crop(first, i), crop(second, i)) > 0]).filter(([, v]) => v !== null));
  }
  const table = {};
  for (const place of ['native', 'html']) for (const mode of ['static', 'animation']) {
    const k = `${place}-${mode}`;
    table[k] = {};
    CASES.forEach(([id, , , , , html = true], i) => {
      if (place === 'html' && !html) return;
      const [bound, ref, base] = ['bound', 'ref', 'base'].map((kind) => crop(shots[`${k}-${kind}`], i));
      const dRef = diff(bound, ref), dBase = diff(bound, base);
      if (diff(ref, base) === 0) table[k][id] = { result: 'insensitive' };
      else table[k][id] = { result: dRef === 0 ? 'yes' : dBase === 0 ? 'no' : 'differs', ...(dRef && dBase ? { pixelsFromRef: dRef } : {}) };
    });
  }
  results.browsers[b] = { version: browser.version(), table, moving };
  await browser.close();
  console.log(`${b} ${browser.version()}`);
}
server.close();

// one line per case: yes / no per browser, native static first
const places = ['native-static', 'native-animation', 'html-static', 'html-animation'];
console.log(`\n${'case'.padEnd(22)} ${places.map((p) => browsers.map((b) => `${p.replace('-static', '').replace('-animation', '~')}:${b.slice(0, 2)}`).join(' ')).join(' | ')}`);
for (const [id] of CASES) {
  console.log(`${id.padEnd(22)} ${places.map((p) => browsers.map((b) => (results.browsers[b].table[p][id]?.result ?? '-').padEnd(9)).join(' ')).join(' | ')} | moves: ${browsers.map((b) => ['native', 'html'].map((pl) => (results.browsers[b].moving[pl][id] === undefined ? '-' : results.browsers[b].moving[pl][id] ? 'y' : 'n')).join('')).join(' ')}`);
}
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, `${JSON.stringify(results, null, 2)}\n`);
console.log(`\nwrote ${path.relative(root, out)}`);
