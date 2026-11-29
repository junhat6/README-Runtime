#!/usr/bin/env node
// Browser proof for UI cards: the CSS-bound template must look exactly like the project's
// component rendered directly for the same state, inside an <img> with JS disabled.
//
// For each pinned clock value t (the computation rules are untouched; only the animation
// rule is replaced by --rt:t), the expected state is taken from the real Wasm engine, the
// component is rendered directly for that state's view values (no bindings at all), and the
// UI region of both screenshots must match pixel for pixel. The initial value is also edited
// inside the generated SVG. Different clock values must show different pictures.
//
//   node test/browser/ui.js [--browsers chromium,firefox,webkit] [--card mockcraft] [--config readme-runtime.json]
//                           [--layout aspect=square,width=480,fit=cover]  (or the same as JSON)
//   node test/browser/ui.js --all [--browsers chromium,firefox,webkit]
//   either form also takes [--dpr 2] [--scheme dark] [--reduced-motion]
// --layout replaces the card's "layout" (#11): the UI is then scaled or clipped, and the
// comparison runs on the part of it the card shows. --all runs every UI card suite in one
// process, sharing the browser instances while keeping each suite's context isolated.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import url from 'node:url';
import { Worker, isMainThread, parentPort } from 'node:worker_threads';
import { chromium, firefox, webkit } from 'playwright';
import { PNG } from 'pngjs';
import { loadConfig } from '../../src/project.js';
import { generate, stateOptions } from '../../src/generate.js';
import { referenceTrace, instantiate as wasmInstance, stateAbi } from '../../src/runtime/reference.js';
import { bundleEntry, renderWith } from '../../src/ui/bundle.js';
import { parseHtml, toXhtml } from '../../src/ui/html.js';
import { checkWellFormed } from '../../src/render/xml.js';

const root = path.resolve(path.dirname(url.fileURLToPath(import.meta.url)), '../..');
const UI_OPEN_PLAIN = /(<div class="rr-ui" style="[^"]*">)[\s\S]*?(<\/div><\/div><\/foreignObject>)/;
const UI_OPEN_CLIPPED = /(<div class="rr-ui" style="[^"]*">)[\s\S]*?(<\/div><\/div><\/div><\/foreignObject>)/;
const PAGE_POOL = 4;

export const UI_SUITES = [
  { label: 'mockcraft', config: 'readme-runtime.json', card: 'mockcraft' },
  { label: 'mockcraft-interpolated', config: 'readme-runtime.json', card: 'mockcraft-interpolated' },
  { label: 'mockcraft-packed', config: 'readme-runtime.json', card: 'mockcraft-packed' },
  { label: 'air-drawing', config: 'readme-runtime.json', card: 'air-drawing' },
  { label: 'mockcraft-state', config: 'examples/mockcraft/readme-runtime.json', card: 'mockcraft-state' },
  { label: 'fidelity', config: 'test/fixtures/ui/fidelity.json', card: 'fidelity' },
  { label: 'svg-chart', config: 'test/fixtures/ui/svg-chart.json', card: 'svg-chart' },
  { label: 'mockcraft-square', config: 'examples/mockcraft/readme-runtime.json', card: 'mockcraft-square' },
  { label: 'mockcraft-state-cover', config: 'examples/mockcraft/readme-runtime.json', card: 'mockcraft-state', layout: 'aspect=square,width=480,fit=cover' },
  { label: 'fluid-portrait', config: 'examples/fluid/readme-runtime.json', card: 'fluid-portrait' },
];

function parseLayoutArg(layoutArg) {
  if (!layoutArg) return undefined;
  return layoutArg.trim().startsWith('{') ? JSON.parse(layoutArg)
    : Object.fromEntries(layoutArg.split(',').map((kv) => kv.split('=')).map(([k, v]) => [k, /^\d+$/.test(v) ? Number(v) : v]));
}

