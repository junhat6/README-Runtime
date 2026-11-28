#!/usr/bin/env node
// The same chart driven by the same views (#12), drawn two ways: SVG attributes bound as CSS
// properties (test/fixtures/ui/svg-chart.jsx) and HTML elements positioned with style (below;
// the same shapes, but CSS borders cannot draw the SVG's dash pattern, so the pictures are close,
// not identical). Per card: size, display elements and @container rules; per engine and repeat:
// first render (clock pinned at the last step) and the running card's CPU over a window, the
// working set, and Chromium's style recalculation time. Methods as in bench/state.mjs.
//
//   node bench/svg-vs-html.mjs   (env: BENCH_ENGINES, BENCH_REPEAT, BENCH_WINDOW_MS, BENCH_OUT)
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { chromium, firefox, webkit } from 'playwright';
import { ROOT, WORK, processTree, treeTotals, round, median, writeJson, environment, sizes } from './common.mjs';
import { generate } from '../src/generate.js';

const ENGINES = (process.env.BENCH_ENGINES ?? 'chromium,firefox,webkit').split(',');
const REPEAT = Number(process.env.BENCH_REPEAT ?? 3);
const WINDOW_MS = Number(process.env.BENCH_WINDOW_MS ?? 5000);
const DIR = path.join(WORK, 'svg-vs-html');
fs.mkdirSync(DIR, { recursive: true });

const HTML_CHART = `export default function HtmlChart({ dx, dy, sel, hits }) {
  // each number follows one view: a centre is placed, then the shape is centred on it
  const at = (left, top) => ({ position: 'absolute', left, top, width: 0, height: 0 });
  const centred = (s) => ({ position: 'absolute', transform: 'translate(-50%, -50%)', ...s });
  return (
    <div style={{ position: 'relative', width: 320, height: 150, background: '#f3f5f7', overflow: 'hidden' }}>
      <div style={{ position: 'absolute', left: 20, top: 140 - dy, width: 18, height: dy, borderRadius: 3, background: '#2a7' }} />
      <div style={{ position: 'absolute', left: 44, top: 140 - hits * 2, width: 18, height: hits * 2, background: '#c63' }} />
      <div style={at(70 + dx, 30 + dy / 2)}><div style={centred({ width: 8 + sel * 4, height: 8 + sel * 4, borderRadius: '50%', opacity: (5 + sel * 3) / 20, background: '#36c' })} /></div>
      <div style={at(250, 75)}><div style={centred({ width: 20 + dx / 4, height: 24, boxSizing: 'border-box', borderRadius: '50%', borderStyle: 'dashed', borderColor: '#535', borderWidth: 1 + sel })} /></div>
      <div style={{ position: 'absolute', left: 240, top: 10, fontSize: 10 + sel * 2, color: '#333', fontFamily: 'sans-serif' }}>size</div>
    </div>
  );
}
`;
fs.writeFileSync(path.join(DIR, 'html-chart.jsx'), HTML_CHART);
fs.copyFileSync(path.join(ROOT, 'test/fixtures/ui/svg-chart.jsx'), path.join(DIR, 'svg-chart.jsx'));

const wasm = fs.readFileSync(path.join(ROOT, 'examples/mockcraft/logic.wasm'));
const views = { dx: 'view_dx', dy: 'view_dy', sel: 'view_sel', hits: 'view_hits' };
const cards = {};
for (const kind of ['svg', 'html']) {
  const r = await generate(wasm, { export: 'step', init: 1536, steps: 160, loops: 'infinite', cwd: DIR, ui: { entry: `${kind}-chart.jsx`, views } });
  fs.writeFileSync(path.join(DIR, `${kind}.svg`), r.svg);
  cards[kind] = { file: `${kind}.svg`, N: 160, ...sizes(Buffer.from(r.svg)), displayElements: r.perf.report.displayElements, containerRules: r.perf.report.containerRules, variants: r.ui.discrete.length, uiElements: r.ui.elements };
  console.log(kind, JSON.stringify(cards[kind]));
}

