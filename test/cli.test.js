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
  return { status: r.status, json };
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
