// Stable error codes with one actionable hint each, for humans and for agents (--json).
export const HINTS = {
  CONFIG_INVALID: 'Fix readme-runtime.json as the message says. `readme-runtime analyze --json` prints a suggested card.',
  OPTION_INVALID: 'Adjust the option named in the message (see `readme-runtime --help`).',
  WASM_MISSING: 'Build the .wasm (add "build": {"command", "inputs"} to the card so `readme-runtime build` runs it) or fix the "wasm" path.',
  WASM_FORMAT: 'The file is not a WebAssembly module README Runtime can read; check the build output path and flags.',
  WASM_UNSUPPORTED: 'Rewrite the function without the named feature (loops, memory, i64/float, imports): step() computes one step from an i32 state; README Runtime does the looping.',
  BUILD_COMMAND: 'Run the build command yourself to see the full error; fix the source or the command in "build.command".',
  RANGE_STATE: 'A state value exceeds ±999,999. Use a smaller "init", fewer "steps", a halt condition, or scale the state down.',
  RANGE_INTERMEDIATE: 'An intermediate value exceeds 2^24 (Firefox float32). Reduce products before a modulo/shift, or split the state.',
  RANGE_GUARD: 'A value inside step()/view functions can leave the exact range (both arms of a conditional count). Keep intermediates below 2^23, or narrow the state.',
  MODEL_MISMATCH: 'A browser would not compute the exact value; keep values smaller (see the limits in README).',
  VIEW_RANGE: 'A view function returns a value beyond ±999,999; return smaller numbers (pixels, indices).',
  VIEW_MISMATCH: 'Internal mismatch in a view function translation; report it with the .wasm.',
  INTERNAL: 'Internal error; please report it with the .wasm and the config.',
  UI_BUNDLE: 'Fix the import named in the message. The demo is bundled for a plain static render: framework-only modules (next/*) and modules that need Node built-ins (react-dom/server, fs, util) cannot be bundled. Pass such values as props from the demo entry, or compute them in a build step (e.g. a JSON file the demo imports).',
  UI_RENDER: 'The component threw during a static render: give it the props it needs in the demo entry and avoid browser APIs (window, document, canvas) while rendering.',
  UI_NONLINEAR: 'Make the markup depend on the view linearly (a number = a*view + b), or bound the view to at most 64 values in its own Wasm code (ranges are derived for every state, not only the states the run reaches).',
  UI_TOO_MANY_VARIANTS: 'The message names the element and what each view changes in it (details: values, changes). Views that change the same element, or one inside the other, multiply their numbers of values; views in sibling elements do not: give each part that changes on its own its own element. Or narrow a view in its Wasm function: its range covers every state, not only the run\'s (a digit is 0..9 only if its code makes it so; "the run shows" tells what the run needs). Inside inline SVG a change other than a bound number (style, cx/cy/r, rx/ry, rect x/y/width/height, opacity, stroke-width...) makes its element below <svg>/<g> a variant, but the whole <svg> one inside <text>/<defs> or when the <svg> defines or refers to an id: wrap the changing parts in their own <g>, use such numbers, or split the SVG.',
  UI_VERIFY: 'The demo was probed at a few view values and this combination renders differently from what the probes predict: either the output depends on something other than the props (time, randomness, module state), or a view acts non-linearly between the probes (rounding, clamping, formatting). Make numbers exact a*view + b, or use a small discrete view for that part.',
  UI_CSS: 'Check the stylesheet path in "ui.css". Tailwind 4 entry files are compiled with README Runtime\'s Tailwind; Tailwind 3 ones (@tailwind base) with the project\'s own tailwindcss 3, postcss and tailwind.config, so install its dependencies.',
  LAYOUT_UNSUPPORTED: 'Use a layout this version supports: on UI cards "fit" "none", "contain" or "cover"; on trace cards only "aspect": "auto" (800 x 300).',
  LAYOUT_TOO_SMALL: 'Make the card higher: a wider "layout.width", or a taller "layout.aspect" (e.g. "square" or "portrait" instead of "landscape").',
  UI_SIZE: 'Give the root element of the demo an inline width and height in px, or set "ui.width" and "ui.height".',
  UI_NONINTEGER_TEXT: 'Numbers shown as text must be integer functions of a view (a*view + b with integer a, b).',
  UI_NO_STATES: 'The run shows no state; check "steps" and the halt condition.',
  DEPS_NOT_INSTALLED: 'Install the project dependencies (npm ci or the project package manager) first; in CI, before readme-runtime check (the workflow from readme-runtime init does this).',
  CHECK_SOURCES_CHANGED: 'Run `readme-runtime build` and commit the result.',
  CHECK_WASM_CHANGED: 'Run `readme-runtime build` and commit the result.',
  CHECK_CARD_STALE: 'Run `readme-runtime build` (with the same README Runtime version as CI) and commit the result.',
  CHECK_CARD_MISSING: 'Run `readme-runtime build` and commit the generated SVG.',
  CHECK_NOT_IN_LOCK: 'Run `readme-runtime build` and commit readme-runtime.lock.json.',
};

export class CodedError extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.code = code;
    this.details = details;
  }
}

const BY_CLASS = {
  ConfigError: 'CONFIG_INVALID',
  OptionError: 'OPTION_INVALID',
  RangeError: 'OPTION_INVALID',
  UnsupportedError: 'WASM_UNSUPPORTED',
  WasmFormatError: 'WASM_FORMAT',
  UnsupportedOpcode: 'WASM_UNSUPPORTED',
};

export function describeError(e) {
  const code = e?.code && typeof e.code === 'string' && HINTS[e.code] ? e.code : BY_CLASS[e?.constructor?.name] ?? 'INTERNAL';
  return { code, message: e?.message ?? String(e), hint: HINTS[code], details: e?.details ?? {} };
}
