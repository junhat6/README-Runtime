// The CLI as an agent uses it: --json everywhere, stable error codes, analyze and init --ui.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import url from 'node:url';
import { spawnSync } from 'node:child_process';

const root = path.resolve(path.dirname(url.fileURLToPath(import.meta.url)), '..');
const cli = path.join(root, 'bin/readme-runtime.js');
const run = (args, cwd = root) => {
  const r = spawnSync(process.execPath, [cli, ...args, '--json'], { cwd, encoding: 'utf8' });
  let json;
  try { json = JSON.parse(r.stdout); } catch { throw new Error(`not JSON (exit ${r.status}): ${r.stdout}\n${r.stderr}`); }
  return { status: r.status, json, stderr: r.stderr };
};

test('inspect --json lists exports with support status', () => {
  const { status, json } = run(['inspect', 'examples/mockcraft/logic.wasm']);
  assert.equal(status, 0);
  assert.equal(json.schemaVersion, 1);
  assert.deepEqual(json.exports.map((x) => [x.name, x.supported]), [['step', true], ['view_dx', true], ['view_dy', true], ['view_on', true], ['view_sel', true], ['view_hits', true]]);
});

test('errors come back as JSON with a stable code and a hint', () => {
  const { status, json } = run(['render', 'examples/collatz/collatz.wasm', '--init', '77671', '-o', path.join(os.tmpdir(), 'rr-x.svg')]);
  assert.equal(status, 2);
  assert.equal(json.ok, false);
  assert.equal(json.error.code, 'RANGE_STATE');
  assert.ok(json.error.hint.length > 10);
  const bad = run(['frobnicate']);
  assert.equal(bad.json.error.code, 'CONFIG_INVALID');
  // user mistakes are not "internal errors"
  assert.equal(run(['init', '--ui', 'src/Nope.tsx']).json.error.code, 'OPTION_INVALID');
  assert.equal(run(['analyze', 'no/such/folder']).json.error.code, 'OPTION_INVALID');
});

test('init pins the CI workflow to the commit README Runtime was installed from', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rr-init-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
  fs.copyFileSync(path.join(root, 'examples/collatz/collatz.wasm'), path.join(dir, 'c.wasm'));
  const { status, json } = run(['init', '--wasm', 'c.wasm', '--init', '27'], dir);
  assert.equal(status, 0);
  // GitHub's archive of a commit: npx cannot install git specs (github:owner/repo#ref) with npm 10
  assert.match(json.tool, /^npx --yes https:\/\/github\.com\/otonasi-muonn\/README-Runtime\/archive\/([0-9a-f]{40}|HEAD)\.tar\.gz$/);
  assert.equal(json.pinned, !json.tool.includes('/HEAD.'));
  const wf = fs.readFileSync(path.join(dir, '.github/workflows/readme-runtime.yml'), 'utf8');
  assert.ok(wf.includes(`- run: ${json.tool} check`), wf);
  assert.ok(!wf.includes('#v0.') && !wf.includes('github:'), 'no version tag (none is published), no git spec');
  const { installedCommit } = await import('../src/init.js');
  const sha = 'dfafe10225cf3fd9a5b0011487af15b5ab1f26a3';
  // 1. GitHub's archive writes the commit into src/commit.js (export-subst); a checkout keeps $Format:%H$
  assert.equal(installedCommit(path.join(dir, 'nowhere'), sha), sha);
  assert.equal((await import('../src/commit.js')).ARCHIVE_COMMIT, '$Format' + ':%H$');
  // 2. npm and npx record where the package came from in node_modules/.package-lock.json
  const nm = path.join(dir, 'node_modules');
  fs.mkdirSync(path.join(nm, 'readme-runtime'), { recursive: true });
  for (const resolved of [`git+ssh://git@github.com/otonasi-muonn/README-Runtime.git#${sha}`, `https://codeload.github.com/otonasi-muonn/README-Runtime/tar.gz/${sha}`, `https://github.com/otonasi-muonn/README-Runtime/archive/${sha}.tar.gz`]) {
    fs.writeFileSync(path.join(nm, '.package-lock.json'), JSON.stringify({ lockfileVersion: 3, packages: { 'node_modules/readme-runtime': { version: '0.1.0', resolved } } }));
    assert.equal(installedCommit(path.join(nm, 'readme-runtime'), '$Format' + ':%H$'), sha, resolved);
  }
  // 3. neither: not pinned
  assert.equal(installedCommit(path.join(dir, 'nowhere'), '$Format' + ':%H$'), null);
});

