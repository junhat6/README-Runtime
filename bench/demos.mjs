#!/usr/bin/env node
// What a README card costs its viewer, measured on the card files themselves: the size the
// browser downloads, the first render (from inserting the <img> until it is decoded and two
// frames are painted, the run computed once), and while it plays the CPU of the browser's whole
// process tree minus an empty page (1 core = 100%), the working set and, in Chromium, the time
// spent in style recalculation and in paint per second. Each card is shown alone in an <img>
// (image/svg+xml, GitHub's image CSP, JavaScript off in the card), "reduce motion" off. Every
// run starts a fresh browser; the cards alternate between runs. Values are medians of the runs.
//
//   node bench/demos.mjs <label>=<card.svg | git-ref:path> [...]
//   env: BENCH_ENGINES (chromium,firefox,webkit), BENCH_REPEAT (3), BENCH_WINDOW_MS (5000),
//        BENCH_OUT (demos.json, written to bench/results/ or BENCH_RESULTS)
// Example (the README's first card before and after the demo refresh of 2026-11-29):
//   node bench/demos.mjs old=c9e8858:readme-runtime/mockcraft.svg new=readme-runtime/mockcraft.svg
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { execFileSync } from 'node:child_process';
import { chromium, firefox, webkit } from 'playwright';
import { ROOT, processTree, treeTotals, round, median, writeJson, environment, sizes } from './common.mjs';

const SPECS = process.argv.slice(2);
if (!SPECS.length || SPECS.some((s) => !s.includes('='))) throw new Error('usage: node bench/demos.mjs <label>=<card.svg | git-ref:path> [...]');
const ENGINES = (process.env.BENCH_ENGINES ?? 'chromium,firefox,webkit').split(',');
const REPEAT = Number(process.env.BENCH_REPEAT ?? 3);
const WINDOW_MS = Number(process.env.BENCH_WINDOW_MS ?? 5000);
const OUT = process.env.BENCH_OUT ?? 'demos.json';

const cards = {};
for (const spec of SPECS) {
  const [label, src] = [spec.slice(0, spec.indexOf('=')), spec.slice(spec.indexOf('=') + 1)];
  // "ref:path" is a committed file (a drive letter such as C:\ is a local path)
  const fromGit = /^[^:\\/]{2,}:/.test(src) && !fs.existsSync(src);
  const svg = fromGit ? execFileSync('git', ['show', src], { cwd: ROOT, maxBuffer: 1 << 26 }) : fs.readFileSync(path.resolve(src));
  const text = svg.toString('utf8');
  const [, W, H] = /<svg[^>]* width="(\d+)" height="(\d+)"/.exec(text);
  cards[label] = {
    source: fromGit ? { git: src, commit: execFileSync('git', ['rev-parse', src.split(':')[0]], { cwd: ROOT, encoding: 'utf8' }).trim() } : { file: path.relative(ROOT, path.resolve(src)).replace(/\\/g, '/') },
    width: Number(W), height: Number(H), ...sizes(svg),
    clock: /animation:rrclk ([^;}]*)/.exec(text)?.[1] ?? null,
    interpolated: /animation:rrf /.test(text),
    svg,
  };
}

const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/blank') { res.writeHead(200, { 'Content-Type': 'text/html' }); return res.end('<!doctype html><body style="margin:0;background:#fff">'); }
  const m = /^\/card\/([\w-]+)\.svg$/.exec(u.pathname);
  if (!m || !cards[m[1]]) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': 'image/svg+xml', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox", 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' });
  res.end(cards[m[1]].svg);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const origin = `http://127.0.0.1:${server.address().port}`;

const TYPES = { chromium, firefox, webkit };
const LAUNCH = { chromium: { args: ['--force-prefers-no-reduced-motion'] }, firefox: { firefoxUserPrefs: { 'ui.prefersReducedMotion': 0 } }, webkit: {} };

