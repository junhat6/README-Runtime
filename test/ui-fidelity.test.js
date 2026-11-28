import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { generate } from '../src/generate.js';
import { normalizeLengthZeros } from '../src/ui/style-values.js';
import { bundleEntry, renderWith } from '../src/ui/bundle.js';
import { inferTemplate, instantiate, templateToXhtml } from '../src/ui/infer.js';
import { parseHtml, toXhtml } from '../src/ui/html.js';

async function component(t, source) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rr-fidelity-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
  fs.writeFileSync(path.join(dir, 'demo.jsx'), source);
  return bundleEntry('demo.jsx', { cwd: dir });
}
const view = (name, lo, hi) => ({ name, range: { lo, hi } });
const direct = (bundle, values) => toXhtml(parseHtml(renderWith(bundle, values)));
const serialize = (template) => templateToXhtml(template, (name) => `v_${name}`);
const cases = (markup) => (markup.match(/<rr-case /g) ?? []).length;

test('React numeric lengths can cross zero without narrowing the view or editing the component', async (t) => {
  const bundle = await component(t, `export default function Demo({ x }) {
    return <div style={{ width: 200, height: 100 }}><i style={{ left: x, top: -x, marginLeft: x * 2, opacity: x / 200, '--n': x }} /></div>;
  }`);
  const { template, info } = inferTemplate(bundle, [view('x', 0, 128)], { base: { x: 0 } });
  assert.equal(info.discrete.length, 0);
  const { markup } = serialize(template);
  assert.match(markup, /left:calc\(\(var\(--v_x\)\) \* 1px\)/);
  assert.match(markup, /opacity:calc\(var\(--v_x\) \* 0\.005\)/);
  assert.match(markup, /--n:calc\(var\(--v_x\)\)/);
  for (const x of [1, 63, 128]) assert.equal(instantiate(template, { x }), direct(bundle, { x }));
  assert.match(instantiate(template, { x: 0 }), /left:0px;top:0px;margin-left:0px;opacity:0;--n:0/);
});

test('equivalent variants share markup while all discrete values and base fallback remain selectable', async (t) => {
  const bundle = await component(t, `export default function Demo({ mode, x }) {
    return <div><b className={mode % 2 ? 'odd' : 'even'} style={{ left: 10 + x }}>{x}</b></div>;
  }`);
  const { template, info } = inferTemplate(bundle, [view('mode', 0, 31), view('x', 0, 100)], { base: { mode: 7, x: 0 } });
  const { markup, css } = serialize(template);
  assert.equal(cases(markup), 2, 'only two visually distinct subtrees are stored');
  assert.equal(info.discrete[0].combinations, 32);
  assert.equal(info.discrete[0].variants, 2);
  for (let mode = 0; mode < 32; mode++) {
    assert.equal(instantiate(template, { mode, x: 53 }), direct(bundle, { mode, x: 53 }));
    if (mode % 2 === 0) assert.ok(css.includes(`style(--v_mode: ${mode})`));
  }
  assert.match(markup, /class="rr-c [^"]*rr-d"><b class="odd"/);
});

test('conditional children keep a shared parent, prefix and suffix once, including an empty case', async (t) => {
  const bundle = await component(t, `export default function Demo({ on, x }) {
    return <main style={{ width: 200, height: 100 }}><header>shared header</header>{on ? <b style={{ left: 1 + x }}>badge {x}</b> : null}<footer>shared footer</footer></main>;
  }`);
  const { template, info } = inferTemplate(bundle, [view('on', 0, 1), view('x', 0, 100)], { base: { on: 0, x: 0 } });
  const { markup } = serialize(template);
  assert.equal((markup.match(/<main /g) ?? []).length, 1);
  assert.equal((markup.match(/<header>/g) ?? []).length, 1);
  assert.equal((markup.match(/<footer>/g) ?? []).length, 1);
  assert.equal(cases(markup), 2);
  assert.equal(info.discrete[0].path, '0.1');
  const { rootSize } = await import('../src/ui/index.js');
  assert.deepEqual(rootSize(template), { width: 200, height: 100 });
  for (const on of [0, 1]) for (const x of [0, 37, 100]) {
    assert.equal(instantiate(template, { on, x }), direct(bundle, { on, x }));
  }
});