test('init in a sub-folder: the workflow goes to the repository root and installs where the lockfile is', (t) => {
  // onboarding runs: init in frontend/ wrote frontend/.github (GitHub never reads it) and
  // ignored bun.lock; in a pnpm workspace the lockfile is at the root
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'rr-mono-'));
  t.after(() => fs.rmSync(repo, { recursive: true, force: true, maxRetries: 5 }));
  fs.mkdirSync(path.join(repo, '.git'));
  const wasm = path.join(root, 'examples/collatz/collatz.wasm');
  const wfFile = path.join(repo, '.github/workflows/readme-runtime.yml');
  // bun, lockfile beside the card's package
  fs.mkdirSync(path.join(repo, 'frontend'));
  fs.writeFileSync(path.join(repo, 'frontend/package.json'), '{"name":"f"}');
  fs.writeFileSync(path.join(repo, 'frontend/bun.lock'), '{}');
  fs.copyFileSync(wasm, path.join(repo, 'frontend/c.wasm'));
  const a = run(['init', '--wasm', 'c.wasm', '--init', '27'], path.join(repo, 'frontend'));
  assert.equal(a.status, 0);
  assert.ok(!fs.existsSync(path.join(repo, 'frontend/.github')));
  let wf = fs.readFileSync(wfFile, 'utf8');
  assert.match(wf, /- uses: oven-sh\/setup-bun@v2\n {6}- run: bun install --frozen-lockfile --ignore-scripts\n {8}working-directory: frontend\n/);
  assert.match(wf, new RegExp(`- run: ${a.json.tool.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')} check\\n {8}working-directory: frontend\\n`));
  // pnpm workspace: install at the root, check in the package
  fs.rmSync(path.join(repo, '.github'), { recursive: true });
  fs.writeFileSync(path.join(repo, 'pnpm-lock.yaml'), 'lockfileVersion: 9\n');
  fs.mkdirSync(path.join(repo, 'apps/web'), { recursive: true });
  fs.writeFileSync(path.join(repo, 'apps/web/package.json'), '{"name":"w"}');
  fs.copyFileSync(wasm, path.join(repo, 'apps/web/c.wasm'));
  assert.equal(run(['init', '--wasm', 'c.wasm', '--init', '27'], path.join(repo, 'apps/web')).status, 0);
  wf = fs.readFileSync(wfFile, 'utf8');
  assert.match(wf, /- run: corepack enable && pnpm install --frozen-lockfile --ignore-scripts\n {6}#/);
  assert.match(wf, /check\n {8}working-directory: apps\/web\n$/);
  // an existing workflow keeps its pinned version, and tool says which one CI runs
  const old = 'https://github.com/otonasi-muonn/README-Runtime/archive/dfafe10225cf3fd9a5b0011487af15b5ab1f26a3.tar.gz';
  fs.writeFileSync(wfFile, wf.replace(/npx --yes \S+ check/, `npx --yes ${old} check`));
  const kept = run(['init', '--wasm', 'c.wasm', '--init', '27'], path.join(repo, 'apps/web'));
  assert.equal(kept.json.tool, `npx --yes ${old}`);
  if (kept.json.pinned) assert.equal(kept.json.warnings?.[0]?.code, 'WORKFLOW_PINNED_ELSEWHERE');
});

