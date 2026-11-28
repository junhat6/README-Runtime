// Wasm -> IR -> CSS: for many instruction patterns and inputs, the real WebAssembly engine,
// the IR's exact semantics and the generated CSS (under every browser arithmetic model)
// must agree.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compileStep, UnsupportedError } from '../src/compiler/program.js';
import { evalExact } from '../src/compiler/ir.js';
import { translate, MODELS, V, evalAst, storeInteger, toCss, STORED_LIMIT } from '../src/compiler/css.js';
import { unary, op, c, get, set, tee, I32, I64 } from './helpers/wasm-builder.js';

const SMALL = [0, 1, 2, 3, 7, 8, 15, 16, 27, 100, 255, 256, 1000, 4095, 65535, 99999, 999999, -1, -2, -7, -8, -100, -999, -65536, -999999];

async function realRun(bytes, x) {
  const { instance } = await WebAssembly.instantiate(bytes);
  try { return { value: instance.exports.f(x) | 0, trap: false }; } catch (e) {
    if (e instanceof WebAssembly.RuntimeError) return { value: null, trap: true };
    throw e;
  }
}

// Evaluate the translated step (with its range guards) under a browser arithmetic model.
// `flagged` is what the card would show as OUT OF RANGE: a guard fired or the new state
// cannot be stored exactly.
function cssEval(program, x, model) {
  const roots = [{ node: program.step, name: 'out' }];
  if (program.trap) roots.push({ node: program.trap, name: 'trap' });
  const { defs, guards } = translate(roots, () => V('in'), { tempPrefix: 't', inputRange: { lo: -STORED_LIMIT, hi: STORED_LIMIT }, checkedRoots: new Set(['out', 'trap']) });
  const env = new Map([['in', model.store(x)]]);
  const get = (n) => env.get(n);
  for (const d of defs) env.set(d.name, storeInteger(evalAst(d.ast, get, model), model));
  const out = env.get('out');
  const flagged = guards.some((g) => evalAst(g, get, model) !== 0) || Math.abs(out) > STORED_LIMIT;
  return { out, flagged, trap: program.trap ? env.get('trap') : 0 };
}

// The property every card relies on: for each input, under every browser model, the CSS
// either equals the real WebAssembly result or raises its range flag. Never a silent wrong
// value. `mustBeExact` lists inputs that may not be flagged.
async function check(name, body, inputs = SMALL, opts = {}) {
  const bytes = unary(body, opts);
  const program = compileStep(bytes, { exportName: 'f' });
  let exact = 0;
  for (const x of inputs) {
    const real = await realRun(bytes, x);
    const [ir] = evalExact([program.step], [x]);
    const irTrap = program.trap ? evalExact([program.trap], [x])[0] : 0;
    assert.equal(irTrap, real.trap ? 1 : 0, `${name}: IR trap flag for x=${x}`);
    if (real.trap) continue;
    assert.equal(ir, real.value, `${name}: IR for x=${x}`);
    const flags = [];
    for (const [m, model] of Object.entries(MODELS)) {
      const css = cssEval(program, x, model);
      assert.equal(css.trap, 0, `${name}: CSS trap flag for x=${x} (${m})`);
      if (!css.flagged) assert.equal(css.out, real.value, `${name}: CSS (${m}) for x=${x} is wrong and not flagged`);
      flags.push(css.flagged);
    }
    assert.ok(flags.every((f) => f === flags[0]), `${name}: models disagree on the range flag for x=${x}`);
    if (Math.abs(real.value) > STORED_LIMIT) assert.ok(flags[0], `${name}: result ${real.value} for x=${x} must be flagged`);
    if (!flags[0]) exact++;
    if ((opts.mustBeExact ?? []).includes(x)) assert.ok(!flags[0], `${name}: x=${x} should compute exactly`);
  }
  assert.ok(exact > 0, `${name}: every input was flagged`);
  return program;
}

