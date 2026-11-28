#!/usr/bin/env node
// End-to-end proof that the CSS inside the SVG really computes the WebAssembly function.
//
// Conditions close to a GitHub README: the SVG is served as image/svg+xml with GitHub's
// CSP (no scripts, no external resources), embedded with <img>, JavaScript disabled in the
// page. Values are read back from the rendered pixels only and compared with the real
// WebAssembly engine (Node).
//
// For every program the card is generated once; then the initial value is changed *inside
// the generated SVG* (the generator never saw these values). The card must show the exact
// Wasm trajectory, or stop with OUT OF RANGE at the step where a value would leave what CSS
// computes exactly; it must never show a wrong number.
//
// Groups:
//   frozen   the SVG's clock is pinned to a time t (the animation rule is replaced; the
//            computation rules are untouched) -> deterministic in every engine
//   live     the unmodified SVG with "no reduced motion": steps appear over time and
//            always match the trace
//   reduced  the unmodified SVG with prefers-reduced-motion: the final state is shown
//
//   node test/browser/run.js [--browsers chromium,firefox,webkit,chrome,msedge] [--quick]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';
import { chromium, firefox, webkit } from 'playwright';
import { generate } from '../../src/generate.js';
import { referenceTrace } from '../../src/runtime/reference.js';
import { simulateMachine, stateAt, flagAt, rootStyle, altInitId, buildMachine } from '../../src/runtime/machine.js';
import { compileStep } from '../../src/compiler/program.js';
import { verifyRun } from '../../src/verify.js';
import { renderCard, layout } from '../../src/render/card.js';
import { MODELS } from '../../src/compiler/css.js';
import { decodeCard } from './decode.js';
import { PROGRAMS } from './programs.js';

const root = path.resolve(path.dirname(url.fileURLToPath(import.meta.url)), '../..');
const args = process.argv.slice(2);
const opt = (name, dflt) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : dflt; };
const browsers = opt('--browsers', 'chromium,firefox,webkit').split(',');
const quick = args.includes('--quick');
const outDir = path.join(root, 'test-results', 'browser');
fs.mkdirSync(outDir, { recursive: true });
const STEPS = 120;
const PAGE_POOL = 4;
const LIGHT_CARDS = new Set(['collatz--gen', 'collatz--x97', 'collatz--x97-t40', 'lfsr-rust--gen', 'sext20--x600000']);

// ------------------------------------------------------------------ expectations
// What the card must show at clock t for initial value `init` (an array for a named state: the
// card shows its first value). The Wasm trace and 4-model machine simulations depend only on
// (gen, init), not on t, browser, or colour scheme, so they are computed once per (gen, init)
// within this run.
const baseExpectations = new Map();
function baseExpectation(p, gen, init) {
  let byInit = baseExpectations.get(gen);
  if (!byInit) { byInit = new Map(); baseExpectations.set(gen, byInit); }
  const key = Array.isArray(init) ? init.join(',') : String(init);
  if (!byInit.has(key)) {
    byInit.set(key, (async () => {
      const cardSteps = gen.machine.steps;
      const tr = await referenceTrace(p.wasm, { program: gen.program, haltExport: p.haltExport ?? null, haltValue: p.haltValue ?? null, init, steps: cardSteps });
      const m = gen.machine;
      const sims = Object.fromEntries(Object.entries(MODELS).map(([k, model]) => [k, simulateMachine(m, { model, init }).levels]));
      const lv = sims.exact;
      // first level where the CSS raises its error flag (range guard or trap)
      let flagAtStep = null;
      for (let k = 0; k <= cardSteps; k++) {
        if (flagAt(m, lv, k, 'e') === 1) { flagAtStep = k; break; }
      }
      const haltAt = tr.end.kind === 'halt' ? tr.end.at : null;
      const trapAt = tr.end.kind === 'trap' ? tr.end.at : null;
      const candidates = [cardSteps, haltAt, trapAt, flagAtStep].filter((x) => x !== null);
      const endAt = Math.min(...candidates);
      const kind = flagAtStep === endAt ? 'error' : haltAt === endAt ? 'halt' : 'end';
      // Soundness at the model level: before the flag, every model equals Wasm exactly.
      const lastGood = kind === 'error' ? endAt - 1 : endAt;
      for (const [name, levels] of Object.entries(sims)) {
        for (let k = 0; k <= lastGood; k++) {
          const v = stateAt(m, levels, k);
          if (v.join() !== tr.states[k].join()) throw new Error(`model ${name} disagrees with Wasm at step ${k} for init ${init}: ${v} vs ${tr.states[k]}`);
        }
      }
      return { values: tr.states.map((x) => x[0]), endAt, kind, lastGood };
    })());
  }
  return byInit.get(key);
}