test('the app tsconfig of a solution-style tsconfig.json is detected', async (t) => {
  const { detectTsconfig } = await import('../src/analyze.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rr-ts-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
  assert.equal(detectTsconfig(dir), null);
  fs.writeFileSync(path.join(dir, 'tsconfig.json'), '{ "files": [], // Vite\n "references": [{ "path": "./tsconfig.app.json" }] }');
  assert.equal(detectTsconfig(dir), 'tsconfig.json');
  fs.writeFileSync(path.join(dir, 'tsconfig.app.json'), '{ "compilerOptions": { "paths": { "@/*": ["./src/*"] } } }');
  assert.equal(detectTsconfig(dir), 'tsconfig.app.json');
  fs.writeFileSync(path.join(dir, 'tsconfig.json'), '{ "compilerOptions": { "paths": { "@/*": ["./src/*"] } }, "references": [] }');
  assert.equal(detectTsconfig(dir), 'tsconfig.json');
});

test('check --json reports structured problems and never writes', () => {
  const { status, json } = run(['check']);
  assert.equal(status, 0);
  assert.equal(json.ok, true);
  assert.deepEqual(json.problems, []);
});

test('analyze + init --ui + build: a fresh React project gets a working UI card', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rr-cli-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'demo-app', dependencies: { react: '19.3.1' } }));
  fs.mkdirSync(path.join(dir, 'src'));
  fs.writeFileSync(path.join(dir, 'src/Badge.jsx'), 'export function Badge({ label = "hi" }) { return <span className="badge" style={{ padding: 4 }}>{label}</span>; }\n');
  fs.writeFileSync(path.join(dir, 'src/Chart.jsx'), 'export function Chart() { const c = document.createElement("canvas"); c.getContext("2d"); return null; }\n');
  const a = run(['analyze'], dir);
  assert.equal(a.status, 0);
  const badge = a.json.components.find((c) => c.file === 'src/Badge.jsx');
  assert.equal(badge.reusable, 'yes');
  assert.match(a.json.components.find((c) => c.file === 'src/Chart.jsx').reusable, /^no: imperative canvas/);
  assert.ok(a.json.nextSteps[0].includes('init --ui src/Badge.jsx#Badge'));
  const i = run(['init', '--ui', 'src/Badge.jsx#Badge', '--name', 'badge'], dir);
  assert.equal(i.status, 0);
  assert.ok(fs.existsSync(path.join(dir, 'readme-runtime/demo/badge/logic.ts')));
  // the check-only CI workflow comes with the first card, pinned like the tool it reports
  assert.ok(fs.readFileSync(path.join(dir, '.github/workflows/readme-runtime.yml'), 'utf8').includes(`- run: ${i.json.tool} check`));
  // the scaffold's build command downloads AssemblyScript with npx; use the local copy here
  const cfg = JSON.parse(fs.readFileSync(path.join(dir, 'readme-runtime.json'), 'utf8'));
  cfg.cards[0].build.command = cfg.cards[0].build.command.replace(/^npx --yes -p \S+ asc/, `node ${JSON.stringify(path.join(root, 'node_modules/assemblyscript/bin/asc.js'))}`);
  fs.writeFileSync(path.join(dir, 'readme-runtime.json'), JSON.stringify(cfg));
  const b = run(['build'], dir);
  assert.equal(b.status, 0, JSON.stringify(b.json.error));
  assert.equal(b.json.cards[0].card, 'written');
  assert.equal(b.json.cards[0].reason, 'first build');
  const again = run(['build'], dir);
  assert.deepEqual([again.json.cards[0].build, again.json.cards[0].card], ['cached', 'cached']);
  // the scaffolded AssemblyScript file opts out of the project's own type check and lint
  // (eslint-disable first: ESLint only disables rules from that comment on)
  assert.match(fs.readFileSync(path.join(dir, 'readme-runtime/demo/badge/logic.ts'), 'utf8'), /^\/\* eslint-disable \*\/\n\/\/ @ts-nocheck\n/);
});

test('analyze: default exports, empty renders, readable React errors, sub-packages', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rr-cli-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'app', dependencies: { react: '19.3.1' } }));
  fs.mkdirSync(path.join(dir, 'src'));
  fs.writeFileSync(path.join(dir, 'src/Page.jsx'), 'export default function Page() { return <main className="page">hello</main>; }\n');
  fs.writeFileSync(path.join(dir, 'src/Toast.jsx'), 'export function Toast({ msg }) { return msg ? <p>{msg}</p> : null; }\n');
  fs.writeFileSync(path.join(dir, 'src/Broken.jsx'), 'const parts = {};\nexport function Broken() { const Nope = parts.Nope; return <Nope />; }\n');
  fs.mkdirSync(path.join(dir, 'apps/web/src'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'apps/web/package.json'), JSON.stringify({ name: 'web', dependencies: { react: '19.3.1' } }));
  fs.writeFileSync(path.join(dir, 'apps/web/src/Card.jsx'), 'export function Card() { return <div>card</div>; }\n');
  const { status, json } = run(['analyze'], dir);
  assert.equal(status, 0);
  const by = (f) => json.components.find((c) => c.file === f);
  assert.deepEqual(by('src/Page.jsx').exports.map((x) => [x.name, x.component, x.renders]), [['default', 'Page', true]]);
  assert.equal(by('src/Page.jsx').reusable, 'yes');
  assert.match(by('src/Toast.jsx').reusable, /^renders nothing/);
  assert.match(by('src/Broken.jsx').exports[0].error.message, /component is undefined.*React error #130/);
  assert.match(by('apps/web/src/Card.jsx').reusable, /package in apps\/web/);
  assert.ok(json.warnings.some((w) => w.code === 'SUBPACKAGES' && w.message.includes('apps/web')));
  assert.equal(json.nextSteps[0], 'readme-runtime init --ui src/Page.jsx --name demo --json');
});