test('arithmetic', async () => {
  await check('x*3+1', [get(0), c(3), op.mul, c(1), op.add]);
  await check('x-1000', [get(0), c(1000), op.sub]);
  await check('1000-x', [c(1000), get(0), op.sub]);
  await check('x*x', [get(0), get(0), op.mul], [0, 1, 2, -3, 99, -999, 999]);
  await check('div_s 7', [get(0), c(7), op.div_s]);
  await check('div_s -3', [get(0), c(-3), op.div_s]);
  await check('rem_s 7', [get(0), c(7), op.rem_s]);
  await check('div_u 10', [get(0), c(10), op.div_u]);
  await check('rem_u 10', [get(0), c(10), op.rem_u]);
  await check('rem_u 1000 (C unsigned %)', [get(0), c(31), op.mul, c(7), op.add, c(1000), op.rem_u]);
  await check('div_u -3 (divisor >= 2^31)', [get(0), c(-3), op.div_u]);
  await check('rem_u -3 (divisor >= 2^31)', [get(0), c(-3), op.rem_u], SMALL.filter((x) => x >= -3));
});

test('division by a variable traps exactly when wasm traps', async () => {
  const p = await check('100/x', [c(100), get(0), op.div_s], [0, 1, -1, 3, -7, 100, 1000]);
  assert.ok(p.trap, 'trap condition expected');
  await check('100%x', [c(100), get(0), op.rem_s], [0, 1, -1, 3, -7, 100]);
});

test('bitwise with constants and variables', async () => {
  await check('x&1', [get(0), c(1), op.and]);
  await check('x&255', [get(0), c(255), op.and]);
  await check('x&-16', [get(0), c(-16), op.and]);
  await check('x&0x5a5a', [get(0), c(0x5a5a), op.and]);
  await check('x|0x101', [get(0), c(0x101), op.or]);
  await check('x^0xff', [get(0), c(0xff), op.xor]);
  await check('~x', [get(0), c(-1), op.xor]);
  await check('x&(x>>1)', [get(0), get(0), c(1), op.shr_s, op.and]);
  await check('x^(x>>2)', [get(0), get(0), c(2), op.shr_s, op.xor]);
  await check('x|(x<<1)', [get(0), get(0), c(1), op.shl, op.or], SMALL.filter((x) => Math.abs(x) < 400000));
});

test('shifts', async () => {
  await check('x<<3', [get(0), c(3), op.shl], SMALL.filter((x) => Math.abs(x) < 100000));
  await check('x>>3 (s)', [get(0), c(3), op.shr_s]);
  await check('x>>>3 (u)', [get(0), c(3), op.shr_u], SMALL.filter((x) => x >= 0));
  await check('x>>>12 (u, negative)', [get(0), c(12), op.shr_u], [-1, -2, -4096, -999999, 5, 4096]);
  await check('x<<(x&3)', [get(0), get(0), c(3), op.and, op.shl], SMALL.filter((x) => Math.abs(x) < 100000));
  await check('x>>(x&7)', [get(0), get(0), c(7), op.and, op.shr_s]);
  await check('rotl 0 / rotr 32', [get(0), c(32), op.rotr]);
});

test('comparisons and select', async () => {
  for (const [name, o] of Object.entries({ eq: op.eq, ne: op.ne, lt_s: op.lt_s, gt_s: op.gt_s, le_s: op.le_s, ge_s: op.ge_s, lt_u: op.lt_u, gt_u: op.gt_u, le_u: op.le_u, ge_u: op.ge_u })) {
    await check(`x ${name} 7`, [get(0), c(7), o]);
    await check(`x ${name} -7`, [get(0), c(-7), o]);
    await check(`-7 ${name} x`, [c(-7), get(0), o]);
  }
  await check('eqz', [get(0), op.eqz]);
  await check('select(x&1 ? 3x+1 : x>>1)', [get(0), c(3), op.mul, c(1), op.add, get(0), c(1), op.shr_s, get(0), c(1), op.and, op.select]);
  await check('select(x : -x, x<0)', [c(0), get(0), op.sub, get(0), get(0), c(0), op.lt_s, op.select]);
});

test('unary bit counting and sign extension', async () => {
  await check('clz', [get(0), op.clz]);
  await check('ctz', [get(0), op.ctz]);
  await check('popcnt', [get(0), op.popcnt]);
  await check('extend8_s', [get(0), op.extend8_s]);
  await check('extend16_s', [get(0), op.extend16_s]);
});

