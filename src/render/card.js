// SVG card: the visible face of the CSS machine.
// Everything that depends on the program's values is driven by CSS custom properties that
// the browser computes at view time; the markup only holds layout.
import { N, V, toCss, signBit, absV, STORED_LIMIT } from '../compiler/css.js';
import { altInitAnchors, altInitCss, altInitId, clockAnimation, declarations, levelClass, levelStyle, rootStyle } from '../runtime/machine.js';
import { MONO, SANS, esc, footerRule, frameAndHeader, themeCss } from './chrome.js';

export const TEMPLATE_VERSION = 1;
const r4 = (x) => Number(x.toFixed(4));

// Layout constants (exported for the pixel-level browser tests).
export function layout(machine, opts = {}) {
  const W = 800, H = 300;
  const steps = machine.steps;
  const bits = opts.bits ?? 20;
  const tr = { x: 320, y: 86, w: 456, h: 147 };
  const rows = bits + 1; // + sign row
  const rh = tr.h / rows;
  const cw = tr.w / (steps + 1);
  return {
    W, H, bits, rows, rh, cw, tr,
    digits: { x: 40, y: 78, w: 30, h: 52, n: 7 },
    leds: { x: 40, y: 150, size: 5, pitch: 7, groupGap: 5 },
    step: { x: 40, y: 188 },
    status: { x: 190, y: 198 },
    foot: 40,
    ledX: (j) => 40 + (31 - j) * 7 + Math.floor((31 - j) / 8) * 5,
  };
}

function digitStrip(id, w, h, cls) {
  let s = `<g id="${id}" class="${cls}" text-anchor="middle">`;
  for (let i = 0; i < 10; i++) s += `<text x="${r4(w / 2)}" y="${r4(i * h + h * 0.78)}">${i}</text>`;
  return s + '</g>';
}