test('factoring preserves interacting switches, affine bindings and inline SVG definition ownership', async (t) => {
  const bundle = await component(t, `export default function Demo({ a, b, x }) {
    return <section><h1>shared</h1>{a ? <i className={b ? 'hot' : 'cold'} style={{ left: 1 + x }}>value {x}</i> : null}<svg width="40" height="20"><defs><linearGradient id="g"><stop stopColor="red" /></linearGradient></defs><rect width="40" height="20" fill="url(#g)" stroke={b ? 'red' : 'blue'} /></svg></section>;
  }`);
  const { template } = inferTemplate(bundle, [view('a', 0, 1), view('b', 0, 1), view('x', 0, 100)], { base: { a: 0, b: 0, x: 0 } });
  const { markup } = serialize(template);
  assert.equal((markup.match(/<h1>/g) ?? []).length, 1);
  assert.ok(!/<svg[^>]*>(?:(?!<\/svg>)[\s\S])*<rr-/.test(markup));
  assert.match(markup, /id="g-rr\d+-\d+"/);
  for (const a of [0, 1]) for (const b of [0, 1]) for (const x of [0, 91]) {
    assert.equal(instantiate(template, { a, b, x }), direct(bundle, { a, b, x }));
  }
});

test('zero normalization leaves unitless values, custom properties, explicit units and quoted CSS intact', async (t) => {
  assert.equal(normalizeLengthZeros('left:0;opacity:0;--x:0;line-height:0;stroke-width:0;content:";left:0";background:url("data:;top:0");top:0%;width:0em'),
    'left:0px;opacity:0;--x:0;line-height:0;stroke-width:0;content:";left:0";background:url("data:;top:0");top:0%;width:0em');
  const bundle = await component(t, `export default function Demo({ x }) { return <div style={{ strokeWidth: x, lineHeight: x, order: x }} />; }`);
  const { template } = inferTemplate(bundle, [view('x', 0, 100)], { base: { x: 0 } });
  for (const x of [0, 1, 100]) assert.equal(instantiate(template, { x }), direct(bundle, { x }));
});

test('compression retains the combination budget and refuses unsupported numeric formatting', async (t) => {
  const bundle = await component(t, `export default function Demo({ x }) { return <b className={x % 2 ? 'odd' : 'even'}>{String(x).padStart(3, '0')}</b>; }`);
  assert.throws(() => inferTemplate(bundle, [view('x', 0, 100)], { base: { x: 0 } }), (e) => ['UI_NONLINEAR', 'UI_VERIFY'].includes(e.code));
  const combined = await component(t, `export default function Demo({ a, b, c }) { return <b className={a + '-' + b + '-' + c} />; }`);
  assert.throws(() => inferTemplate(combined, ['a', 'b', 'c'].map((name) => view(name, 0, 8)), { base: { a: 0, b: 0, c: 0 } }),
    (e) => e.code === 'UI_TOO_MANY_VARIANTS');
});

test('UI_TOO_MANY_VARIANTS names the element, each view\'s values and the run\'s, and what each view changes (t-rex-runner)', async (t) => {
  // t-rex-runner (2026-11-28): the game-over flag and two score digits drew into one parent; the
  // digits' ranges were -9..9 for some state although the run shows 0..9, and the error named
  // only the views.
  const src = (split) => `export default function Demo({ over, d0, d1 }) {
    const digits = <><i className={'d' + d0} /><i className={'d' + d1} /></>;
    return <div style={{ width: 200, height: 40 }}>${split
    ? '<div data-part="over">{over ? <b>GAME OVER</b> : null}</div><div data-part="hi">{digits}</div>'
    : '<div data-part="hi">{over ? <b>GAME OVER</b> : null}{digits}</div>'}</div>;
  }`;
  const bundle = await component(t, src(false));
  const samples = Array.from({ length: 30 }, (_, k) => ({ over: k >= 25 ? 1 : 0, d0: k % 10, d1: Math.floor(k / 10) }));
  const views = [view('over', 0, 1), view('d0', -9, 9), view('d1', -9, 9)];
  let error;
  assert.throws(() => inferTemplate(bundle, views, { base: samples[0], samples }), (e) => { error = e; return e.code === 'UI_TOO_MANY_VARIANTS'; });
  const d = error.details;
  assert.deepEqual([d.views, d.path, d.element, d.combinations, d.limit], [['over', 'd0', 'd1'], '0.0', 'div > div[data-part="hi"]', 722, 512]);
  assert.deepEqual(d.values.d0, { lo: -9, hi: 9, count: 19, run: { lo: 0, hi: 9 } });
  assert.deepEqual(d.values.over, { lo: 0, hi: 1, count: 2, run: { lo: 0, hi: 1 } });
  assert.deepEqual(d.changes.over, [{ path: '0.0', why: ['structure'] }]);
  assert.deepEqual(d.changes.d0, [{ path: '0.0.0', why: ['attr:class'] }]);
  assert.match(error.message, /^views over, d0, d1 change element 0\.0 \(div > div\[data-part="hi"\]\) or elements inside it, .*2 x 19 x 19 = 722, more than 512\. /);
  assert.match(error.message, /d0: 19 values \(-9\.\.9; the run shows 0\.\.9\), changes 0\.0\.0 \(its class\)/);
  // either remedy the message gives works: digits bounded to what the run shows, or the flag in
  // a sibling element of its own
  const bounded = [view('over', 0, 1), view('d0', 0, 9), view('d1', 0, 9)];
  assert.equal(inferTemplate(bundle, bounded, { base: samples[0], samples }).info.discrete[0].combinations, 200);
  const apart = await component(t, src(true));
  const { info } = inferTemplate(apart, views, { base: samples[0], samples });
  assert.deepEqual(info.discrete.map((x) => [x.views, x.combinations]).sort(), [[['d0'], 19], [['d1'], 19], [['over'], 2]]);
});