test('structured control flow', async () => {
  // if (x < 10) x = x + 100 else x = x - 1; return x
  await check('if/else on local', [
    get(0), c(10), op.lt_s, op.if, 0x40, get(0), c(100), op.add, set(0), op.else, get(0), c(1), op.sub, set(0), op.end, get(0),
  ]);
  // if (result i32)
  await check('if with result', [get(0), c(1), op.and, op.if, I32, get(0), c(3), op.mul, op.else, get(0), c(2), op.div_s, op.end]);
  // block + br_if early exit: if (x == 0) return 42; else return x*2
  await check('block/br_if', [
    op.block, I32, c(42), get(0), op.eqz, op.br_if, 0, op.drop, get(0), c(2), op.mul, op.end,
  ]);
  // early return
  await check('return', [get(0), c(5), op.gt_s, op.if, 0x40, c(1), op.return, op.end, c(0)]);
  // br_table on x&3
  await check('br_table', [
    op.block, 0x40, op.block, 0x40, op.block, 0x40,
    get(0), c(3), op.and, op.br_table, 2, 0, 1, 2,
    op.end, c(10), op.return,
    op.end, c(20), op.return,
    op.end, c(30),
  ]);
  // nested blocks with locals
  await check('nested', [
    op.block, 0x40, op.block, 0x40,
    get(0), c(0), op.lt_s, op.br_if, 1,
    get(0), c(1000), op.gt_s, op.br_if, 0,
    get(0), c(1), op.add, set(1), op.br, 1,
    op.end, c(-1), set(1),
    op.end, get(1),
  ], SMALL, { locals: [I32] });
  // tee
  await check('local.tee', [get(0), c(5), op.add, tee(1), get(1), op.mul], [0, 1, -5, 30, -300], { locals: [I32] });
});

test('calls are inlined; traps from unreachable are tracked', async () => {
  const helper = { name: 'sq', params: [I32], results: [I32], body: [get(0), get(0), op.mul], export: false };
  await check('call', [get(0), op.call, 1, c(1), op.add], [0, 2, -3, 100, -999], { extraFuncs: [helper] });
  await check('unreachable when x<0', [get(0), c(0), op.lt_s, op.if, 0x40, op.unreachable, op.end, get(0)], [0, 1, -1, 5, -5]);
});

test('immutable globals are constants', async () => {
  await check('global', [get(0), op.global_get, 0, op.add], SMALL, { globals: [{ type: I32, mutable: false, init: 1234 }] });
});

test('unsupported features fail with precise errors', () => {
  const cases = [
    [[op.loop, 0x40, op.end, get(0)], /loop/],
    [[c(0), op.i32_load, 2, 0], /linear memory/, { memory: true }],
    [[op.global_get, 0], /mutable global/, { globals: [{ type: I32, mutable: true, init: 0 }] }],
    [[get(0), op.call, 0], /imported function env\.ext/, { imports: [{ module: 'env', name: 'ext', params: [I32], results: [I32] }] }],
    [[get(0), op.call, 0], /recursion/],
    [[op.i64_const, 1, op.drop, get(0)], /i64|only i32/],
    [[get(0), get(0), op.rotl], /variable rotation/],
  ];
  for (const [body, re, opts = {}] of cases) {
    let bytes;
    if (opts.imports) {
      bytes = unary([get(0), op.call, 0], { imports: opts.imports });
    } else bytes = unary(body, opts);
    assert.throws(() => compileStep(bytes, { exportName: 'f' }), (e) => e instanceof UnsupportedError && re.test(e.message), `expected ${re}`);
  }
});

test('export selection and signature errors', () => {
  const bytes = unary([get(0)]);
  assert.throws(() => compileStep(bytes, { exportName: 'nope' }), /export "nope".*not found.*f\(i32\) -> i32/);
  const bad = unary([get(0)], { extraFuncs: [{ name: 'two', params: [I32, I32], results: [I32], body: [get(0)] }] });
  assert.throws(() => compileStep(bad, { exportName: 'two' }), /must have signature \(i32\) -> i32/);
  assert.throws(() => compileStep(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]), { exportName: 'f' }), /not a WebAssembly binary/);
});

