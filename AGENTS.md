# README Runtime — notes for coding agents

Adding a live README card to a project. Every command is non-interactive; add `--json` to get
one JSON object on stdout (`ok`, results, or `error: { code, message, hint }`, exit code 2).
`build` runs the project's build commands in a shell, and `build` and `check` render its
components in Node (`check` runs no build command): use it on code you trust. It is a build tool,
not a sandbox.

```sh
RR="npx --yes https://github.com/otonasi-muonn/README-Runtime/archive/HEAD.tar.gz"   # or: node <checkout>/bin/readme-runtime.js
$RR analyze --json                 # what can be reused: components[].reusable, canvas[], warnings, nextSteps
$RR init --ui src/components/X.tsx#X --name demo --json   # scaffold + CI workflow; returns "tool"
$RR build --json                   # repeat until ok; only changed cards are rebuilt (cards[].reason)
$RR build --quick --json           # while iterating: UI cards checked on the run's states only (same cards)
$RR check --json                   # what CI runs; never writes
```

Run it in the folder that has the components' `package.json` (`analyze` says so with `SUBPACKAGES`).
`init` writes `.github/workflows/readme-runtime.yml` at the repository root (it runs `check` in that
folder and installs dependencies where the nearest lockfile is: npm, pnpm, yarn or bun), pinned to
the README Runtime commit you ran,
and returns that command as `tool` (`npx --yes https://github.com/otonasi-muonn/README-Runtime/archive/<commit>.tar.gz`;
npm 10 cannot install the git spec `github:owner/repo#ref` with npx).
Use `tool` for every later command: another version may write different SVG, which `check`
then reports as out of date. In `package.json` scripts run by Bun, `npx` becomes `bun x`, which
cannot install that URL: write `npm exec --yes --package=<archive URL> -- readme-runtime build`.

1. `analyze`: a `DEPS_NOT_INSTALLED` warning means install the project first (`npm ci`); a
   `SUBPACKAGES` warning means run it in the folder it names. It renders up to 40 component files
   (`--max-components <n>`), the same number from each folder (`app`, `components`, `features`,
   `src/features`...); `COMPONENTS_LIMITED` says how many each had: pass
   `--include features/vote,src/ui` (comma-separated folders or files) to look only there. `reusable: "yes"` components render
   without props; `needs props` ones need values from the demo. `exports[].name` is what to put
   after `#` (`default` for a default export). Files that draw on a canvas, plain scripts
   included, are listed in `canvas[]` (`contexts`, the 2D `calls` they make, `reuse`): see
   "Canvas drawing" below. Calls on a drawing library's objects (pixi.js, three, konva...) are
   reported with that library as the context and `reuse: "unknown: ..."` (not a 2D context).
2. `init --ui` creates `readme-runtime/demo/<name>/logic.ts` (AssemblyScript) and `demo.tsx`, and a
   card in `readme-runtime.json` (tsconfig and Tailwind entry CSS are detected; `--tsconfig` and
   `--css` override). The scaffold renders the component without props: for one that `analyze`
   lists as `needs props`, pass them in `demo.tsx` before the first build. Keep the first two
   lines of `logic.ts` (`/* eslint-disable */`, then `// @ts-nocheck`): they keep the project's own
   lint and type check off the AssemblyScript file.