// idea-boost: analyze probed the first 40 files in path order, all in app/ and components/,
// and never reached features/ (#2 of the fork's fixes)
test('analyze: a large folder that sorts first does not crowd out features/; --include and --max-components', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rr-cli-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'app', dependencies: { react: '19.3.1' } }));
  for (const d of ['app', 'components', 'features/vote', 'src/features/board']) fs.mkdirSync(path.join(dir, d), { recursive: true });
  for (let i = 0; i < 30; i++) {
    fs.writeFileSync(path.join(dir, `app/Page${String(i).padStart(2, '0')}.jsx`), `export function Page${i}() { return <p>${i}</p>; }\n`);
    fs.writeFileSync(path.join(dir, `components/Part${String(i).padStart(2, '0')}.jsx`), `export function Part${i}() { return <i>${i}</i>; }\n`);
  }
  fs.writeFileSync(path.join(dir, 'features/vote/Vote.jsx'), 'export function Vote() { return <b>vote</b>; }\n');
  fs.writeFileSync(path.join(dir, 'src/features/board/Board.jsx'), 'export function Board() { return <b>board</b>; }\n');
  const all = run(['analyze', '--no-render'], dir);
  assert.equal(all.status, 0);
  const files = all.json.components.map((c) => c.file);
  assert.equal(files.length, 40);
  assert.ok(files.includes('features/vote/Vote.jsx') && files.includes('src/features/board/Board.jsx'), files.join(' '));
  const w = all.json.warnings.find((x) => x.code === 'COMPONENTS_LIMITED');
  assert.deepEqual([w.probed, w.found], [40, 62]);
  assert.match(w.message, /features 1\/1/);
  const only = run(['analyze', '--include', 'features,src/features'], dir);
  assert.deepEqual(only.json.components.map((c) => [c.file, c.reusable]), [['features/vote/Vote.jsx', 'yes'], ['src/features/board/Board.jsx', 'yes']]);
  assert.deepEqual(only.json.include, ['features', 'src/features']);
  assert.ok(!only.json.warnings.some((x) => x.code === 'COMPONENTS_LIMITED'));
  assert.equal(run(['analyze', '--no-render', '--max-components', '100'], dir).json.components.length, 62);
  const bad = run(['analyze', '--include', 'nope'], dir);
  assert.equal(bad.status, 2);
  assert.equal(bad.json.error.code, 'OPTION_INVALID');
});