test('serialized CSS is plain calc() text', () => {
  const p = compileStep(unary([get(0), c(3), op.mul, c(1), op.add]), { exportName: 'f' });
  const { defs } = translate([{ node: p.step, name: 'out' }], () => V('in'));
  assert.equal(toCss(defs[0].ast), 'calc(var(--in) * 3 + 1)');
});

// Final critic review, FB1: the bit templates are exact below 2^23 only; operands between 2^23
// and 2^24 must be flagged, never computed wrongly.
test('bit-level operations on operands in [2^23, 2^24) are exact or flagged', async () => {
  const W = [0, 1, -1, 300000, 531676, 600000, 935545, -705894, 999999, -999999];
  await check('popcnt(x*16)+x', [get(0), c(16), op.mul, op.popcnt, get(0), op.add], W);
  await check('clz(x*16)+x', [get(0), c(16), op.mul, op.clz, get(0), op.add], W);
  await check('((x*9)&0xF00000)>>16 + x', [get(0), c(9), op.mul, c(0xF00000), op.and, c(16), op.shr_s, get(0), op.add], W);
  await check('((x*12)|x)>>4', [get(0), c(12), op.mul, get(0), op.or, c(4), op.shr_s], W);
  await check('popcnt((x*9)<<20)', [get(0), c(9), op.mul, c(20), op.shl, op.popcnt], W);
  await check('((x*16)&~2)>>16 + 7', [get(0), c(16), op.mul, c(-3), op.and, c(16), op.shr_s, c(7), op.add], W);
  await check('(x<<15)&0x8000 (rewritten to (x&1)<<15)', [get(0), c(15), op.shl, c(0x8000), op.and], W);
});

// Final critic review, FB2: WebKit evaluates a/b as a*(1/b); exact multiples must still divide exactly.
test('division by awkward divisors is exact in every model, WebKit included', async () => {
  for (const d of [49, 98, 237, 729, 32749, 65521]) {
    const xs = [d, 2 * d, 3 * d, 13 * d, d - 1, d + 1, -d, -7 * d, Math.floor(999999 / d) * d, 0, 1];
    await check(`x/${d}`, [get(0), c(d), op.div_s], xs);
    await check(`x%${d}`, [get(0), c(d), op.rem_s], xs);
    await check(`x/u${d}`, [get(0), c(d), op.div_u], xs);
    await check(`x%u${d}`, [get(0), c(d), op.rem_u], xs);
  }
});

// AGENTS.md tells authors how to bound a value (a view's markup, a storable intermediate):
// these are the ranges the analysis derives for every state within ±999,999.
test('value ranges: % by a constant and masks bound a value for every state', async () => {
  const { analyzeRanges } = await import('../src/compiler/range.js');
  const range = (body) => {
    const p = compileStep(unary(body), { exportName: 'f' });
    const r = analyzeRanges([p.step], { lo: -STORED_LIMIT, hi: STORED_LIMIT }).get(p.step.id);
    return [r.lo, r.hi];
  };
  assert.deepEqual(range([get(0), c(10), op.rem_s]), [-9, 9]); // x % 10: negative for negative x
  assert.deepEqual(range([get(0), c(10), op.rem_s, c(10), op.add, c(10), op.rem_s]), [0, 9]); // ((x % 10) + 10) % 10
  assert.deepEqual(range([get(0), c(4095), op.and]), [0, 4095]);
});

