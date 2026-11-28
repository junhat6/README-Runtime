// "layout" (#11): the card's size and how the UI sits in it. Without it a card is exactly what it
// always was; with it the UI is scaled (never up for "contain") and clipped by CSS inside the
// foreignObject, and what that costs the viewer comes back as LAYOUT_* warnings.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';
import { uiLayout, layoutWarnings } from '../src/render/ui-card.js';
import { generate, layoutOptions, OptionError } from '../src/generate.js';
import { loadConfig } from '../src/project.js';

const root = path.resolve(path.dirname(url.fileURLToPath(import.meta.url)), '..');
const MOCK = { width: 712, height: 330 }; // mockcraft's design box
const codeOf = (code) => (e) => e.code === code;

test('without "layout" the card keeps the size it always had', () => {
  const L = uiLayout(MOCK);
  assert.deepEqual([L.W, L.H, L.uiX, L.uiY, L.uiW, L.uiH, L.scale, L.offX, L.offY], [760, 450, 24, 64, 712, 330, 1, 0, 0]);
  // a small UI sits in the middle of the 560 px minimum, on whole pixels
  const S = uiLayout({ width: 201, height: 40 });
  assert.deepEqual([S.W, S.H, S.uiX, S.uiW], [560, 160, 180, 201]);
});

test('contain scales down to fit the region, never up', () => {
  const sq = uiLayout(MOCK, { aspect: 'square', width: 480 });
  assert.equal(sq.fit, 'contain');
  assert.deepEqual([sq.W, sq.H, sq.region.w, sq.region.h], [480, 480, 432, 360]);
  assert.equal(Number(sq.scale.toFixed(4)), 0.6067);
  assert.deepEqual(sq.box, { x: 24, y: 143.89, w: 432, h: 200.22 });
  assert.deepEqual(sq.clipped, { x: 0, y: 0 });
  const big = uiLayout(MOCK, { aspect: 'square', width: 1200 });
  assert.equal(big.scale, 1, 'a region larger than the design box leaves the UI at 1:1');
  const land = uiLayout(MOCK, { aspect: 'landscape' });
  assert.deepEqual([land.W, land.H], [760, 428]);
  assert.equal(Number(land.scale.toFixed(4)), 0.9333);
  // "auto" with a width: the card takes the height of the scaled UI
  const auto = uiLayout(MOCK, { aspect: 'auto', width: 400, fit: 'contain' });
  assert.equal(auto.H, 120 + Math.ceil(330 * (352 / 712)));
});

test('none and cover clip what falls outside the region, and say so', () => {
  const none = uiLayout(MOCK, { aspect: 'square', width: 480, fit: 'none' });
  assert.equal(none.scale, 1);
  assert.deepEqual([none.uiX, none.uiW, none.offX], [24, 432, -140]);
  assert.equal(none.clipped.x, Number((1 - 432 / 712).toFixed(4)));
  const cover = uiLayout(MOCK, { aspect: 'square', width: 480, fit: 'cover' });
  assert.equal(Number(cover.scale.toFixed(4)), Number((360 / 330).toFixed(4)));
  assert.deepEqual([cover.uiX, cover.uiY, cover.uiW, cover.uiH], [24, 64, 432, 360]);
  assert.ok(cover.clipped.x > 0.4 && cover.clipped.y === 0);
  assert.deepEqual(layoutWarnings(cover).map((w) => w.code), ['LAYOUT_CLIPPED']);
  const sq = uiLayout(MOCK, { aspect: 'square', width: 480 });
  assert.deepEqual(layoutWarnings(sq).map((w) => w.code), ['LAYOUT_SMALL_TEXT', 'LAYOUT_EMPTY']);
  assert.deepEqual(layoutWarnings(uiLayout(MOCK, { aspect: 'landscape' })), [], '16:9 at 760 px: 93%, nothing to warn about');
});

test('a card too low for its UI is refused', () => {
  assert.throws(() => uiLayout(MOCK, { aspect: 'landscape', width: 400 }), codeOf('LAYOUT_TOO_SMALL'));
});

test('"layout" options: checked, and unsupported modes are refused, never replaced', () => {
  const ui = { entry: 'x.jsx', views: { v: 'view_v' } };
  assert.equal(layoutOptions({ ui }), null);
  assert.deepEqual(layoutOptions({ ui, layout: { aspect: '3:2', width: 600, fit: 'cover' } }), { aspect: '3:2', width: 600, fit: 'cover' });
  for (const layout of [[], { aspect: 'wide' }, { aspect: '0:1' }, { aspect: '5:1' }, { width: 359 }, { width: 1601 }, { width: 500.5 }, { fit: 'fill' }, { size: 3 }, { fit: 'cover' }]) {
    assert.throws(() => layoutOptions({ ui, layout }), OptionError, JSON.stringify(layout));
  }
  assert.throws(() => layoutOptions({ ui, layout: { fit: 'reflow' } }), codeOf('LAYOUT_UNSUPPORTED'));
  assert.throws(() => layoutOptions({ layout: { aspect: 'square' } }), codeOf('LAYOUT_UNSUPPORTED'), 'trace cards are 800 x 300 for now');
  assert.deepEqual(layoutOptions({ layout: { aspect: 'auto' } }), { aspect: 'auto' });
});

test('a generated card: same bytes without layout, CSS scaling inside the foreignObject with it', async () => {
  const cfg = loadConfig(path.join(root, 'examples/mockcraft/readme-runtime.json'));
  const card = cfg.cards.find((c) => c.name === 'mockcraft-state');
  const wasm = fs.readFileSync(path.join(cfg.dir, card.wasm));
  const plain = await generate(wasm, card.options);
  const empty = await generate(wasm, { ...card.options, layout: {} });
  assert.equal(empty.svg, plain.svg, '"layout": {} changes nothing');
  assert.deepEqual(empty.layout.warnings, []);
  const cover = await generate(wasm, { ...card.options, layout: { aspect: 'square', width: 480, fit: 'cover' } });
  assert.match(cover.svg, /<svg [^>]*width="480" height="480" viewBox="0 0 480 480"/);
  assert.match(cover.svg, /<foreignObject x="24" y="64" width="432" height="360">/);
  assert.match(cover.svg, /class="rr-q" style="[^"]*;transform:translate\(-172\.36px,0px\) scale\(1\.0909\);transform-origin:0 0"/);
  assert.match(cover.svg, /class="rr-ui" style="position:relative;width:712px;height:330px"/, 'the component keeps its design size');
  // WebKit lets transformed content spill out of a foreignObject: an HTML box clips it
  assert.match(cover.svg, /<foreignObject [^>]*><div xmlns="http:\/\/www.w3.org\/1999\/xhtml" class="rr-clip" style="width:432px;height:360px;overflow:hidden"><div class="rr-q"/);
  assert.doesNotMatch(plain.svg, /rr-clip/, 'a UI at 1:1 has no clip box');
  assert.deepEqual(cover.layout.warnings.map((w) => w.code), ['LAYOUT_CLIPPED']);
  assert.equal(cover.perf.displayElements, plain.perf.displayElements, 'scaling adds no element to the display');
});