test('analyze: a plain script game that draws on a canvas gets the recording-context route, which builds (t-rex-runner)', (t) => {
  // t-rex-runner (2026-11-28): no package.json, React or Wasm; index.js draws on a 2D canvas.
  // analyze used to say "nothing to reuse" and point to a README section that does not exist.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rr-canvas-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
  fs.writeFileSync(path.join(dir, 'index.html'), '<canvas></canvas><script src="index.js"></script>\n');
  fs.writeFileSync(path.join(dir, 'index.js'), `(function () {
  function Game(canvas) { this.ctx = canvas.getContext('2d'); this.sprite = { id: 'sprite' }; }
  Game.prototype.draw = function (x) {
    this.ctx.clearRect(0, 0, 600, 150);
    this.ctx.save();
    this.ctx.drawImage(this.sprite, 0, 0, 44, 47, x, 90, 44, 47);
    this.ctx.restore();
  };
  window.Game = Game;
})();
`);
  // receives its context: only 2D contexts have beginPath
  fs.writeFileSync(path.join(dir, 'dot.js'), 'export function dot(ctx, d) { ctx.beginPath(); ctx.arc(d.x, d.y, 4, 0, 7); ctx.fill(); }\n');
  fs.writeFileSync(path.join(dir, 'gl.js'), 'const gl = document.querySelector("canvas").getContext("webgl2");\ngl.clear(0);\n');
  fs.writeFileSync(path.join(dir, 'pixels.js'), 'export const read = (ctx) => ctx.getImageData(0, 0, 1, 1);\n');
  fs.writeFileSync(path.join(dir, 'zeros.js'), 'export const zeros = (n) => new Array(n).fill(0);\n'); // not a canvas
  // PixiJS's Graphics has quadraticCurveTo too (Code-Grimoire): not a 2D context
  fs.writeFileSync(path.join(dir, 'edge.ts'), "import { Graphics } from 'pixi.js';\nexport function edge(g: Graphics) { g.moveTo(0, 0); g.quadraticCurveTo(1, 1, 2, 2); g.stroke(); }\n");
  const a = run(['analyze'], dir);
  assert.equal(a.status, 0);
  assert.ok(!a.stderr.includes('DEP0190'), a.stderr); // Node 24 warned on every analyze (Windows)
  assert.deepEqual(a.json.canvas.map((c) => [c.file, c.contexts]), [['dot.js', ['2d']], ['edge.ts', ['pixi.js']], ['gl.js', ['webgl2']], ['index.js', ['2d']], ['pixels.js', ['2d']]]);
  assert.match(a.json.canvas[1].reuse, /^unknown: the drawing calls go to pixi\.js objects, not a 2D context/);
  const by = (f) => a.json.canvas.find((c) => c.file === f);
  assert.deepEqual(by('index.js').calls, { clearRect: 1, drawImage: 1, restore: 1, save: 1 });
  assert.match(by('index.js').reuse, /^with an adapter: /);
  assert.deepEqual(by('dot.js').calls, { arc: 1, beginPath: 1, fill: 1 });
  assert.match(by('gl.js').reuse, /^no: a webgl2 context draws pixels/);
  assert.match(by('pixels.js').reuse, /^partly: .*getImageData needs real pixels/);
  assert.equal(a.json.summary.canvasFiles, 5);
  const demo = 'readme-runtime/demo/demo/demo.tsx';
  assert.match(a.json.nextSteps[0], /^index\.js draws on a 2D canvas \(clearRect x1, drawImage x1, restore x1, save x1\): .*AGENTS\.md, "Canvas drawing"/);
  assert.ok(a.json.nextSteps[1].startsWith(`readme-runtime init --ui ${demo} --name demo --json`), a.json.nextSteps[1]);
  assert.ok(!JSON.stringify(a.json).includes('Use it in your project'));
  // the route analyze describes: a demo that records the game's own draw() and renders the
  // calls as elements; init --ui keeps it and adds the rest; the card builds with React from
  // README Runtime (the project has none)
  fs.mkdirSync(path.join(dir, 'readme-runtime/demo/demo'), { recursive: true });
  fs.writeFileSync(path.join(dir, demo), `import '../../../index.js';

const draws: any[] = [];
const ctx = {
  clearRect() { draws.length = 0; }, save() {}, restore() {},
  drawImage(_img: unknown, sx: number, sy: number, sw: number, sh: number, dx: number, dy: number) { draws.push({ sx, sy, sw, sh, dx, dy }); },
};
const game = new (globalThis as any).Game({ getContext: () => ctx });

export default function Demo({ t }: { t: number }) {
  game.draw(16 + t * 4);
  return (
    <div style={{ position: 'relative', width: 600, height: 150 }}>
      {draws.map((d, i) => <div key={i} style={{ position: 'absolute', left: d.dx, top: d.dy, width: d.sw, height: d.sh, background: '#535353' }} />)}
    </div>
  );
}
`);
  const i = run(['init', '--ui', demo, '--name', 'demo'], dir);
  assert.equal(i.status, 0, JSON.stringify(i.json.error));
  assert.deepEqual(i.json.created.slice(0, 3).map((c) => [c.file, c.status]), [[demo, 'kept'], ['readme-runtime/demo/demo/logic.ts', 'created'], ['readme-runtime.json', 'card added']]);
  const cfg = JSON.parse(fs.readFileSync(path.join(dir, 'readme-runtime.json'), 'utf8'));
  cfg.cards[0].build.command = cfg.cards[0].build.command.replace(/^npx --yes -p \S+ asc/, `node ${JSON.stringify(path.join(root, 'node_modules/assemblyscript/bin/asc.js'))}`);
  fs.writeFileSync(path.join(dir, 'readme-runtime.json'), JSON.stringify(cfg));
  const b = run(['build'], dir);
  assert.equal(b.status, 0, JSON.stringify(b.json.error));
  assert.equal(b.json.cards[0].card, 'written');
  assert.ok(fs.readFileSync(path.join(dir, 'readme-runtime/demo.svg'), 'utf8').includes('#535353'));
});