async function window(browser, page, pid, engine) {
  const a = treeTotals(processTree(pid));
  const t0 = performance.now();
  if (engine === 'chromium') await browser.startTracing(page, { categories: ['devtools.timeline', 'disabled-by-default-devtools.timeline', 'blink', 'cc'] });
  await page.waitForTimeout(WINDOW_MS);
  let style = null, paint = null;
  if (engine === 'chromium') {
    let s = 0, p = 0;
    for (const e of JSON.parse((await browser.stopTracing()).toString()).traceEvents ?? []) {
      if (e.ph !== 'X' || !e.dur) continue;
      if (e.name === 'UpdateLayoutTree') s += e.dur;
      else if (e.name === 'Paint') p += e.dur;
    }
    const secs = (performance.now() - t0) / 1000;
    style = s / 1000 / secs;
    paint = p / 1000 / secs;
  }
  const b = treeTotals(processTree(pid));
  const secs = (performance.now() - t0) / 1000;
  return a && b ? { cpu: (b.cpuMs - a.cpuMs) / 10 / secs, ws: b.ws / 2 ** 20, style, paint } : null;
}

const results = { environment: environment(), windowMs: WINDOW_MS, repeat: REPEAT, cards: Object.fromEntries(Object.entries(cards).map(([k, { svg, ...rest }]) => [k, rest])), engines: {} };
const labels = Object.keys(cards);
for (const engine of ENGINES) {
  const out = {};
  results.engines[engine] = out;
  for (let i = 0; i < REPEAT; i++) {
    for (const label of i % 2 ? [...labels].reverse() : labels) {
      const launched = await TYPES[engine].launchServer(LAUNCH[engine]);
      try {
        const browser = await TYPES[engine].connect(launched.wsEndpoint());
        const pid = launched.process().pid;
        const page = await (await browser.newContext({ viewport: { width: 900, height: 620 }, reducedMotion: 'no-preference' })).newPage();
        await page.goto(`${origin}/blank`);
        await page.waitForTimeout(2000);
        const base = await window(browser, page, pid, engine);
        const firstRenderMs = await page.evaluate(async (src) => {
          const img = new Image();
          const t0 = performance.now();
          img.src = src;
          document.body.append(img);
          await img.decode().catch(() => {});
          await new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(res)));
          return performance.now() - t0;
        }, `${origin}/card/${label}.svg?run=${i}`);
        await page.waitForTimeout(1500);
        const shown = await window(browser, page, pid, engine);
        const r = (out[label] ??= { version: browser.version(), firstRenderMs: [], cpuDelta: [], memDeltaMB: [], styleMsPerS: [], paintMsPerS: [] });
        r.firstRenderMs.push(round(firstRenderMs, 0));
        if (base && shown) {
          r.cpuDelta.push(round(shown.cpu - base.cpu, 1));
          r.memDeltaMB.push(round(shown.ws - base.ws, 0));
        }
        if (shown?.style != null) { r.styleMsPerS.push(round(shown.style, 1)); r.paintMsPerS.push(round(shown.paint, 1)); }
        console.log(engine, label, `run ${i + 1}/${REPEAT}`, JSON.stringify({ firstRenderMs: r.firstRenderMs.at(-1), cpuDelta: r.cpuDelta.at(-1), memDeltaMB: r.memDeltaMB.at(-1), style: r.styleMsPerS.at(-1), paint: r.paintMsPerS.at(-1) }));
      } finally {
        await launched.close().catch(() => {});
      }
    }
  }
  for (const r of Object.values(out)) for (const f of ['firstRenderMs', 'cpuDelta', 'memDeltaMB', 'styleMsPerS', 'paintMsPerS']) r[`${f}Median`] = r[f].length ? median(r[f]) : null;
  writeJson(OUT, results);
}
server.close();
writeJson(OUT, results);
for (const [engine, out] of Object.entries(results.engines)) {
  for (const [label, r] of Object.entries(out)) console.log(`${engine.padEnd(8)} ${label.padEnd(14)} first ${r.firstRenderMsMedian} ms  cpu ${r.cpuDeltaMedian} %  mem +${r.memDeltaMBMedian} MB${r.styleMsPerSMedian != null ? `  style ${r.styleMsPerSMedian} ms/s  paint ${r.paintMsPerSMedian} ms/s` : ''}`);
}
