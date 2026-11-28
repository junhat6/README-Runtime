// What a card asks of its viewers: the clock's loops, and the performance report and
// warnings (with a fix for readme-runtime.json) that build returns.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import url from 'node:url';
import { spawnSync } from 'node:child_process';
import { generate, OptionError, DEFAULTS } from '../src/generate.js';
import { perfReport, PERF_LIMITS } from '../src/perf.js';

const root = path.resolve(path.dirname(url.fileURLToPath(import.meta.url)), '..');
const collatz = fs.readFileSync(path.join(root, 'examples/collatz/collatz.wasm'));
const base = { export: 'step', init: 27, steps: 40, haltValue: 1 };
const clock = (svg) => svg.match(/\.C\{animation:([^}]*)\}/)[1];

test('loops: a finite clock stops on the last step, "infinite" keeps running', async () => {
  // the default ("auto"): whole runs for at least a minute; 53 clock steps x 150 ms = 7.95 s
  const auto = await generate(collatz, base);
  assert.equal(DEFAULTS.loops, 'auto');
  assert.match(clock(auto.svg), /^rrclk 7950ms steps\(53,jump-none\) 8 forwards$/);
  assert.deepEqual([auto.perf.report.loops, auto.perf.report.activeSeconds], [8, 63.6]);
  assert.match(clock((await generate(collatz, { ...base, steps: 400, stepMs: 1000 })).svg), / 1 forwards$/);
  assert.match(clock((await generate(collatz, { ...base, loops: 3 })).svg), /^rrclk \d+ms steps\(53,jump-none\) 3 forwards$/);
  assert.match(clock((await generate(collatz, { ...base, loops: 'infinite' })).svg), /^rrclk \d+ms steps\(53,jump-none\) infinite$/);
  for (const loops of [0, -1, 1.5, 'forever', null]) {
    await assert.rejects(generate(collatz, { ...base, loops }), (e) => e instanceof OptionError && /"loops"/.test(e.message), String(loops));
  }
});

test('perf report: update rate, run length and display size, with a fix per warning', async () => {
  const r = await generate(collatz, { ...base, stepMs: 60, loops: 2 });
  assert.equal(r.perf.report.updatesPerSecond, 16.7);
  assert.equal(r.perf.report.loopSeconds, 3.2); // (40 + 12 + 1) x 60 ms
  assert.equal(r.perf.report.activeSeconds, 6.4);
  assert.ok(r.perf.report.displayElements > 50 && r.perf.report.gzipBytes < r.perf.report.bytes);
  assert.deepEqual(r.perf.warnings.map((w) => [w.code, w.fix]), [['PERF_FAST_CLOCK', { stepMs: 150 }]]);
  const long = perfReport({ ...DEFAULTS, ...base, steps: PERF_LIMITS.longRun + 1, loops: 'infinite' }, r.svg);
  assert.deepEqual(long.warnings.map((w) => w.code), ['PERF_ENDLESS', 'PERF_LONG_RUN']);
  assert.ok(long.warnings.every((w) => w.message.length > 40 && Object.keys(w.fix).length === 1));
});

test('build --json reports perf and warnings, also for a card that did not change', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rr-perf-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
  fs.copyFileSync(path.join(root, 'examples/collatz/collatz.wasm'), path.join(dir, 'c.wasm'));
  fs.writeFileSync(path.join(dir, 'readme-runtime.json'), JSON.stringify({ cards: [{ name: 'c', wasm: 'c.wasm', init: 27, altInits: [97, -5], steps: 40, halt: 1, stepMs: 60, loops: 1 }] }));
  for (const state of ['written', 'cached']) {
    const r = spawnSync(process.execPath, [path.join(root, 'bin/readme-runtime.js'), 'build', '--json'], { cwd: dir, encoding: 'utf8' });
    const card = JSON.parse(r.stdout).cards[0];
    assert.equal(card.card, state);
    assert.equal(card.perf.updatesPerSecond, 16.7);
    assert.deepEqual(card.warnings.map((w) => w.code), ['PERF_FAST_CLOCK'], state);
    // each other initial value gets its own URL: WebKit shares the document of same-URL images
    assert.deepEqual(card.embed, ['![c](readme-runtime/c.svg)', '![c from 97](readme-runtime/c.svg?x97#x97)', '![c from -5](readme-runtime/c.svg?x-5#x-5)'], state);
  }
});