const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/blank') { res.writeHead(200, { 'Content-Type': 'text/html' }); return res.end('<!doctype html><body style="margin:0">'); }
  const m = /^\/(live|last)\/(\w+)\.svg$/.exec(u.pathname);
  if (!m || !cards[m[2]]) { res.writeHead(404); return res.end(); }
  let svg = fs.readFileSync(path.join(DIR, `${m[2]}.svg`), 'utf8');
  if (m[1] === 'last') svg = svg.replace(/animation:rrclk [^}]*\}/, `--rt:${cards[m[2]].N}}`);
  res.writeHead(200, { 'Content-Type': 'image/svg+xml', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox", 'Cache-Control': 'no-store' });
  res.end(svg);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const origin = `http://127.0.0.1:${server.address().port}`;

const TYPES = { chromium, firefox, webkit };
const OPTS = { firefox: { firefoxUserPrefs: { 'ui.prefersReducedMotion': 0 } }, chromium: { args: ['--force-prefers-no-reduced-motion'] }, webkit: {} };
async function cpuWindow(browser, page, pid, engine) {
  const a = treeTotals(processTree(pid));
  const t0 = performance.now();
  if (engine === 'chromium') await browser.startTracing(page, { categories: ['devtools.timeline', 'disabled-by-default-devtools.timeline', 'blink'] });
  await page.waitForTimeout(WINDOW_MS);
  let styleMsPerS = null;
  if (engine === 'chromium') {
    const ev = (JSON.parse((await browser.stopTracing()).toString()).traceEvents ?? []).filter((e) => e.ph === 'X' && e.name === 'UpdateLayoutTree');
    styleMsPerS = round(ev.reduce((s, e) => s + e.dur, 0) / 1000 / (WINDOW_MS / 1000), 1);
  }
  const b = treeTotals(processTree(pid));
  const secs = (performance.now() - t0) / 1000;
  return { cpuPercent: a && b ? round((b.cpuMs - a.cpuMs) / 10 / secs, 1) : null, workingSetMB: b ? round(b.ws / 2 ** 20, 0) : null, styleMsPerS };
}

const results = { environment: environment(), windowMs: WINDOW_MS, repeat: REPEAT, cards, engines: {} };
for (const engine of ENGINES) {
  const launched = await TYPES[engine].launchServer(OPTS[engine]);
  const browser = await TYPES[engine].connect(launched.wsEndpoint());
  const pid = launched.process().pid;
  const out = { version: browser.version(), runs: { svg: [], html: [] } };
  results.engines[engine] = out;
  const page = await (await browser.newContext({ viewport: { width: 860, height: 520 }, reducedMotion: 'no-preference' })).newPage();
  for (let i = 0; i < REPEAT; i++) {
    for (const kind of i % 2 ? ['html', 'svg'] : ['svg', 'html']) {
      await page.goto(`${origin}/blank`);
      const firstRenderMs = round(await page.evaluate(async (src) => {
        const img = new Image();
        const t0 = performance.now();
        img.src = src;
        document.body.append(img);
        await img.decode().catch(() => {});
        await new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(res)));
        return performance.now() - t0;
      }, `${origin}/last/${kind}.svg?${i}`), 0);
      await page.goto(`${origin}/blank`);
      await page.evaluate((src) => { const img = new Image(); img.src = src; document.body.append(img); }, `${origin}/live/${kind}.svg?${i}`);
      await page.waitForTimeout(1500);
      const r = { firstRenderMs, ...(await cpuWindow(browser, page, pid, engine)) };
      out.runs[kind].push(r);
      console.log(engine, kind, i, JSON.stringify(r));
    }
  }
  out.median = Object.fromEntries(['svg', 'html'].map((k) => [k, Object.fromEntries(['firstRenderMs', 'cpuPercent', 'workingSetMB', 'styleMsPerS'].map((f) => [f, out.runs[k].every((r) => r[f] == null) ? null : median(out.runs[k].map((r) => r[f]))]))]));
  await browser.close().catch(() => {});
  await launched.close().catch(() => {});
}
server.close();
writeJson(process.env.BENCH_OUT ?? 'svg-vs-html.json', results);
console.log(JSON.stringify(Object.fromEntries(Object.entries(results.engines).map(([e, v]) => [e, v.median]))));
