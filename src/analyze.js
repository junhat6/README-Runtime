// `readme-runtime analyze`: what in a project can become a live README card.
// Facts first (files, exports, toolchains), then a real attempt: each component is bundled
// and rendered statically with no props, so "reusable" is measured, not guessed.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { parseModule } from './wasm/reader.js';
import { listExports, probeStep } from './compiler/program.js';
import { describeError, CodedError } from './errors.js';
import { CONFIG_FILE } from './project.js';

const SKIP = new Set(['node_modules', '.git', '.next', 'dist', 'build', 'out', 'coverage', '.turbo', '.vercel', 'readme-runtime']);

function walk(dir, exts, limit = 2000) {
  const out = [];
  const rec = (rel) => {
    for (const e of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
      if (out.length >= limit) return;
      if (e.isDirectory()) { if (!SKIP.has(e.name) && !e.name.startsWith('.')) rec(rel ? `${rel}/${e.name}` : e.name); }
      else if (exts.some((x) => e.name.endsWith(x)) && !/\.(test|spec|stories)\./.test(e.name)) out.push(rel ? `${rel}/${e.name}` : e.name);
    }
  };
  rec('');
  return out.sort();
}

// The tsconfig whose compilerOptions (paths, jsx) apply to the app's sources. A "solution"
// tsconfig.json (Vite's template) only lists references; the app's options are in
// tsconfig.app.json.
export function detectTsconfig(root) {
  const app = fs.existsSync(path.join(root, 'tsconfig.app.json')) ? 'tsconfig.app.json' : null;
  if (!fs.existsSync(path.join(root, 'tsconfig.json'))) return app;
  const main = readJson(path.join(root, 'tsconfig.json'));
  return app && Array.isArray(main?.references) && !main?.compilerOptions?.paths ? app : 'tsconfig.json';
}

const readJson = (p) => { try { return JSON.parse(fs.readFileSync(p, 'utf8').replace(/^﻿/, '').replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g, '').replace(/,(\s*[}\]])/g, '$1')); } catch { return null; } };