export function renderCard(machine, meta, opts = {}) {
  const L = layout(machine, opts);
  const { W, H, tr, rh, cw, bits } = L;
  const out = machine.out;
  const steps = machine.steps;

  // ---------------------------------------------------------------- registered properties
  const extra = ['rdv', 'rx0'];
  let css = '';
  for (const [name, inherits] of machine.props) css += `@property --${name}{syntax:'<integer>';inherits:${inherits};initial-value:0}\n`;
  for (const name of extra) css += `@property --${name}{syntax:'<integer>';inherits:true;initial-value:0}\n`;

  // ---------------------------------------------------------------- machine
  const rootDefs = machine.root.filter((d) => !d.literal);
  css += `.R{\n${declarations(rootDefs, ' ')}\n}\n`;
  css += altInitCss(machine, meta.altInits);
  // The step clock is the only animation. It runs on .C, which wraps the display (.D) at the
  // innermost level: a tick restyles the display only, never the levels that compute the run,
  // and on a frame where the step does not change .C's style comes out the same, so nothing
  // inside it is restyled. Any other animated element in an <img> SVG makes the browser
  // re-rasterize the whole image every frame (a pulsing dot cost ~20% of a CPU core on a
  // static card), and "reduce motion" stops the clock, i.e. everything (this rule comes
  // after .C's, which it overrides).
  css += `.C{animation:${clockAnimation(machine, meta)}}\n`;
  css += `@keyframes rrclk{from{--rt:0}to{--rt:${machine.T}}}\n`;
  css += `@media (prefers-reduced-motion:reduce){.C{animation:none;--rt:${machine.T}}}\n`;
  css += `.A{\n${declarations(machine.level.A, ' ')}\n}\n`;
  css += `.B{\n${declarations(machine.level.B, ' ')}\n}\n`;
  if (machine.level.T) css += `.T{\n${declarations(machine.level.T, ' ')}\n}\n`;

  // ---------------------------------------------------------------- theme
  css += themeCss();
  css += `text{font-family:${SANS};fill:var(--rr-fg)}
.mono,.dg text{font-family:${MONO}}
.mut{fill:var(--rr-mut)}.lbl{font-size:11px;letter-spacing:.08em;fill:var(--rr-mut);font-weight:600}
.big text{font-size:44px;font-weight:600}.sm text{font-size:15px;font-weight:600}
.code{fill:var(--rr-fg);font-weight:600}
`;
  // trace columns: when stride === 1, each step k sits at k * cw (width cw); when stride > 1,
  // root sits at 0 (width cw), full blocks cover [rk - stride + 1, rk + 1] * cw, and an optional
  // tail block .T covers [rk - tailSteps + 1, rk + 1] * cw, partitioning [0, tr.w] with no overlap.
  if (machine.stride === 1) {
    css += `.col{transform:translateX(calc(var(--rk) * ${r4(cw)}px))}\n`;
  } else {
    css += `.R>.col{transform:translateX(0)}\n`;
    css += `.A>.col,.B>.col{transform:translateX(calc((var(--rk) - ${machine.stride - 1}) * ${r4(cw)}px))}\n`;
    if (machine.tailSteps > 0) css += `.T>.col{transform:translateX(calc((var(--rk) - ${machine.tailSteps - 1}) * ${r4(cw)}px))}\n`;
  }
  for (let b = 0; b < bits; b++) {
    const hue = Math.round(150 - (b / Math.max(1, bits - 1)) * 150 + 360) % 360;
    css += `.j${b}{fill:hsl(${hue} 70% var(--rr-tl));opacity:calc(${toCss(cellBit(b))} * var(--ra))}\n`;
  }
  css += `.js{fill:var(--rr-red);opacity:calc(${toCss(signBit(V('rx')))} * var(--ra))}\n`;
  css += `.jo{fill:var(--rr-amber);opacity:calc(clamp(0, max(var(--rx) - ${2 ** bits - 1}, -1 * var(--rx) - ${2 ** bits}), 1) * var(--ra))}\n`;
  css += `.jm{fill:var(--rr-mut);opacity:var(--ra)}\n`;
  // display (innermost level)
  css += `.D{\n${declarations(machine.select, ' ')}\n --rdv:${toCss(absV(V(out.c)))}}\n`;
  // the trace columns are not restyled by the clock: a cover hides the steps not reached yet
  css += `.tm{transform:translateX(calc((var(--rsx) + 1) * ${r4(cw)}px))}\n`;
  css += `.hl{transform:translateX(calc(var(--${out.s}) * ${r4(cw)}px))}\n`;
  for (let d = 0; d < L.digits.n; d++) {
    const p = 10 ** d;
    css += `.d${d} use{transform:translateY(calc(${toCss(digitOf('rdv', d))} * ${-L.digits.h}px))}\n`;
    if (d > 0) css += `.d${d}{opacity:clamp(0, var(--rdv) - ${p - 1}, 1)}\n`;
  }
  css += `.neg{opacity:${toCss(signBit(V(out.c)))};transform:translateX(calc((${L.digits.n - 1} - ${digitCount('rdv', L.digits.n)}) * ${L.digits.w}px))}\n`;
  css += `.num{opacity:calc(1 - min(1, round(down, var(--${out.f}) / 2)))}\n`;
  const ok = `(1 - min(1, round(down, var(--${out.f}) / 2)))`;
  for (let j = 0; j < 32; j++) css += `.L${j}{opacity:calc(.18 + .82 * ${toCss(cellBit(j, out.c))} * ${ok})}\n`;
  const stepDigits = steps >= 1000 ? String(steps).length : 3;
  for (let d = 0; d < stepDigits; d++) {
    css += `.s${d} use{transform:translateY(calc(${toCss(digitOf('rsx', d))} * -20px))}\n`;
    css += `.q${d} use{transform:translateY(calc(${toCss(digitOf(out.q, d))} * -20px))}\n`;
    if (d > 0) {
      css += `.s${d}{opacity:clamp(0, var(--rsx) - ${10 ** d - 1}, 1)}\n`;
      css += `.q${d}{opacity:clamp(0, var(--${out.q}) - ${10 ** d - 1}, 1)}\n`;
    }
  }
  // status: f = halted + 2*range + 4*trap (of the step being shown)
  const F = `var(--${out.f})`;
  css += `.st-run{opacity:calc((1 - min(1, ${F})) * (1 - clamp(0, var(--rsx) - ${steps - 1}, 1)))}\n`;
  css += `.st-end{opacity:calc((1 - min(1, ${F})) * clamp(0, var(--rsx) - ${steps - 1}, 1))}\n`;
  css += `.st-halt{opacity:mod(${F}, 2)}\n`;
  css += `.st-range{opacity:mod(round(down, ${F} / 2), 2)}\n`;
  css += `.st-trap{opacity:round(down, ${F} / 4)}\n`;
  css += `.st-err{opacity:min(1, round(down, ${F} / 2))}\n`;
  css += `.tot-q{opacity:mod(${F}, 2)}.tot-n{opacity:calc(1 - mod(${F}, 2))}\n`;
  const inRange = `clamp(0, ${STORED_LIMIT + 1} - var(--rx0), 1)`;
  for (let d = 0; d < L.digits.n; d++) {
    css += `.x0 .z${d} use{transform:translateY(calc(${toCss(digitOf('rx0', d))} * -20px))}\n`;
    css += d > 0 ? `.x0 .z${d}{opacity:calc(clamp(0, var(--rx0) - ${10 ** d - 1}, 1) * ${inRange})}\n` : `.x0 .z0{opacity:${inRange}}\n`;
  }
  css += `.x0{--rx0:${toCss(absV(V(machine.initProp)))}}.x0 .zn{opacity:calc(${toCss(signBit(V(machine.initProp)))} * ${inRange});transform:translateX(calc((${L.digits.n - 1} - ${digitCount('rx0', L.digits.n)}) * 10px))}\n`;
  css += `.x0 .zr{opacity:calc(1 - ${inRange})}\n`;

  // ---------------------------------------------------------------- defs
  let defs = '';
  defs += `<clipPath id="cb"><rect width="${L.digits.w}" height="${L.digits.h}"/></clipPath>`;
  defs += `<clipPath id="cs"><rect width="11" height="20"/></clipPath>`;
  defs += digitStrip('db', L.digits.w, L.digits.h, 'big');
  defs += digitStrip('ds', 11, 20, 'sm');
  const makeCol = (id, spanSteps) => {
    const spanPx = r4(cw) * spanSteps;
    const w = r4(Math.min(spanPx, Math.max(0.8, spanPx - (spanPx > 3 ? 1 : 0))));
    let g = `<g id="${id}">`;
    for (let b = 0; b < bits; b++) {
      const y = tr.y + (bits - b) * rh; // row 0 (top) is the sign row
      g += `<rect class="j${b}" x="${tr.x}" y="${r4(y)}" width="${w}" height="${r4(rh - 1)}"/>`;
    }
    g += `<rect class="js" x="${tr.x}" y="${tr.y}" width="${w}" height="${r4(rh - 1)}"/>`;
    // a value the rows cannot show (only possible when bits < 20) is marked, never truncated silently
    g += `<rect class="jo" x="${tr.x}" y="${tr.y}" width="${w}" height="${r4(rh - 1)}"/>`;
    g += `<rect class="jm" x="${tr.x}" y="${tr.y + tr.h + 1}" width="${w}" height="3"/>`;
    return `${g}</g>`;
  };
  if (machine.stride === 1) {
    const colW = r4(Math.max(0.8, cw - (cw > 3 ? 1 : 0)));
    let col = '<g id="col">';
    for (let b = 0; b < bits; b++) {
      const y = tr.y + (bits - b) * rh; // row 0 (top) is the sign row
      col += `<rect class="j${b}" x="${tr.x}" y="${r4(y)}" width="${colW}" height="${r4(rh - 1)}"/>`;
    }
    col += `<rect class="js" x="${tr.x}" y="${tr.y}" width="${colW}" height="${r4(rh - 1)}"/>`;
    // a value the rows cannot show (only possible when bits < 20) is marked, never truncated silently
    col += `<rect class="jo" x="${tr.x}" y="${tr.y}" width="${colW}" height="${r4(rh - 1)}"/>`;
    col += `<rect class="jm" x="${tr.x}" y="${tr.y + tr.h + 1}" width="${colW}" height="3"/>`;
    col += '</g>';
    defs += col;
  } else {
    defs += makeCol('col0', 1) + makeCol('col', machine.stride) + (machine.tailSteps > 0 ? makeCol('colt', machine.tailSteps) : '');
  }
  defs += `<clipPath id="tmc"><rect x="${tr.x}" y="${tr.y - 1}" width="${tr.w + 1}" height="${tr.h + 5}"/></clipPath>`;

  // ---------------------------------------------------------------- static chrome
  const title = esc(meta.title);
  // the header line: title, then the module and signature, before the LIVE badge
  const info = `${meta.wasmName} · ${meta.signature ?? `${meta.exportName}(i32) → i32`}`;
  let body = frameAndHeader({ W, H, title: meta.title, info, titleMax: 320 });
  body += `<text x="40" y="70" class="lbl">STATE</text>`;
  const traceLabel = machine.stride > 1
    ? `TRACE · EVERY ${machine.stride} STEPS · BITS OF THE STATE`
    : 'TRACE · ONE COLUMN PER step() CALL · BITS OF THE STATE';
  body += `<text x="${tr.x}" y="70" class="lbl">${traceLabel}</text>`;
  body += `<rect class="rr-pn" x="${tr.x - 6}" y="${tr.y - 6}" width="${tr.w + 12}" height="${tr.h + 12}" rx="6"/>`;
  body += `<text x="${tr.x}" y="${tr.y + tr.h + 22}" class="mono mut" font-size="11">0</text>`;
  body += `<text x="${tr.x + tr.w}" y="${tr.y + tr.h + 22}" class="mono mut" font-size="11" text-anchor="end">${steps}</text>`;
  body += `<text x="${tr.x + tr.w / 2}" y="${tr.y + tr.h + 22}" class="mut" font-size="11" text-anchor="middle">step →</text>`;
  body += footerRule({ W, y: H - L.foot });
  const snippet = meta.cssSnippet.length > 112 ? `${meta.cssSnippet.slice(0, 111)}…` : meta.cssSnippet;
  const arrow = snippet.indexOf(' → ');
  const snippetText = arrow > 0 ? `<tspan class="code">${esc(snippet.slice(0, arrow))}</tspan>${esc(snippet.slice(arrow))}` : esc(snippet);
  body += `<text x="20" y="${H - 15}" class="mono mut" font-size="11">${snippetText}</text>`;

  // ---------------------------------------------------------------- display (innermost)
  let disp = '<g class="C"><g class="D">';
  disp += `<g clip-path="url(#tmc)"><rect class="tm" x="${tr.x}" y="${tr.y - 1}" width="${tr.w + 1}" height="${tr.h + 5}" style="fill:var(--rr-panel)"/></g>`;
  const dg = L.digits;
  disp += '<g class="num">';
  disp += `<text class="neg mono" x="${dg.x - 2}" y="${dg.y + dg.h * 0.74}" font-size="40" font-weight="600">−</text>`;
  for (let d = 0; d < dg.n; d++) {
    const x = dg.x + 22 + (dg.n - 1 - d) * dg.w;
    disp += `<g class="dg d${d}" transform="translate(${x} ${dg.y})" clip-path="url(#cb)"><use href="#db"/></g>`;
  }
  disp += '</g>';
  disp += `<text class="st-range" x="${dg.x}" y="${dg.y + 34}" font-size="22" font-weight="600" style="fill:var(--rr-red)">OUT OF RANGE</text>`;
  disp += `<text class="st-trap" x="${dg.x}" y="${dg.y + 34}" font-size="22" font-weight="600" style="fill:var(--rr-red)">TRAP</text>`;
  for (let j = 0; j < 32; j++) {
    disp += `<rect class="L${j}" x="${L.ledX(j)}" y="${L.leds.y}" width="${L.leds.size}" height="${L.leds.size + 4}" rx="1" style="fill:var(--rr-acc)"/>`;
  }
  disp += `<text x="40" y="${L.leds.y + 26}" class="mono mut" font-size="10">i32 register · bit 31 … 0</text>`;
  // step counter
  const sy = L.step.y;
  const sxBase = stepDigits > 3 ? 80 : 84;
  const slashX = stepDigits > 3 ? 125 : 122;
  const qxBase = stepDigits > 3 ? 135 : 136;
  disp += `<text x="40" y="${sy + 15}" class="lbl">STEP</text>`;
  for (let d = 0; d < stepDigits; d++) disp += `<g class="dg sm s${d}" transform="translate(${sxBase + (stepDigits - 1 - d) * 10} ${sy})" clip-path="url(#cs)"><use href="#ds"/></g>`;
  disp += `<text x="${slashX}" y="${sy + 15}" class="mono mut" font-size="15">/</text>`;
  disp += `<g class="tot-q">`;
  for (let d = 0; d < stepDigits; d++) disp += `<g class="dg sm q${d}" transform="translate(${qxBase + (stepDigits - 1 - d) * 10} ${sy})" clip-path="url(#cs)"><use href="#ds"/></g>`;
  disp += `</g><text class="tot-n mono mut" x="${qxBase}" y="${sy + 15}" font-size="15">${steps}</text>`;
  // status
  const stx = L.status.x;
  disp += `<g class="st-run"><circle class="pulse" cx="${stx}" cy="${sy + 10}" r="7" style="fill:var(--rr-acc);fill-opacity:.35"/><circle cx="${stx}" cy="${sy + 10}" r="4" style="fill:var(--rr-acc)"/><text x="${stx + 10}" y="${sy + 15}" class="lbl" style="fill:var(--rr-acc)">RUNNING</text></g>`;
  disp += `<g class="st-end"><circle cx="${stx}" cy="${sy + 10}" r="4" style="fill:var(--rr-mut)"/><text x="${stx + 10}" y="${sy + 15}" class="lbl">END</text></g>`;
  disp += `<g class="st-halt"><circle cx="${stx}" cy="${sy + 10}" r="4" style="fill:var(--rr-blue)"/><text x="${stx + 10}" y="${sy + 15}" class="lbl" style="fill:var(--rr-blue)">HALTED</text></g>`;
  disp += `<g class="st-err"><circle cx="${stx}" cy="${sy + 10}" r="4" style="fill:var(--rr-red)"/><text x="${stx + 10}" y="${sy + 15}" class="lbl" style="fill:var(--rr-red)">STOPPED</text></g>`;
  // highlight of the current trace column
  disp += `<rect class="hl" x="${r4(tr.x - 1)}" y="${tr.y - 3}" width="${r4(Math.max(2, cw + 1))}" height="${tr.h + 3}" rx="1" fill="none" stroke="var(--rr-fg)" stroke-opacity=".55"/>`; // ends above the marker row
  disp += '</g></g>';

  // x0 label (lives in the root level, reads the init value directly)
  let x0 = `<g class="x0"><text x="40" y="${sy + 45}" class="lbl">INPUT x₀</text>`;
  x0 += `<text class="zn mono" x="104" y="${sy + 46}" font-size="15" font-weight="600">−</text>`;
  for (let d = 0; d < dg.n; d++) x0 += `<g class="dg sm z${d}" transform="translate(${114 + (dg.n - 1 - d) * 10} ${sy + 31})" clip-path="url(#cs)"><use href="#ds"/></g>`;
  x0 += `<text class="zr" x="114" y="${sy + 45}" font-size="11" style="fill:var(--rr-red)">out of range</text>`;
  x0 += `<text x="${196}" y="${sy + 45}" class="mut" font-size="11">← the only input</text></g>`;

  // ---------------------------------------------------------------- nested levels
  const rootCol = machine.stride === 1 ? '#col' : '#col0';
  let levels = `${altInitAnchors(meta.altInits)}<g class="R" style="${rootStyle(machine)}"><use href="${rootCol}" class="col"/>${x0}`;
  let close = '</g>';
  for (let b = 1; b <= machine.blocks; b++) {
    const cls = levelClass(b, machine);
    const colHref = cls === 'T' ? '#colt' : '#col';
    levels += `\n<g class="${cls}" style="${levelStyle(b, machine)}"><use href="${colHref}" class="col"/>`;
    close += '</g>';
  }
  levels += disp + close;

  // XML comments may not contain a double hyphen, so no user-provided text goes in here
  // (file and export names appear in <title>/<desc>/<text>, escaped).
  const unrollNote = machine.stride > 1
    ? `${machine.stride} steps per nested g element (the run is unrolled\n     into ${steps} steps across ${machine.blocks} levels when the card is built; no value is stored)`
    : `once per nested g element (the run is unrolled\n     into ${steps} levels when the card is built; no value is stored)`;
  const header = `<!-- README Runtime ${meta.toolVersion} - generated card, wasm sha256:${meta.wasmSha256.slice(0, 16)}.
     Every number on this card is computed by CSS when it is displayed: the rules .A and .B are the
     exported step function compiled to CSS math, applied ${unrollNote}. The only input is the custom
     property ${machine.initProps.join(', ')} in the style attribute of g.R: change it and the browser recomputes the run;
     a value that CSS cannot compute exactly shows OUT OF RANGE.${meta.altInits?.length ? ` The URL fragments ${meta.altInits.map((x) => `#${altInitId(x)}`).join(' ')}
     start the same run from those values instead.` : ''} Regenerate with: readme-runtime build -->`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-labelledby="rrt rrd">
${header}
<title id="rrt">${meta.svgTitle ? esc(meta.svgTitle) : `${title} — README Runtime`}</title>
<desc id="rrd">${meta.svgDesc ? esc(meta.svgDesc) : `${esc(meta.wasmName)} ${esc(meta.exportName)}() runs live in CSS: starting from the initial value in the SVG (${esc(meta.initLabel ?? machine.init)} as generated), the browser computes up to ${steps} steps and animates them.`}</desc>
<style><![CDATA[
${css}]]></style>
<defs>${defs}</defs>
${body}
${levels}
</svg>
`;
}

function cellBit(j, name = 'rx') {
  const x = V(name);
  if (j === 0) return { k: 'f', fn: 'mod', args: [x, N(2)] };
  return { k: 'f', fn: 'mod', args: [{ k: 'f', fn: 'round', mode: 'down', args: [{ k: '/', a: x, b: N(2 ** j) }] }, N(2)] };
}

function digitOf(name, d) {
  const x = V(name);
  if (d === 0) return { k: 'f', fn: 'mod', args: [x, N(10)] };
  return { k: 'f', fn: 'mod', args: [{ k: 'f', fn: 'round', mode: 'down', args: [{ k: '/', a: x, b: N(10 ** d) }] }, N(10)] };
}

// Number of decimal digits of the non-negative value in --name (1..n), as CSS text.
function digitCount(name, n) {
  let s = '1';
  for (let d = 1; d < n; d++) s += ` + clamp(0, var(--${name}) - ${10 ** d - 1}, 1)`;
  return `(${s})`;
}