async function expectation(p, gen, init, t) {
  const base = await baseExpectation(p, gen, init);
  const shown = Math.min(t, base.endAt);
  return { values: base.values, endAt: base.endAt, kind: base.kind, shown, lastGood: Math.min(base.lastGood, shown) };
}

// How the trace shows a value: rows hold the low `bits` bits; outside [-2^bits, 2^bits) the
// top cell marks the column instead of showing a truncated number.
const shownAs = (v, bits) => (v >= 2 ** bits || v < -(2 ** bits) ? `overflow:${((v % 2 ** bits) + 2 ** bits) % 2 ** bits}` : v);

function compare(dec, e, bits = 20, stride = 1) {
  const problems = [];
  if (dec.broken) return [`image did not render (screenshot ${dec.size.join('x')})`];
  const errorShown = e.kind === 'error' && e.shown === e.endAt;
  if (stride === 1) {
    for (let k = 0; k <= e.lastGood; k++) if (dec.cols[k] !== shownAs(e.values[k], bits)) problems.push(`col ${k}: ${dec.cols[k]} != ${shownAs(e.values[k], bits)}`);
    for (let k = e.lastGood + 1; k < dec.cols.length; k++) if (dec.cols[k] !== null) problems.push(`col ${k}: ${dec.cols[k]} should be empty`);
  }
  const want = errorShown ? 'error' : e.shown < e.endAt ? 'running' : e.kind === 'halt' ? 'halted' : 'end';
  if (dec.status !== want) problems.push(`status ${dec.status}, expected ${want}`);
  if (!errorShown && dec.led !== e.values[e.shown]) problems.push(`register ${dec.led} != ${e.values[e.shown]}`);
  if (errorShown && dec.led !== 0) problems.push(`register shows ${dec.led} during an error`);
  return problems;
}