// select narrows by its condition (#9; t-rex-runner's clamps left values as wide as before, so
// they were copied into every use). Wasm select: (ifTrue, ifFalse, cond).
const sel = (t, f, cond) => [...t, ...f, ...cond, op.select];
const x = get(0);
const clampLo = sel(c(0), x, [...x, ...c(0), op.lt_s]);                       // x < 0 ? 0 : x
const clamp4095 = sel(c(4095), clampLo, [...x, ...c(4095), op.gt_s]);           // x > 4095 ? 4095 : (x < 0 ? 0 : x)
const clamp4095b = sel(c(0), sel(c(4095), x, [...x, ...c(4095), op.gt_s]), [...x, ...c(0), op.lt_s]); // the other order
const NARROW = {
  'x < 0 ? 0 : x': [clampLo, [0, 999999]],
  'clamp(x, 0, 4095)': [clamp4095, [0, 4095]],
  'clamp(x, 0, 4095), other order': [clamp4095b, [0, 4095]],
  'x < 0 ? 0 : x % 10': [sel(c(0), [...x, ...c(10), op.rem_s], [...x, ...c(0), op.lt_s]), [0, 9]],
  'x <u 10 ? x : 5': [sel(x, c(5), [...x, ...c(10), op.lt_u]), [0, 9]],
  'x >u 9 ? 9 : x': [sel(c(9), x, [...x, ...c(9), op.gt_u]), [0, 9]],
  '10 <u x ? 0 : x (const on the left)': [sel(c(0), x, [...c(10), ...x, op.lt_u]), [0, 10]],
  'x >=u 3 ? 0 : x': [sel(c(0), x, [...x, ...c(3), op.ge_u]), [0, 2]],
  'x == 5 ? x : 0': [sel(x, c(0), [...x, ...c(5), op.eq]), [0, 5]],
  'x != 999999 ? 0 : x': [sel(c(0), x, [...x, ...c(999999), op.ne]), [0, 999999]],
  '(x & 7) < 0 ? 99999999 : x & 7 (arm never chosen)': [sel(c(99999999), [...x, ...c(7), op.and], [...x, ...c(7), op.and, ...c(0), op.lt_s]), [0, 7]],
  'x <u 0 ? 99999999 : x & 7 (never true)': [sel(c(99999999), [...x, ...c(7), op.and], [...x, ...c(0), op.lt_u]), [0, 7]],
  'x >= 0 && x < 100 ? x : 0': [sel(x, c(0), [...x, ...c(0), op.ge_s, ...x, ...c(100), op.lt_s, op.and]), [0, 99]],
  'x < 0 || x > 99 ? 0 : x': [sel(c(0), x, [...x, ...c(0), op.lt_s, ...x, ...c(99), op.gt_s, op.or]), [0, 99]],
  'y = 3x: y < 0 ? 0 : y > 4095 ? 4095 : y': [sel(c(0), sel(c(4095), [...x, ...c(3), op.mul], [...x, ...c(3), op.mul, ...c(4095), op.gt_s]), [...x, ...c(3), op.mul, ...c(0), op.lt_s]), [0, 4095]],
};

test('value ranges: a select is narrowed by its condition (clamps, min/max, unsigned bounds, && and ||)', async () => {
  const { analyzeRanges } = await import('../src/compiler/range.js');
  for (const [name, [body, want]] of Object.entries(NARROW)) {
    const p = compileStep(unary(body), { exportName: 'f' });
    const r = analyzeRanges([p.step], { lo: -STORED_LIMIT, hi: STORED_LIMIT }).get(p.step.id);
    assert.deepEqual([r.lo, r.hi], want, name);
  }
});

test('narrowed selects stay exact or flagged in every browser model, also beyond the clamp', async () => {
  const W = [...SMALL, 4094, 4096, 1365, 1366, 5592405, -5592405, 16777215, 3, 9, 10, 11, 100, 99];
  for (const [name, [body]] of Object.entries(NARROW)) await check(name, body, W.filter((v) => Math.abs(v) <= STORED_LIMIT));
  // a narrowed value used several times is stored once: y = clamp(x * 3, 0, 4095) in y*y % 1000 + 7y + y/4
  const y = NARROW['y = 3x: y < 0 ? 0 : y > 4095 ? 4095 : y'][0];
  const body = [...y, ...y, op.mul, ...c(1000), op.rem_s, ...y, ...c(7), op.mul, op.add, ...y, ...c(2), op.shr_s, op.add];
  const program = await check('clamped and reused', body, W.filter((v) => Math.abs(v) <= STORED_LIMIT));
  const { defs, temps } = translate([{ node: program.step, name: 'out' }], () => V('in'), { tempPrefix: 't', inputRange: { lo: -STORED_LIMIT, hi: STORED_LIMIT }, checkedRoots: new Set(['out']) });
  assert.ok(defs.some((d) => temps.includes(d.name) && d.node.op === 'select'), 'the clamped value is a stored temporary');
});