async function prepareSuite(spec) {
  const cfg = loadConfig(path.resolve(root, spec.config ?? 'readme-runtime.json'));
  const card = cfg.cards.find((c) => c.name === spec.card);
  if (!card?.options.ui) throw new Error(`no UI card named ${spec.card}`);
  const options = { ...card.options };
  if (spec.layout) options.layout = parseLayoutArg(spec.layout);

  const wasm = fs.readFileSync(path.join(cfg.dir, card.wasm));
  const ui = options.ui;
  const [gen, bundle, ex] = await Promise.all([
    generate(wasm, options),
    bundleEntry(ui.entry, { tsconfig: ui.tsconfig, cwd: cfg.dir }),
    wasmInstance(wasm),
  ]);
  const abi = stateAbi(ex, gen.program);
  const T = gen.machine.T;
  // the part of the UI the card shows: whole pixels inside the foreignObject, which sits at
  // fractional coordinates when the layout scales the UI (#11)
  const [fx, fy, fw, fh] = /<foreignObject x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)">/.exec(gen.svg).slice(1).map(Number);
  const fo = { x: Math.ceil(fx), y: Math.ceil(fy), w: Math.floor(fx + fw) - Math.ceil(fx), h: Math.floor(fy + fh) - Math.ceil(fy) };

  // the initial state in the root's style attribute: a number, or an array for a named state
  const initStyle = (init) => `style="${gen.machine.initProps.map((p, i) => `--${p}:${Array.isArray(init) ? init[i] : init}`).join(';')}"`;
  const st = stateOptions(options);
  const initAttr = initStyle(st.init);
  const pin = (svg, t) => svg
    .replace(/animation:rrclk [^}]*\}/, `--rt:${t}}`)
    .replace(/animation:rrf [^;\n]*;/, '--rf:0;')
    .replace(/@media \(prefers-reduced-motion:reduce\)\{[^\n]*\n/, '');
  // The real clock, paused at step t: the values then come from an animation, as on GitHub
  // (Firefox re-evaluates container queries differently for animated and for static values).
  const [, clockMs, clockSteps] = gen.svg.match(/animation:rrclk (\d+)ms steps\((\d+)/).map(Number);
  const pause = (svg, t) => svg
    .replace(/(animation:rrclk [^}]*)\}/, `$1;animation-delay:-${((t + 0.5) * clockMs) / clockSteps}ms;animation-play-state:paused}`)
    .replace(/animation:rrf ([^;!\n]*)(?:!important)?;/, 'animation:rrf $1!important;animation-delay:0ms!important;animation-play-state:paused!important;')
    .replace(/@media \(prefers-reduced-motion:reduce\)\{[^\n]*\n/, '');

  const traceByInit = new Map();
  async function expected(init, t) {
    const key = Array.isArray(init) ? init.join(',') : String(init);
    if (!traceByInit.has(key)) {
      traceByInit.set(key, await referenceTrace(wasm, { program: gen.program, init, steps: options.steps }));
    }
    const tr = traceByInit.get(key);
    const shown = Math.min(t, tr.states.length - 1);
    const state = tr.states[shown];
    const views = Object.fromEntries(Object.entries(ui.views).map(([name, exp]) => [name, abi.read(exp, state)]));
    return { state, views, shown };
  }

  // base cases: [label, init, t]
  const baseCases = [['gen', st.init, 0], ['gen', st.init, 23], ['gen', st.init, 37], ['gen', st.init, 101], ['gen', st.init, T]];
  // initial states the generator did not run from (written into the generated SVG): for a named
  // state its altInits, which the card's own build verified, and the same with its first two values swapped
  const edited = st.names ? [...st.altInits, ...(st.names.length > 1 ? st.altInits.map((v) => [v[1], v[0], ...v.slice(2)]) : [])] : [0, 1 | (3 << 5), 7 | (9 << 5) | (1 << 9) | (21 << 11)];
  for (const x of edited) baseCases.push([`init${[x].flat().join('_')}`, x, 50]);

  const uiOpen = gen.svg.includes('class="rr-clip"') ? UI_OPEN_CLIPPED : UI_OPEN_PLAIN;
  const svgs = [];
  const pinnedCases = [];
  const animCases = [];
  for (const [label, init, t] of baseCases) {
    const baseSvg = gen.svg.replace(initAttr, initStyle(init));
    const pinnedLive = pin(baseSvg, t);
    const pausedLive = pause(baseSvg, t);
    const e = await expected(init, t);
    const direct = toXhtml(parseHtml(renderWith(bundle, e.views)));
    // The reference replaces .rr-ui's markup with the static direct render (no CSS bindings),
    // which is identical for pinned and paused clocks at step t.
    const ref = pinnedLive.replace(uiOpen, (_, a, b) => `${a}${direct}${b}`);
    if (ref === pinnedLive) throw new Error('could not build the reference card');
    checkWellFormed(ref);
    const pinKey = `${label}-t${t}`;
    const animKey = `${label}-anim-t${t}`;
    const refKey = `${pinKey}-ref`;
    svgs.push([`${pinKey}-live`, pinnedLive], [refKey, ref], [`${animKey}-live`, pausedLive]);
    pinnedCases.push({ k: pinKey, liveKey: `${pinKey}-live`, refKey, e });
    animCases.push({ k: animKey, liveKey: `${animKey}-live`, refKey, e });
  }

  // the card as generated, with its own "reduce motion" rule (the cases above pin the clock instead)
  svgs.push(['reduced-still', gen.svg]);

  return {
    label: spec.label ?? spec.card,
    hasLayout: Boolean(options.layout),
    layoutLog: options.layout ? { width: gen.layout.width, height: gen.layout.height, fit: gen.layout.fit, scale: gen.layout.scale, uiBox: gen.layout.uiBox, clipped: gen.layout.clipped } : null,
    cardLayout: gen.layout,
    cardSize: { W: gen.layout.width, H: gen.layout.height },
    viewport: { width: Math.max(900, (gen.layout?.width ?? 0) + 40), height: Math.max(560, (gen.layout?.height ?? 0) + 40) },
    fo,
    fBox: { fx, fy, fw, fh },
    cases: [...pinnedCases, ...animCases],
    svgs,
  };
}