// ------------------------------------------------------------------ cards
const cards = new Map(); // name -> { svg, p, gen, init, t, size }
const pin = (svg, t) => {
  const out = svg.replace(/animation:rrclk [^}]*\}/, `--rt:${t}}`).replace(/@media \(prefers-reduced-motion:reduce\)\{[^\n]*\n/, '');
  if (out === svg || out.includes('rrclk ')) throw new Error('could not pin the clock');
  return out;
};
// A state of several values is shown by a UI card (generate() refuses a trace card for it). To
// see its machine in browsers (every value through every level, the halt predicate on the whole
// state, a trap in one value's step, the range of every value, the clock), this builds the trace
// card from the pieces generate() uses; the card shows the first value.
async function stateTraceCard(p, name) {
  const program = compileStep(p.wasm, { exportName: p.export, haltExport: p.haltExport ?? null, state: p.state });
  const machine = buildMachine(program, { init: p.state.map((n) => p.init[n]), steps: STEPS });
  await verifyRun(p.wasm, program, machine);
  const meta = { title: name, wasmName: `${name}.wasm`, exportName: 'step', stepMs: 150, loops: 'infinite', altInits: [], toolVersion: 'test', wasmSha256: '0'.repeat(64), cssSnippet: '', signature: '', initLabel: '' };
  return { svg: renderCard(machine, meta, { bits: p.bits ?? 20 }), machine, program };
}
const cardSize = (gen, p) => layout({ steps: gen.machine.steps }, { bits: p.bits ?? 20 });
const programNames = opt('--programs', null)?.split(',') ?? (quick ? ['collatz', 'lfsr-rust', 'chain90-c', 'sext20'] : Object.keys(PROGRAMS));
for (const name of programNames) {
  const p = PROGRAMS[name];
  const gen = p.state ? await stateTraceCard(p, name) : await generate(p.wasm, { export: p.export, init: p.init, steps: STEPS, haltValue: p.haltValue ?? null, bits: p.bits ?? 20, title: name, wasmName: `${name}.wasm` });
  const size = cardSize(gen, p);
  // a named state: init and edits are objects, the style attribute holds every value
  const vec = (x) => (p.state ? p.state.map((n) => x[n]) : x);
  const attr = `style="${rootStyle(gen.machine)}"`;
  if (gen.svg.split(attr).length !== 2) throw new Error(`${name}: init attribute not found exactly once`);
  const withInit = (x) => gen.svg.replace(attr, `style="${rootStyle({ ...gen.machine, initValues: [vec(x)].flat() })}"`);
  const T = gen.machine.T;
  const edits = quick ? p.edits.slice(0, 2) : p.edits;
  cards.set(`${name}--gen`, { svg: pin(gen.svg, T), p, gen, init: vec(p.init), t: T, size });
  for (const x of edits) cards.set(`${name}--${altInitId(vec(x))}`, { svg: pin(withInit(x), T), p, gen, init: vec(x), t: T, size });
  if (name === 'collatz') {
    for (const [x, t] of quick ? [[97, 40]] : [[27, 0], [27, 7], [97, 40], [871, 99]]) cards.set(`${name}--x${x}-t${t}`, { svg: pin(withInit(x), t), p, gen, init: x, t, size });
    cards.set('collatz--live97', { svg: withInit(97), p, gen, init: 97, live: true, size });
    cards.set('collatz--live27', { svg: gen.svg, p, gen, init: 27, live: true, size });
    // the same file, other initial values chosen by the image's URL fragment (altInits);
    // an unknown fragment leaves the initial value of the style attribute
    const alt = await generate(p.wasm, { export: p.export, init: p.init, steps: STEPS, haltValue: p.haltValue ?? null, title: name, wasmName: `${name}.wasm`, altInits: [97, 871] });
    const altSize = cardSize(alt, p);
    for (const [x, t, fragment] of [[97, alt.machine.T, 'x97'], [871, 99, 'x871'], [27, alt.machine.T, 'x5']]) {
      cards.set(`${name}--frag-${fragment}-t${t}`, { svg: pin(alt.svg, t), p, gen: alt, init: x, t, fragment, size: altSize });
    }
    // multi-step unrolling + 2D factored selection beyond 400 steps: mid-block halt and mid-block range stop
    const col600 = await generate(p.wasm, { export: p.export, init: 27, steps: 600, haltValue: 1, title: name, wasmName: `${name}.wasm` });
    const col600Size = cardSize(col600, p);
    const col600Attr = `style="${rootStyle(col600.machine)}"`;
    cards.set('collatz--n600-halt', { svg: pin(col600.svg, col600.machine.T), p, gen: col600, init: 27, t: col600.machine.T, size: col600Size });
    cards.set('collatz--n600-range', { svg: pin(col600.svg.replace(col600Attr, 'style="--rxb:77671"'), col600.machine.T), p, gen: col600, init: 77671, t: col600.machine.T, size: col600Size });
  }
  if (name === 'lfsr-rust') {
    // 1600 steps (stride 5, 320 levels) and 1003 steps (stride 4, tail block .T) checked at intermediate and final steps
    const lfsr1600 = await generate(p.wasm, { export: p.export, init: 1, steps: 1600, bits: 16, title: name, wasmName: `${name}.wasm` });
    const lfsrSize = cardSize(lfsr1600, p);
    cards.set('lfsr-rust--n1600-end', { svg: pin(lfsr1600.svg, lfsr1600.machine.T), p, gen: lfsr1600, init: 1, t: lfsr1600.machine.T, size: lfsrSize });
    cards.set('lfsr-rust--n1600-t1003', { svg: pin(lfsr1600.svg, 1003), p, gen: lfsr1600, init: 1, t: 1003, size: lfsrSize });
  }
}