test('zero-padded text numbers (padStart) are shown with one counter per digit, when they fit the width (#7, #12)', async (t) => {
  // scores and clocks: "00316", "05:09". They made UI_VERIFY (the zeros were lost) or variants.
  const bundle = await component(t, `export default function Demo({ s, m, sec }) {
    return <div style={{ width: 200, height: 30 }}><b>{String(s).padStart(5, '0')}</b> <i>{String(m).padStart(2, '0')}:{String(sec * 2 + 1).padStart(3, '0')}</i></div>;
  }`);
  const views = [view('s', 0, 999), view('m', 0, 59), view('sec', 0, 59)];
  const { template, info } = inferTemplate(bundle, views, { base: { s: 0, m: 0, sec: 0 } });
  assert.equal(info.discrete.length, 0);
  const { markup, css } = serialize(template);
  assert.match(markup, /<b><rr-n class="rr-p5" style="counter-reset:rr-d0 calc\(mod\(var\(--v_s\), 10\)\) rr-d1 calc\(mod\(round\(down, var\(--v_s\) \/ 10\), 10\)\) rr-d2 calc\(mod\(round\(down, var\(--v_s\) \/ 100\), 10\)\) rr-d3 [^"]* rr-d4 calc\(mod\(round\(down, var\(--v_s\) \/ 10000\), 10\)\)"><\/rr-n><\/b>/);
  assert.match(markup, /rr-d0 calc\(mod\(\(var\(--v_sec\) \* 2 \+ 1\), 10\)\)/);
  assert.match(css, /rr-n\.rr-p2::after \{ content: counter\(rr-d1\) counter\(rr-d0\); \}\nrr-n\.rr-p3::after \{ content: counter\(rr-d2\) counter\(rr-d1\) counter\(rr-d0\); \}\nrr-n\.rr-p5::after \{ content: counter\(rr-d4\) counter\(rr-d3\) counter\(rr-d2\) counter\(rr-d1\) counter\(rr-d0\); \}/);
  for (const v of [{ s: 0, m: 0, sec: 0 }, { s: 7, m: 5, sec: 4 }, { s: 999, m: 59, sec: 59 }]) assert.equal(instantiate(template, v), direct(bundle, v));
  // a value beyond the width over the view's range (padStart does not cut it) is not padded
  // with counters; it fails as before instead of showing wrong digits
  const wide = await component(t, 'export default function W({ n }) { return <div style={{ width: 100, height: 20 }}>{String(n).padStart(3, "0")}</div>; }');
  assert.throws(() => inferTemplate(wide, [view('n', 0, 5000)], { base: { n: 0 } }), (e) => e.code === 'UI_VERIFY');
});