3. `logic.ts`: `step(s: i32): i32` advances one i32 state; each `view_<v>(s: i32): i32` is a value the
   UI uses (list it in `ui.views`). No loops, memory, floats or i64; keep every value within ±999,999.
   A view's range is derived from its code for every state (not only those the run reaches), so a
   view that switches markup must bound itself: `s < 32 ? 0 : 1`, `x % 4`, `x > 3 ? 3 : x < 0 ? 0 : x`,
   not `s / 32`.
   A state of several values needs no bit packing: list the names in order in `"state"` and
   give `"init"` as an object (`"state": ["x", "y"], "init": {"x": 3, "y": 5}`; the order is the
   array's, so tools that sort JSON keys cannot change it). Either `"export": "step"` is a
   `step(): void` that updates exported mutable i32 globals with those names (AssemblyScript:
   `export let x: i32 = 0;`; views and `haltExport` are `(): i32` reading them), or
   `"export": {"x": "step_x", "y": "step_y"}` gives one pure function per value, each taking the
   whole state in `"state"` order (views and `haltExport` too). In C, mark a helper several step
   functions call `static inline __attribute__((always_inline))`. Up to 8 values, each within
   ±999,999; `"halt"` (a value) needs one integer; `altInits` are objects like `"init"`. Check
   `cards[].state.binding` in `build --json` (returned when the card is generated; `--force` to see
   it again). Such a state is shown by a UI card (`ui`): the trace
   card shows one integer, so a state of several values without `ui` is an error.
   Keep the CSS small: the step function is written into the SVG as CSS twice (above 400 steps,
   2 × `stepsPerLevel` plus the remainder), whatever the number of steps. A value that may exceed ±999,999 for some
   state cannot be stored in a property, so it is copied into every expression that uses it, and
   `and`/`or`/`xor` of two non-constant values expand to one term per bit (about 23). Every state
   value can be anything within ±999,999 (an edited `init`), so bound a value before you compute
   with it: a mask (`x & 4095`), `%` by a constant, or a clamp or min/max
   (`x < 0 ? 0 : x > 4095 ? 4095 : x`; the arm a condition picks is narrowed by it) bounds its
   range. `build --json` returns `cards[].perf.css` (bytes of one `step` and its `stepCopies`, the
   `display`, the `root`) and, for a card it generates, `cards[].step`: the shared values copied
   into each use because they may exceed ±999,999 (`widest[].expr` in terms of the state, `range`,
   `uses`), `bitwise` (per-bit and/or/xor) and `guards`; `STEP_LARGE_CSS` in `step.warnings` when
   one step is above 50 kB.
4. `demo.tsx`: render the project's own components with props computed from the views. Numbers in
   style values or text may be any `a*view + b` (a zero-padded one, `String(n).padStart(5, '0')`, too:
   one counter per digit, if every value of the view's range fits the width), and so may numbers in these SVG attributes (bound
   as CSS properties, measured in three engines by bench/svg-binding.mjs): cx/cy/r of circle,
   cx/cy/rx/ry of ellipse, x/y/width/height/rx/ry of rect, opacity, fill-/stroke-opacity,
   stroke-width, stroke-dasharray (one number), stroke-dashoffset, font-size (not line x1..,
   text/use/image/nested svg x/y, path d, points). One number follows one view: `left: cx - r` with
   `cx` and `r` from two views cannot be bound (centre it: a wrapper at `cx`, the shape moved by
   `translate(-50%, -50%)`; in SVG, `cx` and `r` are separate). Anything else (class names, texts,
   whether an element exists) needs a view with at most 64 values. Give the root element an inline width/height in px.
   Keep each part that changes on its own (an obstacle, the score, a sprite's pose) in its own
   element: views that change the same element, or one inside the other, are enumerated together,
   so their numbers of values multiply (`UI_TOO_MANY_VARIANTS` above 512 combinations; its
   `details` give the element's `path` and `element`, each view's `values` with the `run`'s, and
   what each view `changes`); in sibling elements they do not. A digit view must stay 0..9 for
   every state: `x % 10` is -9..9 when `x` can be negative, `((x % 10) + 10) % 10` is not.
   Set `"interpolate": true` (or `"ease"`, `"cubic-bezier(...)"`, or `{"easing": "ease-in-out", "views": ["dx"]}`)
   on a UI card to smoothly interpolate continuous `style` bindings (`left`, `top`, `transform`, `width`,
   `opacity`, etc.) across each `stepMs` via a local `--rf` (`0..1`) animation on `.rr-ui`, while keeping
   `.C`/`.D` discrete once per `stepMs` and keeping text counters, `@container` switches, integer-only
   CSS properties (`z-index`, `grid-*`, `columns`, `repeat()`), and `halt`/`hold`/`trap` boundaries discrete
   (`UI_INTERPOLATE_DISCRETE_ONLY` warns when a listed view has no continuous style bindings;
   `UI_INTERPOLATE_JUMP` names a view that moves more than half its run's span in one step, a
   wrap-around or a respawn that would slide across the card, and its `fix` leaves it discrete).
   The display selects, on every step, the state values the views read (`cards[].perf.selectedValues`,
   plus `nextSelectedValues` when interpolated; `PERF_WIDE_SELECTION` when it gets expensive).
   Build warnings (`cards[].ui.warnings`): `UI_WHOLE_VARIANTS` means the variants could not be
   narrowed below the root (its own attributes differ, or a shared part refers to an id defined in
   a changing one), so the whole UI is copied per variant: keep the root stable. Elsewhere only the
   changing children are variants (a shared parent and common children stay outside; never inside
   textarea/select/option/tables; inside inline SVG a `<g>` wraps the variants of an element below
   `<svg>`/`<g>`/`<a>`, and the whole `<svg>` is the variant when it defines or refers to an id; a
   region that defines an id referred to from outside grows to hold the reference too;
   and not at all when the stylesheet selects on direct
   children/siblings around them, uses :has() or url(#id), or the markup has a <style>:
   `ui.sharedParents` says whether and why); `ui.discrete[]` gives `variants` and
   `combinations`, `ui.elements` / `markupBytes` / `cssBytes` the size. `UI_STRUCTURAL_CSS` means child/sibling selectors may style switched elements
   differently than in the app: look at the card. `UI_FORM_VARIANTS` names form controls inside
   switched parts (Chromium draws one a container query reveals at a varying width). Each value of a wide view is checked against
   the component (`ui.verifiedEachValue`; `ui.sampledViews` were too wide), but combinations of
   wide views are only sampled: a condition on two of them at once can slip through. `build --quick`
   checks only the view values the run shows (t-rex-runner: 36 s -> 9 s) and warns `UI_QUICK`; the
   card is the same, and a build without it (or CI's `check`) runs every check again.
5. On an error, act on `error.code` + `error.hint`. Frequent ones: `WASM_UNSUPPORTED` (rewrite the
   named construct), `RANGE_*` (values too large for exact CSS), `UI_NONLINEAR` (make the dependence
   linear or the view smaller), `UI_RENDER` (missing props / browser APIs during render),
   `UI_BUNDLE` (framework-only import such as `next/font`: pass the value as a prop instead).
6. Viewers' cost: while a card plays, the browser restyles its display once per step (not the
   whole run). `steps` may be 1..2,000 (above 400, multiple steps are unrolled per `<g>` so DOM
   nesting stays <= 320 levels, and selection uses 2D power-of-two factoring). `build --json`
   returns `cards[].perf` (updates per second, `interpolated`, `activeSeconds` it keeps updating, `levels`,
   `stepsPerLevel`, display elements, gzip bytes), `cards[].execution` (`mode`: `"finite"`,
   `"finite-replay"`, `"halt"`, or `"periodic"` when `loops: "infinite"`, `hold: 0`, and
   `step(x_steps) == x_0`; plus `cycle` and `interpolation`), and `cards[].warnings` with `PERF_*` codes, each with a
   `fix` to merge into the card in `readme-runtime.json`. Defaults: `stepMs` 150, `loops: "auto"`
   (whole runs for about a minute from page load, then it rests on the last step and costs
   nothing); `"loops": "infinite"` keeps it running while it is on screen. Use `"infinite"` for the
   card a visitor sees first (the top of a README): a finite card is still once its runs are over,
   also after a reload in Firefox (measured; the image is apparently not recreated, so its clock
   goes on).
7. `altInits: [97]` lets the same file start from other initial values, each verified like
   `init`: embed `![demo](readme-runtime/<name>.svg?x97#x97)` (negative: `#x-17`). Keep the query:
   WebKit shares one document between images of the same URL and recomputes the whole run each
   time it switches fragments (two such images used a full CPU core). `build --json` returns the
   lines to paste in `cards[].embed`.
8. The card's `<title>` and `<desc>` (what screen readers and search read) are English by default:
   set `"svgTitle"` and `"svgDesc"` on the card for another language (`title` stays the header).
   Embed `![demo](readme-runtime/<name>.svg)` in README.md; commit the SVG, `readme-runtime.json`,
   `readme-runtime.lock.json`, the workflow and `readme-runtime/demo/<name>/` including `logic.wasm`
   (CI checks against it and never builds it). Never edit generated SVGs or the lock by hand. CI
   installs the project's dependencies before `check` (the workflow `init` writes does).
   Renders run in UTC with the en-US locale, so dates and numbers are the same on every machine.
9. Looking at the card yourself: it follows the viewer's reduce-motion setting (it shows the last
   step, still), and Playwright's per-page emulation does not reach an SVG inside `<img>`. Launch
   Chromium with `--force-prefers-no-reduced-motion` (Firefox: pref `ui.prefersReducedMotion` 0)
   to see it move. CSS Modules (`*.module.css`) work: the import gives esbuild's `local-css` class
   names (`<file>_<class>`, deterministic) and their CSS goes into the card after `ui.css` (a plain
   `.css` a module `@import`s is not included: list it in `ui.css`). Images and web fonts are not loaded inside `<img>`, so an image the components
   import (`.png`, `.jpg`, `.gif`, `.webp`, `.avif`, `.svg`) is bundled as its data URI, as Vite
   gives its URL (`ui.imageBytes`; `UI_LARGE_IMAGES` above 256 kB: a variant repeats the images it
   shows). A stylesheet in `ui.css` that refers to an image file with a relative `url()` gets it as
   a data URI too (t-rex-runner's sprite: `url("../assets/sprite.png")` gives the card its
   prepare script made). Images by absolute or external URL (`/logo.png`, `https://...`) do not
   load. Data URIs show in the
   README and in GitHub's file preview, but GitHub serves the raw SVG with
   `Content-Security-Policy: default-src 'none'`, so opened as a document ("Raw", an `<iframe>`)
   the card runs without its images. Sprites: WebKit rounds a fractional `background-size`
   (half of an odd-width sheet), shifting parts by a device pixel, and smooths even unscaled
   images (t-rex-runner); size the element at the sheet's own pixels, scale it with
   `transform`, and use `image-rendering: pixelated` for pixel art.

Canvas drawing (a plain script, or a component that draws in an effect): React's static render
cannot run it, but the drawing code itself can run at build time, unchanged (examples/air-drawing
records paths, t-rex-runner sprites). Write a demo component that imports it, gives it a stand-in
context recording the calls `canvas[].calls` lists (implement only those and throw on any other
member, so a change in the drawing code fails the build instead of drawing nothing), sets what it
draws from the views, and renders the recorded calls as elements: paths as `<svg><path>`,
`drawImage` as a `<div>` showing that part of the sprite sheet (`background-position`). Then
`init --ui <that file> --name <name>` keeps it (when it is `readme-runtime/demo/<name>/demo.tsx`)
and adds `logic.ts`, the card and the workflow. The demo is bundled with README Runtime's own
React, so the project needs no `package.json`; it renders with `window`/`globalThis` but no
`document` (stub what the code reads while it loads), `setTimeout` never fires and there is no
`requestAnimationFrame`. The drawing is reused; the rules that move it are ported to `logic.ts`
(integers, one step per call). Pixels (`getImageData`, `toDataURL`) and WebGL cannot be recorded.

Working on README Runtime itself: `npm test` (unit), `npm run test:browser` and
`npm run test:browser:ui` (real browsers, pixels from `<img>` with JS off). Generated cards are
checked byte-for-byte by `node bin/readme-runtime.js check`.

## Design principles

- Improve execution and rendering capabilities, correctness and performance.
- Report results, limitations, failure causes and verification coverage accurately, in machine-readable form where applicable.
- Respect the host project. Keep Runtime-specific adapters and dependencies outside its production code. Prefer reuse without edits; make only necessary, behavior-preserving extractions or exports when useful, not unrelated refactors. Avoid changing host build settings or dependencies unnecessarily. Demo directories can still be picked up by the host toolchain; verify its existing build, lint and tests after integration. Use isolated clones for adoption experiments; do not push to the host repository without permission.

## Development and verification

- Match verification to the actual impact of a change, with particular care for compiler semantics, state transitions, numerical precision and browser rendering.
- Prefer existing tests, CI and benchmarks; turn reproducible bugs into regression tests where practical. Review new or modified tests and benchmarks for whether they actually measure the intended property.
- Keep output concise: summarize pass/fail, relevant differences and untested conditions; read detailed logs when needed.
- Require concrete evidence and impact for review findings. Do not turn speculative risks or subjective preferences into implementation requirements.
- Independent review, when needed, normally takes one round plus a targeted recheck of significant fixes. Escalate unresolved serious issues rather than treating the review limit as a pass.
- Stop searching for additional problems once the relevant quality criteria are met. Do not claim verification that was not performed.
- For handoffs, share the commit/diff, test results and unresolved questions with references to the originals. Use existing task channels; do not create handoff files by default.