// Random programs of compares, selects (clamps among them), masks and arithmetic: the CSS, with
// the narrowed ranges deciding what is stored and what is guarded, equals the real Wasm or
// raises its range flag, in every model. A fixed seed: the same programs on every run.
test('random selects and compares: exact or flagged in every model (fixed seed)', async () => {
  let seed = 0x5eed1234;
  const rnd = (n) => { seed ^= seed << 13; seed >>>= 0; seed ^= seed >>> 17; seed ^= seed << 5; seed >>>= 0; return seed % n; };
  const pick = (xs) => xs[rnd(xs.length)];
  const CONSTS = [-999999, -4096, -100, -7, -1, 0, 1, 3, 7, 9, 10, 100, 4095, 4096, 65535, 999999];
  const CMPS = ['lt_s', 'le_s', 'gt_s', 'ge_s', 'eq', 'ne', 'lt_u', 'le_u', 'gt_u', 'ge_u'];
  const gen = (d) => {
    const k = d <= 0 ? rnd(2) : rnd(8);
    if (k === 0) return x;
    if (k === 1) return c(pick(CONSTS));
    if (k === 2) return [...gen(d - 1), ...gen(d - 1), pick([op.add, op.sub])];
    if (k === 3) return [...gen(d - 1), ...c(pick([2, 3, -5, 1000])), op.mul];
    if (k === 4) return [...gen(d - 1), ...c(pick([7, 4095, 10, 1000, -4])), pick([op.and, op.rem_s, op.rem_u, op.shr_s, op.shr_u])];
    if (k === 5) { const g = gen(d - 1); const lo = pick([0, -7, 1]), hi = pick([9, 100, 4095]); return sel(c(lo), sel(c(hi), g, [...g, ...c(hi), op.gt_s]), [...g, ...c(lo), op.lt_s]); }
    return sel(gen(d - 1), gen(d - 1), [...gen(d - 1), ...(rnd(2) ? c(pick(CONSTS)) : gen(d - 1)), op[pick(CMPS)]]);
  };
  const inputs = [0, 1, -1, 7, -7, 9, 10, 99, 100, 101, 4094, 4095, 4096, -4096, 65535, 333333, -333333, 999999, -999999];
  let programs = 0, exact = 0, flagged = 0;
  for (let i = 0; i < 250; i++) {
    const body = gen(4);
    const bytes = unary(body);
    let program;
    try { program = compileStep(bytes, { exportName: 'f' }); } catch (e) { if (e instanceof UnsupportedError) continue; throw e; }
    programs++;
    for (const v of inputs) {
      const real = await realRun(bytes, v);
      if (real.trap) continue;
      const flags = Object.entries(MODELS).map(([m, model]) => {
        const css = cssEval(program, v, model);
        if (!css.flagged) assert.equal(css.out, real.value, `program ${i} (${m}) x=${v}: wrong and not flagged`);
        return css.flagged;
      });
      assert.ok(flags.every((f) => f === flags[0]), `program ${i} x=${v}: models disagree on the range flag`);
      if (flags[0]) flagged++; else exact++;
    }
  }
  assert.ok(programs > 200 && exact > flagged, `${programs} programs, ${exact} exact, ${flagged} flagged`);
});

// Found by the random test above (seed 31676; the compiler before range narrowing did the same):
// a select of two constants was f + (t - f) * c; with a constant beyond float32's exact integers,
// Firefox computed (x & 7) >= 0 ? 5 : 99999999 as 100000000 - 99999992 = 8, small enough to pass
// every guard.
test('a select of two constants stays exact when one constant is beyond float32 integers', async () => {
  await check('(x & 7) >= 0 ? 5 : 99999999', sel(c(5), c(99999999), [...x, ...c(7), op.and, ...c(0), op.ge_s]), SMALL, { mustBeExact: [0, 1, -1, 999999] });
  await check('x == 0 ? 1 : 536863007', sel(c(1), c(536863007), [...x, op.eqz]), SMALL, { mustBeExact: [0] });
  await check('x < 0 ? -2147483648 : 7', sel(c(-2147483648), c(7), [...x, ...c(0), op.lt_s]), SMALL, { mustBeExact: [0, 1, 999999] });
});