// Where a card's bytes are (#9): t-rex-runner's first card was 4.0 MB, and build said only
// PERF_LONG_RUN. perf.css splits the file; cards[].step says what one step is made of.
test('perf.css splits the file; cards[].step names copied wide values and per-bit and/or/xor', async () => {
  const { unary, op, c, get, set } = await import('./helpers/wasm-builder.js');
  const r = await generate(collatz, base);
  const css = r.perf.report.css;
  assert.equal(css.stepCopies, 2);
  assert.ok(css.step > 300 && css.display > 300 && css.root > 50, JSON.stringify(css));
  assert.ok(css.step * css.stepCopies + css.display + css.root < r.perf.report.bytes);
  assert.deepEqual([r.step.bitwise, r.step.wideValues, r.step.warnings], [0, 0, undefined]);
  // y = (((x * 3 + 7) * 5 - 11) * 7 + 13) may exceed ±999,999 for some state: copied into its 3 uses
  const y = [get(0), c(3), op.mul, c(7), op.add, c(5), op.mul, c(11), op.sub, c(7), op.mul, c(13), op.add];
  const wide = await generate(unary([...y, c(1000), op.rem_s, ...y, c(999), op.rem_s, op.add, ...y, c(998), op.rem_s, op.add]), { export: 'f', init: 5, steps: 4 });
  // (and its large parts are counted too: the list is ordered by the bytes copying adds)
  assert.deepEqual(wide.step.widest.map((w) => [w.expr, w.uses]), [['(((((x * 3) + 7) * 5) - 11) * 7) + 13', 3], ['((((x * 3) + 7) * 5) - 11) * 7', 3]]);
  assert.deepEqual(wide.step.widest[0].range, [-104999714, 105000076]);
  assert.equal(wide.step.wideValues, 2);
  // 30 rounds of x = (x ^ (x >>> k)) & 0xffff: each xor of two values expands per bit
  const body = [];
  for (let k = 1; k <= 30; k++) body.push(get(0), get(0), c((k % 15) + 1), op.shr_u, op.xor, c(0xffff), op.and, set(0));
  const big = await generate(unary([...body, get(0)]), { export: 'f', init: 12345, steps: 6 });
  assert.equal(big.step.bitwise, 30);
  assert.ok(big.step.bytes > PERF_LIMITS.stepBytes, String(big.step.bytes));
  assert.deepEqual(big.step.warnings.map((w) => w.code), ['STEP_LARGE_CSS']);
  // the first round shifts the unmasked state: x >>> 2 is up to 2^30 for a negative state
  assert.match(big.step.warnings[0].message, /^one step is [\d.]+ kB of CSS, written 2 times \([\d.]+ kB of the [\d.]+ kB file\) and evaluated for each step by the first render: 1 shared value that may exceed ±999,999 for some state is copied into each use \(largest: x >>> 2, 25 uses, [\d.]+ kB\); 30 and\/or\/xor of two values .* expand into one term per bit\. /);
  // the same with a mask instead of the xor stays small
  const masked = [];
  for (let k = 1; k <= 30; k++) masked.push(get(0), c((k % 15) + 1), op.shr_u, get(0), op.add, c(0xffff), op.and, set(0));
  const small = await generate(unary([...masked, get(0)]), { export: 'f', init: 12345, steps: 6 });
  assert.equal(small.step.bitwise, 0);
  assert.ok(small.step.bytes * 10 < big.step.bytes && !small.step.warnings, `${small.step.bytes} vs ${big.step.bytes}`);
});