// Exported components as { name, component }: name is what to import ("default" for the
// default export, as in `init --ui file#default`), component the function's own name.
function componentExports(src) {
  const out = new Map();
  const add = (name, component = name) => { if (!out.has(name)) out.set(name, component); };
  for (const m of src.matchAll(/export\s+default\s+(?:async\s+)?function\s*([A-Z]\w*)?\s*\(/g)) add('default', m[1] ?? 'default');
  for (const m of src.matchAll(/export\s+(?:async\s+)?function\s+([A-Z]\w*)/g)) add(m[1]);
  for (const m of src.matchAll(/export\s+const\s+([A-Z]\w*)\s*(?::[^=]+)?=\s*(?:\(|async\s*\(|React\.memo|memo\(|forwardRef|React\.forwardRef)/g)) add(m[1]);
  const d = /export\s+default\s+(?:React\.memo\(|memo\()?([A-Z]\w*)\)?\s*;?\s*$/m.exec(src);
  if (d) add('default', d[1]);
  for (const m of src.matchAll(/export\s*\{([^}]*)\}/g)) {
    for (const part of m[1].split(',')) {
      const e = /^\s*([A-Z]\w*)(?:\s+as\s+(\w+))?\s*$/.exec(part);
      if (e) add(e[2] ?? e[1], e[1]);
    }
  }
  return [...out].map(([name, component]) => ({ name, component }));
}

function usage(src) {
  const u = [];
  if (/\buse[A-Z]\w*\s*\(/.test(src)) u.push('hooks');
  if (/\b(window|document|localStorage|sessionStorage|navigator|requestAnimationFrame|ResizeObserver|IntersectionObserver)\b/.test(src)) u.push('browser-api');
  if (/getContext\(|CanvasRenderingContext2D|<canvas\b/.test(src)) u.push('canvas');
  if (/from\s+["']next\//.test(src)) u.push('framework');
  return u;
}

// Canvas drawing in any source file, component or not (a plain script game has no component):
// React's static render cannot run it, but the drawing code itself can run at build time against
// a stand-in context that records its calls (AGENTS.md, "Canvas drawing").
const SOURCE_EXTS = ['.js', '.mjs', '.cjs', '.jsx', '.ts', '.mts', '.cts', '.tsx'];
const MAX_SOURCE_BYTES = 1 << 20; // larger files are bundles or vendored libraries
const CONTEXT_2D_METHODS = new Set(['drawImage', 'fillRect', 'strokeRect', 'clearRect', 'fillText', 'strokeText', 'measureText',
  'beginPath', 'closePath', 'moveTo', 'lineTo', 'arc', 'arcTo', 'ellipse', 'rect', 'roundRect', 'quadraticCurveTo', 'bezierCurveTo',
  'fill', 'stroke', 'clip', 'save', 'restore', 'translate', 'rotate', 'scale', 'transform', 'setTransform', 'resetTransform',
  'setLineDash', 'createLinearGradient', 'createRadialGradient', 'createConicGradient', 'createPattern',
  'getImageData', 'putImageData', 'createImageData', 'toDataURL', 'toBlob']);
// only a 2D context has these: a file calling one draws on a canvas even when it receives the
// context from elsewhere (renderStroke(ctx, stroke))
const ONLY_2D = new Set(['drawImage', 'fillRect', 'strokeRect', 'clearRect', 'fillText', 'strokeText', 'beginPath', 'quadraticCurveTo', 'bezierCurveTo', 'getImageData', 'putImageData']);
// results a recording context cannot give: pixels
const PIXEL_READS = ['getImageData', 'toDataURL', 'toBlob'];

// Drawing libraries whose objects have the same path methods (PixiJS's Graphics has moveTo,
// quadraticCurveTo, fill...): in a file that imports one, those calls are no evidence of a 2D context.
const DRAWING_LIBRARIES = /(?:from\s*|require\(\s*)['"](pixi\.js|@pixi\/[\w-]+|three|konva|paper|phaser|kaplay|p5|fabric)['"]/g;

export function canvasUse(src) {
  const contexts = new Set();
  for (const m of src.matchAll(/getContext\(\s*['"`]([\w-]+)['"`]/g)) contexts.add(m[1] === 'experimental-webgl' ? 'webgl' : m[1]);
  if (/\b(?:Offscreen)?CanvasRenderingContext2D\b/.test(src)) contexts.add('2d');
  const counts = new Map();
  for (const m of src.matchAll(/\.([A-Za-z]\w*)\s*\(/g)) if (CONTEXT_2D_METHODS.has(m[1])) counts.set(m[1], (counts.get(m[1]) ?? 0) + 1);
  const libraries = [...new Set([...src.matchAll(DRAWING_LIBRARIES)].map((m) => m[1]))];
  const only2d = [...counts.keys()].some((k) => ONLY_2D.has(k));
  if (only2d && !libraries.length) contexts.add('2d');
  const library = !contexts.size && only2d && libraries.length;
  if (library) libraries.forEach((l) => contexts.add(l));
  if (!contexts.size) return null;
  const calls = contexts.has('2d') || library ? Object.fromEntries([...counts].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))) : {};
  const pixels = PIXEL_READS.filter((k) => calls[k]);
  const reuse = library
    ? `unknown: the drawing calls go to ${libraries.join('/')} objects, not a 2D context; a stand-in for that API could record them like a 2D context's (not tried)`
    : !contexts.has('2d')
      ? `no: a ${[...contexts].join('/')} context draws pixels; only 2D drawing calls can be recorded and turned into markup`
      : pixels.length
        ? `partly: the drawing calls can be recorded at build time and rendered as elements, but ${pixels.join(', ')} ${pixels.length > 1 ? 'need' : 'needs'} real pixels, which a recording context does not have`
        : 'with an adapter: run the drawing code at build time against a context that records these calls, and render them as elements';
  return { contexts: [...contexts].sort(), calls, reuse };
}

// Version probes. The arguments are constants: one command string, so that no argument array
// goes through a shell (Node 24 deprecates that, DEP0190); a shell on Windows still finds .cmd
// and .bat shims.
function tool(cmd, args) {
  try {
    const win = process.platform === 'win32';
    const r = win ? spawnSync([cmd, ...args].join(' '), { encoding: 'utf8', shell: true, timeout: 15000 })
      : spawnSync(cmd, args, { encoding: 'utf8', timeout: 15000 });
    return r.status === 0 ? (r.stdout || r.stderr).trim().split('\n')[0] : null;
  } catch { return null; }
}

// Which component files to probe when there are more than maxComponents: the same number from
// each place components live (app/, components/, features/, src/features/, ...: the first folder,
// below src/ when there is one), taken in turn, so that one large folder that sorts first cannot
// use up the whole budget (idea-boost: app/ and components/ held 83 files, its features/ 267).
export function placeOf(f) {
  const segs = f.split('/');
  const n = segs[0] === 'src' && segs.length > 2 ? 2 : 1;
  return segs.length > n ? segs.slice(0, n).join('/') : '.';
}

export function pickComponentFiles(files, max) {
  if (files.length <= max) return files;
  const groups = new Map();
  for (const f of files) {
    const key = placeOf(f);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(f);
  }
  const queues = [...groups.values()];
  const out = [];
  for (let i = 0; out.length < max; i++) {
    let any = false;
    for (const q of queues) {
      if (i < q.length && out.length < max) { out.push(q[i]); any = true; }
    }
    if (!any) break;
  }
  return out.sort();
}

// include: folders or files (relative to dir) to look in instead of the whole project
const underAny = (f, include) => include.some((p) => f === p || f.startsWith(`${p}/`));

export async function analyzeProject(dir, { render = true, maxComponents = 40, include = null } = {}) {
  const root = path.resolve(dir);
  if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) throw new CodedError('OPTION_INVALID', `${dir} is not a folder`);
  // the package a file belongs to when it is not this one: the nearest folder below root
  // with its own package.json
  const ownerOf = (f) => {
    for (let d = path.dirname(path.join(root, f)); d.length > root.length; d = path.dirname(d)) {
      if (fs.existsSync(path.join(d, 'package.json'))) return path.relative(root, d).replace(/\\/g, '/');
    }
    return null;
  };
  const pkg = readJson(path.join(root, 'package.json'));
  const deps = { ...(pkg?.dependencies ?? {}), ...(pkg?.devDependencies ?? {}) };
  const tsconfigFile = detectTsconfig(root);
  const tsconfig = tsconfigFile ? readJson(path.join(root, tsconfigFile)) : null;
  const frameworks = ['next', 'react', 'react-dom', 'vue', 'svelte', 'solid-js', 'vite', 'astro'].filter((d) => deps[d]);
  const cssFiles = walk(root, ['.css']);
  const cssEntries = cssFiles.filter((f) => /@import\s+["']tailwindcss|@tailwind\b|@theme\b/.test(fs.readFileSync(path.join(root, f), 'utf8')));
  const depsInstalled = fs.existsSync(path.join(root, 'node_modules'));
  include = include?.length ? include.map((p) => p.replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+$/, '')).filter(Boolean) : null;
  for (const p of include ?? []) {
    if (path.isAbsolute(p) || p.split('/').includes('..') || !fs.existsSync(path.join(root, p))) throw new CodedError('OPTION_INVALID', `--include ${p}: not a folder or file inside ${dir}`);
  }
  if (!Number.isInteger(maxComponents) || maxComponents < 1) throw new CodedError('OPTION_INVALID', '--max-components must be a positive integer');
  const report = {
    schemaVersion: 1,
    root,
    warnings: pkg && !depsInstalled && Object.keys(deps).length
      ? [{ code: 'DEPS_NOT_INSTALLED', message: "package.json lists dependencies but node_modules is missing: components importing them cannot be rendered until you run npm ci (or the project's package manager)" }]
      : [],
    package: pkg ? { name: pkg.name ?? null, frameworks, typescript: Boolean(deps.typescript || tsconfigFile) } : null,
    tsconfig: tsconfigFile ? { file: tsconfigFile, paths: tsconfig?.compilerOptions?.paths ?? null } : null,
    ...(include ? { include } : {}),
    styling: { tailwind: deps.tailwindcss ? String(deps.tailwindcss).replace(/^[^\d]*/, '') : null, cssEntries, cssFiles: cssFiles.slice(0, 20) },
    components: [],
    canvas: [],
    wasm: [],
    toolchains: {},
    readmeRuntime: { config: fs.existsSync(path.join(root, CONFIG_FILE)) ? CONFIG_FILE : null },
    summary: {},
    nextSteps: [],
  };

  // components: static facts + a real render attempt with no props
  const allFiles = walk(root, ['.tsx', '.jsx'], 20000).filter((f) => !include || underAny(f, include));
  const subPackages = [...new Set(allFiles.map(ownerOf).filter(Boolean))];
  const files = pickComponentFiles(allFiles, maxComponents);
  if (files.length < allFiles.length) {
    const count = (list) => {
      const m = new Map();
      for (const f of list) m.set(placeOf(f), (m.get(placeOf(f)) ?? 0) + 1);
      return m;
    };
    const seen = count(files);
    const places = [...count(allFiles)].map(([k, n]) => `${k} ${seen.get(k) ?? 0}/${n}`).join(', ');
    report.warnings.push({
      code: 'COMPONENTS_LIMITED',
      message: `${files.length} of ${allFiles.length} .tsx/.jsx files were probed, the same number from each folder (${places}): pass --include <folder> (comma-separated) to look only where the component is, or --max-components <n>`,
      probed: files.length,
      found: allFiles.length,
    });
  }
  let bundleEntry, renderWith;
  if (render && files.length && (deps.react || frameworks.length)) ({ bundleEntry, renderWith } = await import('./ui/bundle.js'));
  for (const f of files) {
    const src = fs.readFileSync(path.join(root, f), 'utf8');
    const names = componentExports(src);
    if (!names.length) continue;
    const owner = ownerOf(f);
    const c = { file: f, ...(owner ? { package: owner } : {}), exports: [], uses: usage(src) };
    for (const { name, component } of names) {
      const entry = { name, ...(component !== name ? { component } : {}), renders: null, error: null, markupBytes: null };
      if (bundleEntry && !owner && !c.uses.includes('canvas')) {
        const stubDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rr-analyze-'));
        try {
          // by absolute path: a relative one cannot cross drives (project on D:, %TEMP% on C:)
          fs.writeFileSync(path.join(stubDir, 'probe.jsx'), `import * as M from ${JSON.stringify(path.join(root, f))};\nexport default function Probe() { const C = M[${JSON.stringify(name)}]; return <C />; }\n`);
          const b = await bundleEntry(path.join(stubDir, 'probe.jsx'), { tsconfig: tsconfigFile ? path.join(root, tsconfigFile) : undefined, cwd: root });
          const html = renderWith(b, {});
          entry.renders = true;
          entry.markupBytes = html.length;
        } catch (e) {
          entry.renders = false;
          const d = describeError(e);
          // speak about the component, not the probe file; project-relative paths only
          let message = d.message.split('\n')[0].replace(/cannot bundle .*?probe\.jsx: /, '')
            .split(root.split(path.sep).join('/')).join('.').split(root).join('.');
          let code = d.code;
          const missing = /Could not resolve "([^"]+)"/.exec(message)?.[1];
          const pkgName = missing && (missing.startsWith('@') ? missing.split('/').slice(0, 2).join('/') : missing.split('/')[0]);
          if (pkgName && deps[pkgName] && !depsInstalled) {
            code = 'DEPS_NOT_INSTALLED';
            message = `"${pkgName}" is a project dependency but node_modules is missing: install the project's dependencies first (npm ci)`;
          }
          entry.error = { code, message: message.slice(0, 300) };
        } finally {
          fs.rmSync(stubDir, { recursive: true, force: true });
        }
      }
      c.exports.push(entry);
    }
    const codes = c.exports.map((x) => x.error?.code).filter(Boolean);
    c.reusable = c.uses.includes('canvas') ? 'no: imperative canvas drawing cannot be rendered to markup (its drawing code may be reusable through a recording context: see canvas[])'
      : owner ? `unknown: belongs to the package in ${owner}/ (run analyze there)`
        : c.exports.some((x) => x.markupBytes > 0) ? (c.uses.includes('hooks') ? 'yes, with the initial state of its hooks' : 'yes')
          : c.exports.some((x) => x.renders) ? 'renders nothing without props (empty markup): give it props or state in a demo entry'
            : codes.includes('DEPS_NOT_INSTALLED') ? 'unknown until dependencies are installed'
              : codes.includes('UI_RENDER') ? 'needs props: give them in a demo entry'
                : codes.length ? 'no: imports something that only runs inside the framework (see error)'
                  : bundleEntry ? 'unknown' : 'unknown: no React dependency in this package.json';
    report.components.push(c);
  }

  for (const f of walk(root, SOURCE_EXTS).filter((x) => !/\.d\.[cm]?ts$|\.min\.js$/.test(x) && (!include || underAny(x, include)))) {
    const p = path.join(root, f);
    if (fs.statSync(p).size > MAX_SOURCE_BYTES) continue;
    const use = canvasUse(fs.readFileSync(p, 'utf8'));
    const owner = use && ownerOf(f);
    if (use) report.canvas.push({ file: f, ...(owner ? { package: owner } : {}), ...use });
  }

  // wasm modules already in the project
  for (const f of walk(root, ['.wasm'], 50)) {
    try {
      const bytes = fs.readFileSync(path.join(root, f));
      const exports = listExports(parseModule(bytes)).map((x) => {
        const sig = `${x.name}(${x.params.join(', ')}) -> ${x.results.join(', ') || 'void'}`;
        const p = probeStep(bytes, x.name);
        const abi = { abi: p.abi, ...(p.state ? { state: p.state } : {}), ...(p.values ? { values: p.values } : {}) };
        if (p.supported) return { name: x.name, signature: sig, supported: true, ...abi };
        const d = describeError(p.error);
        return { name: x.name, signature: sig, supported: false, ...(p.abi ? abi : {}), error: { code: d.code, message: d.message } };
      });
      report.wasm.push({ file: f, exports });
    } catch (e) {
      report.wasm.push({ file: f, error: describeError(e) });
    }
  }

  report.toolchains = {
    node: process.version,
    assemblyscript: deps.assemblyscript ?? null,
    rustc: tool('rustc', ['--version']),
    rustWasmTarget: (tool('rustup', ['target', 'list', '--installed']) ?? '').includes('wasm32') || null,
    clang: tool('clang', ['--version']),
  };
  if (subPackages.length) {
    report.warnings.push({ code: 'SUBPACKAGES', message: `components here belong to other packages (${subPackages.slice(0, 5).join(', ')}): run analyze inside that folder, where its package.json, node_modules and tsconfig are` });
  }
  const renders = report.components.filter((c) => c.exports.some((x) => x.markupBytes > 0));
  report.summary = {
    componentFiles: report.components.length,
    renderableWithoutProps: renders.length,
    canvasOnly: report.components.filter((c) => c.uses.includes('canvas')).length,
    canvasFiles: report.canvas.length,
    supportedWasmExports: report.wasm.flatMap((w) => w.exports ?? []).filter((x) => x.supported).length,
  };
  const initUi = (c, x) => `readme-runtime init --ui ${c.file}${x.name === 'default' ? '' : `#${x.name}`} --name demo --json`;
  const pick = renders.find((c) => !c.uses.includes('hooks')) ?? renders[0];
  const withProps = report.components.find((c) => /^(needs props|renders nothing)/.test(c.reusable));
  // init --wasm scaffolds a card of one integer; a state of several values is written by hand
  const wasmPick = report.wasm.find((w) => w.exports?.some((x) => x.supported && x.abi === 'single'));
  const statePick = report.wasm.map((w) => ({ w, x: w.exports?.find((x) => x.supported && x.abi !== 'single') })).find((p) => p.x);
  const warned = (code) => report.warnings.some((w) => w.code === code);
  // the file with the most 2D drawing calls, in this package if one is
  const drawing = report.canvas.filter((c) => c.contexts.includes('2d'))
    .sort((a, b) => Boolean(a.package) - Boolean(b.package) || Object.values(b.calls).reduce((s, n) => s + n, 0) - Object.values(a.calls).reduce((s, n) => s + n, 0));
  const canvasPick = drawing[0];
  if (pick) {
    report.nextSteps.push(initUi(pick, pick.exports.find((x) => x.markupBytes > 0)), 'edit the generated logic.ts (state + view_* functions) and demo.tsx (map views to props)');
  } else if (withProps) {
    report.nextSteps.push(initUi(withProps, withProps.exports[0]), 'give the component its props in the generated demo.tsx (computed from the views), and write logic.ts');
  } else if (subPackages.length) {
    report.nextSteps.push(...subPackages.slice(0, 3).map((p) => `cd ${p} && readme-runtime analyze --json`));
    return report;
  } else if (warned('DEPS_NOT_INSTALLED')) {
    report.nextSteps.push("install the project's dependencies (npm ci), then run readme-runtime analyze --json again");
    return report;
  } else if (wasmPick) {
    report.nextSteps.push(`readme-runtime init --wasm ${wasmPick.file} --json`);
  } else if (statePick) {
    const { w, x } = statePick;
    // a state of several values is shown by a UI card: a demo component and the views it reads
    report.nextSteps.push(x.abi === 'globals'
      ? `add a card to readme-runtime.json: ${JSON.stringify({ name: 'demo', wasm: w.file, export: x.name, state: x.state, init: Object.fromEntries(x.state.map((n) => [n, 0])), steps: 120, ui: { entry: 'demo.jsx', views: { v: 'view_v' } } })} (set "init" to the initial state; write demo.jsx, a component whose props are the views, and the view exports it reads, e.g. view_v(): i32)`
      : `${w.file} has step functions of a state of ${x.values} values: add a card to readme-runtime.json with "state" (the value names, in the order of the parameters), "export" (each name -> its step function, e.g. "${x.name}"), "init" (each name -> its initial value) and "ui" (a demo component and the view exports it reads, each taking the state like the step functions)`);
  } else if (canvasPick) {
    // no component to scaffold around: the demo is the adapter, written first; init --ui then
    // keeps it and adds logic.ts, the card and the workflow
    const demo = 'readme-runtime/demo/demo/demo.tsx';
    const calls = Object.entries(canvasPick.calls).slice(0, 6).map(([k, n]) => `${k} x${n}`).join(', ');
    report.nextSteps.push(
      `${canvasPick.file} draws on a 2D canvas (${calls}): reuse that drawing code. Write a demo component (e.g. ${demo}) that runs it at build time against a stand-in context recording those calls, and renders the recorded calls as elements (AGENTS.md, "Canvas drawing")`,
      `readme-runtime init --ui ${demo} --name demo --json (keeps your demo.tsx; adds logic.ts for the state, the card and the CI workflow)`,
    );
  } else {
    // drawing through a library (PixiJS, three.js...): say so instead of "nothing to reuse"
    const libs = report.canvas.filter((c) => /^unknown:/.test(c.reuse));
    report.nextSteps.push(libs.length
      ? `${libs.slice(0, 3).map((c) => c.file).join(', ')} ${libs.length > 1 ? 'draw' : 'draws'} through ${[...new Set(libs.flatMap((c) => c.contexts))].join('/')}, not a 2D context: a demo component would need a stand-in for that library's drawing API that records the calls (as AGENTS.md "Canvas drawing" does for a 2D context; not tried), or a component that draws the same picture as markup. No React component renders here and no .wasm exports a step function`
      : 'nothing to reuse found: no React component renders, no file draws on a 2D canvas and no .wasm exports a step function. A card needs a step function compiled to WebAssembly (any language; AGENTS.md, README "使い方"): readme-runtime init --wasm <file.wasm> --json');
    return report;
  }
  report.nextSteps.push('readme-runtime build --json', 'readme-runtime check --json');
  return report;
}