test('a definition that changes with a view is switched together with what refers to it from outside (#7)', async (t) => {
  // the gradient's colour depends on "on"; the rect painting with it is in a sibling <svg>. The
  // region used to be the defining <svg> alone: its other variants rename the id, so the rect kept
  // pointing at the first variant's (hidden) gradient and never changed colour.
  const bundle = await component(t, `export default function D({ on, x }) {
    return <div style={{ width: 120, height: 40 }}>
      <i style={{ display: 'block', width: 10 + x, height: 4 }} />
      <svg width="0" height="0"><defs><linearGradient id="sib"><stop stopColor={on ? '#c00' : '#00c'} /></linearGradient></defs></svg>
      <svg width="60" height="30"><rect width="60" height="30" fill="url(#sib)" /></svg>
    </div>;
  }`);
  const { template, info } = inferTemplate(bundle, [view('on', 0, 1), view('x', 0, 50)], { base: { on: 0, x: 0 } });
  // the region holds both <svg> elements: their lowest common ancestor (the root <div> here)
  assert.deepEqual(info.discrete.map((d) => d.path), ['0']);
  const { markup } = serialize(template);
  for (const m of markup.matchAll(/<rr-case class="rr-c [^"]*">([\s\S]*?)<\/rr-case>/g)) {
    const defined = [...m[1].matchAll(/id="([^"]+)"/g)].map((x) => x[1]);
    const used = [...m[1].matchAll(/url\(#([^)]+)\)/g)].map((x) => x[1]);
    assert.deepEqual(used, defined, 'each variant paints with its own gradient');
  }
  for (const on of [0, 1]) assert.equal(instantiate(template, { on, x: 9 }), direct(bundle, { on, x: 9 }));
});

test('inside inline SVG, variants of an element are wrapped in a <g>; an <svg> with ids keeps them whole (#12)', async (t) => {
  // a colour or a child that depends on a view made the whole <svg> one variant per value
  const svg = (defs, extra) => `export default function S({ on, k, x }) {
    return <div style={{ width: 120, height: 60 }}><svg width="120" height="60">${defs}
      <rect width="120" height="60" fill="#eee" />
      <rect x="10" y="10" width="20" height="20" fill={on ? '#0a0' : '#ccc'} />
      <g>{k > 1 ? <circle cx="50" cy="30" r="8" /> : null}<path d="M60 10 L90 50" stroke="#000" />${extra}</g>
      <circle cx={x} cy="40" r="4" />
    </svg></div>;
  }`;
  const views = [view('on', 0, 1), view('k', 0, 3), view('x', 0, 100)];
  const base = { on: 0, k: 0, x: 0 };
  const local = await component(t, svg('', ''));
  const { template, info } = inferTemplate(local, views, { base });
  assert.deepEqual(info.discrete.map((d) => [d.path, d.views, d.variants]).sort(), [['0.0.1', ['on'], 2], ['0.0.2', ['k'], 2]]);
  const { markup } = serialize(template);
  assert.equal(cases(markup), 0); // no HTML wrapper
  assert.match(markup, /<rect width="120" height="60" fill="#eee"\/><g class="rr-c rr-s\d+-0 rr-d"><rect x="10" y="10" width="20" height="20" fill="#ccc"\/><\/g><g class="rr-c rr-s\d+-1"><rect [^>]*fill="#0a0"\/><\/g>/);
  assert.match(markup, /<circle cx="0" cy="40" r="4" style="cx:calc\(\(var\(--v_x\)\) \* 1px\)"\/>/);
  for (const on of [0, 1]) for (const k of [0, 3]) assert.equal(instantiate(template, { on, k, x: 37 }), direct(local, { on, k, x: 37 }));
  // an <svg> that defines or refers to an id keeps its variants whole
  const withIds = await component(t, svg('<defs><linearGradient id="gr"><stop stopColor="#00f" /></linearGradient></defs>', '<rect width="5" height="5" fill="url(#gr)" />'));
  assert.deepEqual(inferTemplate(withIds, views, { base }).info.discrete.map((d) => d.path), ['0.0']);
  // so does one where another value brings an id into a wrapped part: inferred again, whole
  const later = await component(t, svg('', "{k > 2 ? <defs><linearGradient id='late'><stop stopColor='#f00' /></linearGradient></defs> : null}"));
  const again = inferTemplate(later, views, { base });
  assert.deepEqual(again.info.discrete.map((d) => d.path), ['0.0']);
  for (const k of [0, 3]) assert.equal(instantiate(again.template, { on: 1, k, x: 5 }), direct(later, { on: 1, k, x: 5 }));
});

test('numbers in SVG geometry and paint attributes follow the views as CSS properties, without variants (#12)', async (t) => {
  // React writes SVG numbers as attributes (cx={x}); every one used to make the whole <svg> a
  // variant. (A view of two values keeps making variants, in HTML too: affinity needs 3 points.) bench/svg-binding.mjs: these are CSS properties all three engines apply in an <img>.
  const bundle = await component(t, `export default function Chart({ h, x, k }) {
    return <div style={{ width: 200, height: 100 }}><svg width="200" height="100">
      <rect x={10} y={90 - h} width={20} height={h} rx={2} fill="#2a7" />
      <circle cx={20 + x} cy={40} r={4 + k * 2} opacity={k / 5} fill="#36c" />
      <ellipse cx={150} cy={70} rx={5 + x / 4} ry={6} fill="none" stroke="#c63" strokeWidth={1 + k} strokeDashoffset={x} strokeDasharray={3 + k} />
      <text x={160} y={20} fontSize={10 + k * 4}>A</text>
    </svg></div>;
  }`);
  const views = [view('h', 0, 80), view('x', 0, 150), view('k', 0, 4)];
  const { template, info } = inferTemplate(bundle, views, { base: { h: 10, x: 0, k: 0 } });
  assert.equal(info.discrete.length, 0, JSON.stringify(info.discrete));
  const { markup } = serialize(template);
  // the attribute keeps its first value; the property of the same name follows the view
  assert.match(markup, /<rect x="10" y="80" width="20" height="10" rx="2" fill="#2a7" style="y:calc\(\(var\(--v_h\) \* -1 \+ 90\) \* 1px\);height:calc\(\(var\(--v_h\)\) \* 1px\)"/);
  assert.match(markup, /<circle cx="20" cy="40" r="4" opacity="0" fill="#36c" style="cx:calc\(\(var\(--v_x\) \+ 20\) \* 1px\);r:calc\(\(var\(--v_k\) \* 2 \+ 4\) \* 1px\);opacity:calc\(var\(--v_k\) \* 0\.2\)"/);
  assert.match(markup, /style="rx:calc\(\(var\(--v_x\) \* 0\.25 \+ 5\) \* 1px\);stroke-width:calc\(\(var\(--v_k\) \+ 1\) \* 1px\);stroke-dashoffset:calc\(\(var\(--v_x\)\) \* 1px\);stroke-dasharray:calc\(\(var\(--v_k\) \+ 3\) \* 1px\)"/);
  assert.match(markup, /<text x="160" y="20" font-size="10" style="font-size:calc\(\(var\(--v_k\) \* 4 \+ 10\) \* 1px\)">A<\/text>/);
  for (const v of [{ h: 0, x: 0, k: 0 }, { h: 80, x: 150, k: 4 }, { h: 37, x: 73, k: 3 }]) assert.equal(instantiate(template, v), direct(bundle, v));
  // an attribute some engine ignores as a property stays a variant: a <line>'s x1
  const line = await component(t, 'export default function L({ x }) { return <div style={{ width: 100, height: 20 }}><svg width="100" height="20"><line x1={x} y1="0" x2="100" y2="20" stroke="#000" /></svg></div>; }');
  assert.equal(inferTemplate(line, [view('x', 0, 9)], { base: { x: 0 } }).info.discrete.length, 1);
  assert.throws(() => inferTemplate(line, [view('x', 0, 100)], { base: { x: 0 } }), (e) => e.code === 'UI_NONLINEAR' && /"x1".*circle and ellipse/.test(e.message));
});

test('a stylesheet that selects on direct children keeps variants where they were inferred; sizes are UTF-8 bytes', async (t) => {
  // shared parents would put a wrapper between <ul> and its <li>: .list > li and .list:empty
  // would stop matching. The card keeps the variants at the inferred region (the whole <ul>).
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rr-fidelity-report-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
  fs.writeFileSync(path.join(dir, 'demo.jsx'), `export default function Demo({ on }) {
    return <ul className="list" style={{ width: 200, height: 100 }}>{on ? <li>状態</li> : null}</ul>;
  }`);
  const wasm = fs.readFileSync(fileURLToPath(new URL('../examples/mockcraft/logic.wasm', import.meta.url)));
  const card = async (css) => {
    fs.writeFileSync(path.join(dir, 'style.css'), css);
    return generate(wasm, { init: 1536, steps: 4, cwd: dir, ui: { entry: 'demo.jsx', css: ['style.css'], views: { on: 'view_on' } } });
  };
  const r = await card('.list > li { color: red; } .list:empty { background: blue; }');
  assert.equal(r.ui.sharedParents.used, false);
  assert.match(r.ui.sharedParents.reason, /\.list > li/);
  assert.match(r.svg, /<ul class="list"[^>]*><li>状態<\/li><\/ul>/, 'the <li> stays a direct child of the <ul>');
  assert.match(r.svg, /<ul class="list"[^>]*><\/ul>/, 'the empty <ul> stays empty');
  assert.ok(r.ui.cssBytes > 0 && r.ui.bindingCssBytes > 0);
  const inferred = inferTemplate(await bundleEntry('demo.jsx', { cwd: dir }), [view('on', 0, 1)], { base: { on: 1 } });
  const { markup, variantBytes } = serialize(inferred.merged.template);
  assert.equal(r.ui.markupBytes, Buffer.byteLength(markup));
  assert.equal(r.ui.variantBytes, variantBytes);
  // without such selectors the parent is shared: only the <li> is a variant
  const plain = await card('.list { color: red; }');
  assert.equal(plain.ui.sharedParents.used, true);
  assert.match(plain.svg, /<ul class="list"[^>]*>(?:<rr-case[^>]*>(?:<li>状態<\/li>)?<\/rr-case>){2}<\/ul>/);
  assert.equal(plain.ui.elements, 4, 'ul, two case wrappers and the conditional li');
  // :has() sees the hidden copies, url(#id) in CSS the renamed definitions: no shared parents
  for (const [css, why] of [['.list:has(li) { color: red; }', /\.list:has\(li\)/], ['.list { fill: url(#paint); }', /url\(#id\)/]]) {
    const c = await card(css);
    assert.equal(c.ui.sharedParents.used, false, css);
    assert.match(c.ui.sharedParents.reason, why);
  }
});

test('elements whose content is their value or their direct children keep variants outside them', async (t) => {
  // a wrapper inside <textarea> hides its text, one inside <select> hides its options
  const bundle = await component(t, `export default function Demo({ on }) {
    return <div style={{ width: 100, height: 50 }}>
      <textarea readOnly value={on ? 'enabled' : 'disabled'} />
      <select value={on ? 'b' : 'a'} onChange={() => {}}><option value="a">A</option><option value="b">B</option></select>
      <table><tbody><tr><td>{on ? 'yes' : 'no'}</td></tr></tbody></table>
    </div>;
  }`);
  const { template } = inferTemplate(bundle, [view('on', 0, 1)], { base: { on: 0 } });
  const { markup } = serialize(template);
  for (const tag of ['textarea', 'select', 'table']) {
    for (const [inside] of markup.matchAll(new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?</${tag}>`, 'g'))) {
      assert.doesNotMatch(inside, /<rr-case/, `no variant wrapper inside <${tag}>`);
    }
  }
  for (const on of [0, 1]) assert.equal(instantiate(template, { on }), direct(bundle, { on }));
});

test('a shared part never refers to a definition that a changing part renames', async (t) => {
  // a conditional child makes the whole <div> the region; its gradient changes and the
  // rectangle that paints with it does not: factoring must not move the rectangle out of the
  // variants, because each variant renames its own gradient
  const bundle = await component(t, `export default function Demo({ on }) {
    return <div style={{ width: 100, height: 50 }}>
      <svg width="0" height="0"><defs><linearGradient id="g"><stop stopColor={on ? 'red' : 'blue'} /></linearGradient></defs></svg>
      {on ? <i /> : null}
      <svg width="40" height="40"><rect width="40" height="40" fill="url(#g)" /></svg>
    </div>;
  }`);
  const { template } = inferTemplate(bundle, [view('on', 0, 1)], { base: { on: 0 } });
  const { markup } = serialize(template);
  // every url(#…) points at an element of the same variant (or a shared one)
  for (const piece of markup.split(/<rr-case /).slice(1)) {
    for (const [, id] of piece.matchAll(/url\(#([^)]+)\)/g)) assert.match(piece, new RegExp(`id="${id}"`), `url(#${id}) and its definition are in the same variant`);
  }
  assert.doesNotMatch(markup.replace(/<rr-case[\s\S]*<\/rr-case>/g, ''), /url\(#g/, 'no shared element refers to the gradient');
  for (const on of [0, 1]) assert.equal(instantiate(template, { on }), direct(bundle, { on }));
});