if (!isMainThread) {
  parentPort.on('message', async ({ id, spec }) => {
    try {
      const suite = await prepareSuite(spec);
      parentPort.postMessage({ id, ok: true, suite });
    } catch (e) {
      parentPort.postMessage({ id, ok: false, error: e?.stack || String(e) });
    }
  });
} else if (process.argv[1] && path.resolve(process.argv[1]) === url.fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const opt = (name, dflt) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : dflt; };
  const browsers = opt('--browsers', 'chromium,firefox,webkit').split(',');
  const runAll = args.includes('--all');
  // device pixels per CSS pixel, colour scheme, and "reduce motion" of the page showing the cards
  const D = Number(opt('--dpr', 1));
  const scheme = opt('--scheme', 'light');
  const reduced = args.includes('--reduced-motion');
  // SVG images do not see Playwright's media emulation of "reduce motion" (colour schemes they
  // do): it is set at the browser level, as in run.js; WebKit has no switch for it
  const motionLaunch = (b) => (!reduced ? {} : b === 'chromium' ? { args: ['--force-prefers-reduced-motion'] } : b === 'firefox' ? { firefoxUserPrefs: { 'ui.prefersReducedMotion': 1 } } : null);
  const outDir = path.join(root, 'test-results', 'browser-ui');
  fs.mkdirSync(outDir, { recursive: true });

  const suiteSpecs = runAll ? UI_SUITES : [{
    label: opt('--card', 'mockcraft'),
    config: opt('--config', 'readme-runtime.json'),
    card: opt('--card', 'mockcraft'),
    layout: opt('--layout'),
  }];

  async function prepareAllSuites(specs) {
    if (specs.length === 1) return [await prepareSuite(specs[0])];
    const out = new Array(specs.length);
    let next = 0;
    const workerCount = Math.min(specs.length, Math.max(1, Math.min(4, os.availableParallelism())));
    const moduleUrl = new URL(import.meta.url);
    const workers = Array.from({ length: workerCount }, () => new Worker(moduleUrl));
    try {
      await Promise.all(workers.map((w) => new Promise((resolve, reject) => {
        const dispatch = () => {
          if (next >= specs.length) { resolve(); return; }
          const id = next++;
          w.postMessage({ id, spec: specs[id] });
        };
        w.on('message', (msg) => {
          if (!msg.ok) { reject(new Error(msg.error)); return; }
          out[msg.id] = msg.suite;
          dispatch();
        });
        w.on('error', reject);
        dispatch();
      })));
    } finally {
      await Promise.all(workers.map((w) => w.terminate()));
    }
    return out;
  }

  const suiteSvgMaps = [];
  const server = http.createServer((req, res) => {
    const m = new URL(req.url, 'http://x').pathname.match(/^\/(card|page)\/(\d+)\/(.+)\.(svg|html)$/);
    const svgMap = m ? suiteSvgMaps[Number(m[2])] : null;
    if (!svgMap || !svgMap.has(m[3])) { res.writeHead(404); res.end(); return; }
    if (m[1] === 'card') {
      res.writeHead(200, { 'Content-Type': 'image/svg+xml', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox", 'X-Content-Type-Options': 'nosniff' });
      res.end(svgMap.get(m[3]));
    } else {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(`<!doctype html><meta charset="utf-8"><body style="margin:0"><img id="card" src="/card/${m[2]}/${m[3]}.svg"></body>`);
    }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const origin = `http://127.0.0.1:${server.address().port}`;

  const crop = (png, fo) => {
    const out = new Uint8Array(fo.w * fo.h * D * D * 3);
    let k = 0;
    for (let y = fo.y * D; y < (fo.y + fo.h) * D; y++) {
      for (let x = fo.x * D; x < (fo.x + fo.w) * D; x++) {
        const i = (y * png.width + x) * 4;
        out[k++] = png.data[i];
        out[k++] = png.data[i + 1];
        out[k++] = png.data[i + 2];
      }
    }
    return out;
  };
  const diff = (a, b) => { let n = 0; for (let i = 0; i < a.length; i += 3) if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 30) n++; return n; };
  const bbox = (a, b, fo) => {
    let x0 = Infinity, y0 = Infinity, x1 = -1, y1 = -1;
    for (let i = 0; i < a.length; i += 3) {
      if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) <= 30) continue;
      const p = i / 3, x = Math.floor((p % (fo.w * D)) / D), y = Math.floor(Math.floor(p / (fo.w * D)) / D);
      x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
    }
    return x1 < 0 ? '' : ` at ui (${x0},${y0})-(${x1},${y1})`;
  };
  const pngMatchesSize = (buf, size) => buf.length >= 24 && buf.readUInt32BE(16) === size.W * D && buf.readUInt32BE(20) === size.H * D;

  async function shootSuite(br, b, suite, suiteIdx) {
    const ctx = await br.newContext({ javaScriptEnabled: false, viewport: suite.viewport, deviceScaleFactor: D, colorScheme: scheme });
    const rawBufs = new Map();
    let still = null;
    const shots = new Map();
    const broken = new Map();
    let firstLivePng = null;
    try {
      const keys = suite.svgs.map(([k]) => k).filter((k) => k !== 'reduced-still');
      // "reduce motion": the card as generated must show one still picture
      if (reduced && motionLaunch(b)) {
        const page = await ctx.newPage();
        try {
          await page.goto(`${origin}/page/${suiteIdx}/reduced-still.html`, { waitUntil: 'load' });
          await page.waitForTimeout(1000); // let the first paint settle (Firefox under load moved 3 px once)
          const s1 = PNG.sync.read(await page.locator('#card').screenshot());
          await page.waitForTimeout(700);
          const s2 = PNG.sync.read(await page.locator('#card').screenshot());
          let moved = 0;
          for (let i = 0; i < s1.data.length; i += 4) if (Math.abs(s1.data[i] - s2.data[i]) + Math.abs(s1.data[i + 1] - s2.data[i + 1]) + Math.abs(s1.data[i + 2] - s2.data[i + 2]) > 30) moved++;
          still = moved;
        } finally {
          await page.close();
        }
      }
      let next = 0;
      const workers = Array.from({ length: Math.min(PAGE_POOL, keys.length) }, async () => {
        const page = await ctx.newPage();
        try {
          while (next < keys.length) {
            const key = keys[next++];
            await page.goto(`${origin}/page/${suiteIdx}/${key}.html`, { waitUntil: 'load' });
            let buf = await page.locator('#card').screenshot();
            if (!pngMatchesSize(buf, suite.cardSize)) {
              await page.waitForTimeout(100);
              buf = await page.locator('#card').screenshot();
            }
            const png = PNG.sync.read(buf);
            rawBufs.set(key, buf);
            if (png.width !== suite.cardSize.W * D || png.height !== suite.cardSize.H * D) {
              broken.set(key, `${png.width}x${png.height}`);
            } else {
              shots.set(key, crop(png, suite.fo));
              if (key === 'gen-t0-live') firstLivePng = png;
            }
          }
        } finally {
          await page.close();
        }
      });
      await Promise.all(workers);
    } finally {
      await ctx.close();
    }

    const entries = [];
    const saveShot = (key) => {
      const buf = rawBufs.get(key);
      if (buf) fs.writeFileSync(path.join(outDir, `${suite.label}-${b}-${key}.png`), buf);
    };
    if (reduced) {
      if (still === null) entries.push([b, 'reduce motion: a still card', true, 'SKIP: no way to set it in this engine']);
      else entries.push([b, 'reduce motion: a still card', still === 0, `${still} px changed in 0.7 s`]);
    }
    for (const c of suite.cases) {
      if (broken.has(c.liveKey) || broken.has(c.refKey)) {
        saveShot(c.liveKey); saveShot(c.refKey);
        entries.push([b, `${c.k} live = direct render`, false, `broken image (live=${broken.get(c.liveKey) ?? 'ok'}, ref=${broken.get(c.refKey) ?? 'ok'}, expected ${suite.cardSize.W}x${suite.cardSize.H})`]);
        continue;
      }
      const liveCrop = shots.get(c.liveKey);
      const refCrop = shots.get(c.refKey);
      const d = diff(liveCrop, refCrop);
      const ok = d <= 150 * D * D;
      if (!ok) { saveShot(c.liveKey); saveShot(c.refKey); }
      // Chromium shapes text on both sides of a CSS counter as separate runs, which can move a
      // neighbouring glyph by a sub-pixel amount; a few glyph-edge pixels are tolerated.
      entries.push([b, `${c.k} live = direct render`, ok, `state ${c.e.state} views ${JSON.stringify(c.e.views)} differing px ${d}${bbox(liveCrop, refCrop, suite.fo)}`]);
    }
    // A scaled or clipped UI must stay inside its box: around it, the UI region shows only the card
    // background. (WebKit draws a foreignObject's content at 1:1 under an SVG transform; live and
    // reference would then match each other while both are wrong, so this is checked on its own.)
    if (suite.hasLayout) {
      if (!firstLivePng) {
        saveShot('gen-t0-live');
        entries.push([b, 'UI stays inside its box', false, 'gen-t0-live did not render at expected size']);
      } else {
        const R = suite.cardLayout.region, p = firstLivePng;
        const { fx, fy, fw, fh } = suite.fBox;
        // one device pixel per CSS pixel, from its middle
        const at = (x, y) => { const i = ((y * D + (D >> 1)) * p.width + x * D + (D >> 1)) * 4; return [p.data[i], p.data[i + 1], p.data[i + 2]]; };
        const bg = at(R.x - 12, R.y + 4);
        let leak = 0, area = 0;
        // the card body between the header rule and the footer's progress bar, not only the UI region:
        // a UI drawn at 1:1 instead of scaled spills into the padding around the region too
        const bodyTop = 50, bodyBottom = suite.cardLayout.height - 47;
        for (let y = bodyTop; y < bodyBottom; y++) for (let x = 3; x < suite.cardLayout.width - 3; x++) {
          if (x >= Math.floor(fx) - 2 && x <= Math.ceil(fx + fw) + 2 && y >= Math.floor(fy) - 2 && y <= Math.ceil(fy + fh) + 2) continue;
          area++;
          const c = at(x, y);
          if (Math.abs(c[0] - bg[0]) + Math.abs(c[1] - bg[1]) + Math.abs(c[2] - bg[2]) > 24) leak++;
        }
        if (leak !== 0) saveShot('gen-t0-live');
        entries.push([b, 'UI stays inside its box', leak === 0, `${leak} of ${area} px around the box differ from the card background`]);
      }
    }
    const a = shots.get('gen-t0-live'), c = shots.get('gen-t37-live');
    const motionDiff = a && c ? diff(a, c) : 0;
    if (motionDiff <= 500) { saveShot('gen-t0-live'); saveShot('gen-t37-live'); }
    entries.push([b, 'display changes over time', motionDiff > 500, `t0 vs t37 differing px ${motionDiff}`]);
    return entries;
  }

  let launched = [];
  try {
    // Prepare card suites across worker threads while launching browsers concurrently.
    const [suites, browserHandles] = await Promise.all([
      prepareAllSuites(suiteSpecs),
      Promise.all(browsers.map(async (b) => ({ b, br: await ({ chromium, firefox, webkit })[b].launch(motionLaunch(b) ?? {}) }))),
    ]);
    launched = browserHandles;
    for (const s of suites) suiteSvgMaps.push(new Map(s.svgs));

    const perBrowser = await Promise.all(browserHandles.map(async ({ b, br }) => {
      const suiteEntries = [];
      for (let i = 0; i < suites.length; i++) {
        suiteEntries.push(await shootSuite(br, b, suites[i], i));
      }
      return suiteEntries;
    }));

    const allResults = [];
    for (let i = 0; i < suites.length; i++) {
      const suite = suites[i];
      if (suite.layoutLog) console.log(`layout ${JSON.stringify(suite.layoutLog)}`);
      const suiteResults = [];
      for (let bi = 0; bi < browsers.length; bi++) {
        for (const [b, name, ok, detail] of perBrowser[bi][i]) {
          const item = { suite: suite.label, b, name, ok, detail };
          suiteResults.push(item);
          allResults.push(item);
          console.log(`${ok ? 'PASS' : 'FAIL'}  ${b.padEnd(8)} ${name.padEnd(26)} ${detail}`);
        }
      }
      const suiteFailed = suiteResults.filter((r) => !r.ok);
      console.log(`\n${suiteResults.length - suiteFailed.length}/${suiteResults.length} UI checks passed (${browsers.join(', ')})`);
    }
    fs.writeFileSync(path.join(outDir, 'results.json'), JSON.stringify(allResults, null, 2));
    const failed = allResults.filter((r) => !r.ok);
    if (suites.length > 1) {
      console.log(`\nTotal: ${allResults.length - failed.length}/${allResults.length} UI checks passed across ${suites.length} suites (${browsers.join(', ')})`);
    }
    process.exitCode = failed.length ? 1 : 0;
  } finally {
    await Promise.all(launched.map(({ br }) => br.close().catch(() => {})));
    server.close();
  }
}