test('build --quick checks a UI card on the run only: the same card, and a build without it checks every value', (t) => {
  // t-rex-runner: 45-108 s per build while iterating, 86% of it checking view values the run
  // does not show (an edited initial value could)
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rr-quick-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
  fs.writeFileSync(path.join(dir, 'Bar.jsx'), 'export function Bar({ w }) { return <div style={{ width: 300, height: 40 }}><i style={{ display: "block", width: w * 2, height: 10, background: "#09f" }} /><b>{w}</b></div>; }\n');
  assert.equal(run(['init', '--ui', 'Bar.jsx#Bar', '--name', 'bar'], dir).status, 0);
  const cfgFile = path.join(dir, 'readme-runtime.json');
  const cfg = JSON.parse(fs.readFileSync(cfgFile, 'utf8'));
  cfg.cards[0].build.command = cfg.cards[0].build.command.replace(/^npx --yes -p \S+ asc/, `node ${JSON.stringify(path.join(root, 'node_modules/assemblyscript/bin/asc.js'))}`);
  fs.writeFileSync(cfgFile, JSON.stringify(cfg));
  fs.writeFileSync(path.join(dir, 'readme-runtime/demo/bar/demo.tsx'), 'import { Bar } from "../../../Bar";\nexport default function Demo({ t }: { t: number }) { return <Bar w={t} />; }\n');
  const svg = () => fs.readFileSync(path.join(dir, 'readme-runtime/bar.svg'), 'utf8');
  const quick = run(['build', '--quick'], dir);
  assert.equal(quick.status, 0, JSON.stringify(quick.json.error));
  const q = quick.json.cards[0];
  assert.deepEqual([q.card, q.ui.quick, q.ui.verifiedRandomStates, q.ui.verifiedStates], ['written', true, 0, 101]);
  assert.ok(q.ui.warnings.some((w) => w.code === 'UI_QUICK'));
  const quickSvg = svg();
  assert.equal(run(['build', '--quick'], dir).json.cards[0].card, 'cached');
  const full = run(['build'], dir).json.cards[0];
  assert.deepEqual([full.card, full.reason], ['unchanged', 'last built with --quick: checking every view value now']);
  assert.ok(full.ui.verifiedRandomStates >= 66 && !full.ui.quick && !full.ui.warnings?.some((w) => w.code === 'UI_QUICK'));
  assert.equal(svg(), quickSvg);
  // a card checked fully is not rebuilt with fewer checks
  assert.equal(run(['build', '--quick'], dir).json.cards[0].card, 'cached');
  assert.ok(!('quick' in JSON.parse(fs.readFileSync(path.join(dir, 'readme-runtime.lock.json'), 'utf8')).cards.bar));
  assert.equal(run(['check'], dir).json.ok, true);
});

test('package.json and CI run the same browser trace and UI suites', async () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const wf = fs.readFileSync(path.join(root, '.github/workflows/readme-runtime.yml'), 'utf8');
  assert.equal(pkg.scripts['test:browser'], 'node test/browser/run.js');
  assert.equal(pkg.scripts['test:browser:ui'], 'node test/browser/ui.js --all');
  assert.match(wf, /node test\/browser\/run\.js --browsers chromium,firefox,webkit/);
  assert.match(wf, /node test\/browser\/ui\.js --all --browsers chromium,firefox,webkit/);
  const { UI_SUITES } = await import('./browser/ui.js');
  const { loadConfig } = await import('../src/project.js');
  assert.ok(UI_SUITES.length >= 6);
  for (const s of UI_SUITES) {
    const cfg = loadConfig(path.join(root, s.config));
    assert.ok(cfg.cards.some((c) => c.name === s.card && c.options.ui), `${s.config}#${s.card}`);
  }
});