// ------------------------------------------------------------------ GitHub-like server
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  const m = u.pathname.match(/^\/(card|page)\/([\w-]+)\.(svg|html)$/);
  if (!m || !cards.has(m[2])) { res.writeHead(404); res.end(); return; }
  if (m[1] === 'card') {
    res.writeHead(200, {
      'Content-Type': 'image/svg+xml',
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-cache',
    });
    res.end(cards.get(m[2]).svg);
  } else {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    const fragment = cards.get(m[2]).fragment;
    res.end(`<!doctype html><meta charset="utf-8"><body style="margin:0;background:#ffffff"><article class="markdown-body"><p><img id="card" src="/card/${m[2]}.svg${fragment ? `#${fragment}` : ''}" alt="README Runtime" style="max-width:100%"></p></article></body>`);
  }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const origin = `http://127.0.0.1:${server.address().port}`;

// motion: 'reduce' | 'no-preference'. SVG images do not see Playwright's media emulation,
// so the preference is set at the browser level where the engine allows it.
const launch = (b, motion) => {
  const cflag = motion === 'reduce' ? '--force-prefers-reduced-motion' : '--force-prefers-no-reduced-motion';
  const fprefs = { 'ui.prefersReducedMotion': motion === 'reduce' ? 1 : 0 };
  switch (b) {
    case 'chromium': return chromium.launch({ args: [cflag] });
    case 'chrome': return chromium.launch({ channel: 'chrome', args: [cflag] });
    case 'msedge': return chromium.launch({ channel: 'msedge', args: [cflag] });
    case 'firefox': return firefox.launch({ firefoxUserPrefs: fprefs });
    case 'webkit': return webkit.launch();
    default: throw new Error(`unknown browser ${b}`);
  }
};

const results = [];
const record = (browser, name, ok, detail) => {
  results.push({ browser, name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${browser.padEnd(8)} ${name.padEnd(34)} ${detail}`);
};

const pngMatchesSize = (buf, size) => buf.length >= 24 && buf.readUInt32BE(16) === size.W && buf.readUInt32BE(20) === size.H;

// The page's load event waits for the <img>; JavaScript is disabled, so no page script
// is needed (and none could run). A broken image is detected from the screenshot size.
async function shoot(page, name, expectedSize) {
  await page.goto(`${origin}/page/${name}.html`, { waitUntil: 'load' });
  let shot = await page.locator('#card').screenshot();
  if (expectedSize && !pngMatchesSize(shot, expectedSize)) {
    await page.waitForTimeout(100);
    shot = await page.locator('#card').screenshot();
  }
  return shot;
}

async function runPagePool(ctx, items, concurrency, fn) {
  const out = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    const page = await ctx.newPage();
    try {
      while (next < items.length) {
        const idx = next++;
        out[idx] = await fn(page, items[idx], idx);
      }
    } finally {
      await page.close();
    }
  });
  await Promise.all(workers);
  return out;
}

// Precompute all unique (gen, init) expectations in parallel with launching the Phase-1 browsers.
const allFrozen = [...cards.entries()].filter(([, c]) => !c.live);
const lightFrozen = allFrozen.filter(([name]) => LIGHT_CARDS.has(name));
const preloadExpectations = Promise.all([...cards.values()].map((c) => baseExpectation(c.p, c.gen, c.init)));

const sharedWebkit = new Map(); // reused across Phase 1 & Phase 2 since WebKit has no motion launch flag
try {
  // Phase 1: frozen cards (dark + light) and reduced-motion across all browsers in parallel.
  const [, phase1ByBrowser] = await Promise.all([
    preloadExpectations,
    Promise.all(browsers.map(async (b) => {
      const entries = [];
      let browser;
      try { browser = await launch(b, 'reduce'); } catch (e) {
        entries.push([b, 'launch', false, `cannot launch: ${e.message.split('\n')[0]}`]);
        return entries;
      }
      const keepOpen = b === 'webkit';
      try {
        for (const scheme of quick ? ['dark'] : ['dark', 'light']) {
          const subset = scheme === 'light' ? lightFrozen : allFrozen;
          if (!subset.length) continue;
          const ctx = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 840, height: 340 }, colorScheme: scheme });
          try {
            const schemeEntries = await runPagePool(ctx, subset, PAGE_POOL, async (page, [name, c]) => {
              const shot = await shoot(page, name, c.size);
              const e = await expectation(c.p, c.gen, c.init, c.t);
              const dec = decodeCard(shot, { steps: c.gen.machine.steps, bits: c.p.bits ?? 20 });
              const problems = compare(dec, e, c.p.bits ?? 20, c.gen.machine.stride);
              if (problems.length) fs.writeFileSync(path.join(outDir, `${b}-${scheme}-${name}.png`), shot);
              const summary = `x0=${c.init} t=${c.t} -> ${e.kind}@${e.endAt} shows ${dec.status}${e.kind === 'error' ? '' : ` ${dec.led}`}`;
              return [b, `${name} [${scheme}]`, !problems.length, problems.length ? `${summary} :: ${problems.slice(0, 3).join('; ')}` : summary];
            });
            entries.push(...schemeEntries);
          } finally {
            await ctx.close();
          }
        }
        if (b !== 'webkit' && cards.has('collatz--live27')) { // WebKit has no switch for prefers-reduced-motion
          const ctx = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 840, height: 340 } });
          try {
            const page = await ctx.newPage();
            const c = cards.get('collatz--live27');
            const shot = await shoot(page, 'collatz--live27', c.size);
            const problems = compare(decodeCard(shot, { steps: STEPS, bits: 20 }), await expectation(c.p, c.gen, 27, c.gen.machine.T));
            if (problems.length) fs.writeFileSync(path.join(outDir, `${b}-reduced-27.png`), shot);
            entries.push([b, 'reduced-motion collatz 27', !problems.length, problems.length ? problems.slice(0, 3).join('; ') : 'final state shown without animation']);
          } finally {
            await ctx.close();
          }
        }
        if (keepOpen) sharedWebkit.set(b, browser);
      } finally {
        if (!keepOpen || !sharedWebkit.has(b)) await browser.close();
      }
      return entries;
    })),
  ]);

  // Phase 2: live animation runs after frozen cards finish so CPU load cannot perturb frame timing,
  // while all browsers observe their 4.5s animation window concurrently.
  const phase2ByBrowser = cards.has('collatz--live97')
    ? await Promise.all(browsers.map(async (b) => {
      const entries = [];
      let browser = sharedWebkit.get(b) ?? null;
      if (browser) sharedWebkit.delete(b);
      else {
        try { browser = await launch(b, 'no-preference'); } catch (e) {
          entries.push([b, 'launch', false, `cannot launch: ${e.message.split('\n')[0]}`]);
          return entries;
        }
      }
      try {
        const ctx = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 840, height: 340 } });
        try {
          const page = await ctx.newPage();
          const c = cards.get('collatz--live97');
          await page.goto(`${origin}/page/collatz--live97.html`, { waitUntil: 'load' });
          const e = await expectation(c.p, c.gen, 97, c.gen.machine.T);
          const seen = [];
          for (const wait of [900, 1800, 1800]) {
            await page.waitForTimeout(wait);
            const shot = await page.locator('#card').screenshot();
            const dec = decodeCard(shot, { steps: STEPS, bits: 20 });
            const n = dec.cols.findIndex((v) => v === null);
            const visible = n === -1 ? dec.cols.length : n;
            const problems = [];
            if (dec.broken) problems.push('image did not render');
            // The newest column can be caught mid-update by the screenshot; all older columns
            // and the register (which may lag one step) must match the trace exactly.
            for (let k = 0; k < visible - 1; k++) if (dec.cols[k] !== e.values[k]) problems.push(`col ${k}: ${dec.cols[k]} != ${e.values[k]}`);
            if (![visible - 1, visible - 2, visible].some((k) => k >= 0 && e.values[k] === dec.led)) problems.push(`register ${dec.led} not near step ${visible - 1}`);
            if (dec.status !== 'running') problems.push(`status ${dec.status}, expected running`);
            seen.push(visible);
            if (problems.length) fs.writeFileSync(path.join(outDir, `${b}-live-${seen.length}.png`), shot);
            entries.push([b, `live collatz 97 sample ${seen.length}`, !problems.length, `visible steps=${visible} register=${dec.led}${problems.length ? ' :: ' + problems.slice(0, 3).join('; ') : ''}`]);
          }
          entries.push([b, 'live collatz 97 clock advances', seen[0] < seen[1] && seen[1] < seen[2] && seen[0] < STEPS, `visible steps ${seen.join(' -> ')}`]);
        } finally {
          await ctx.close();
        }
      } finally {
        await browser.close();
      }
      return entries;
    }))
    : browsers.map(() => []);

  for (let i = 0; i < browsers.length; i++) {
    for (const args of phase1ByBrowser[i]) record(...args);
    for (const args of phase2ByBrowser[i]) record(...args);
  }
} finally {
  for (const br of sharedWebkit.values()) await br.close();
  server.close();
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed (${browsers.join(', ')}; ${programNames.length} programs)`);
fs.writeFileSync(path.join(outDir, 'results.json'), JSON.stringify(results, null, 2));
process.exit(failed.length ? 1 : 0);
