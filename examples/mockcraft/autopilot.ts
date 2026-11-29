// mockcraft editor "auto-pilot" (AssemblyScript) for the README's first card: the "card"
// preset glides across the page on mockcraft's 8 px grid and stops when it lands exactly in a
// corner. The state is five named values (the exported globals below, listed in "state" in
// readme-runtime.json), not one packed integer. README Runtime calls step() once per step and
// the view_*() functions on the current state; all of it is compiled to CSS.

const COLS: i32 = 24; // grid columns the card can move across (24 x 8 px)
const ROWS: i32 = 10; // grid rows (10 x 8 px)
export const GRID: i32 = 8; // mockcraft GRID_DEFAULT (src/lib/snap.ts)

export let x: i32 = 1; // grid column 0..COLS
export let y: i32 = 1; // grid row    0..ROWS
export let right: i32 = 1; // moving right?
export let down: i32 = 1; // moving down?
export let hits: i32 = 0; // wall bounces so far

export function step(): void {
  let nx = x + (right ? 1 : -1);
  let ny = y + (down ? 1 : -1);
  if (nx < 0 || nx > COLS) { right = 1 - right; nx = x + (right ? 1 : -1); hits = (hits + 1) & 1023; }
  if (ny < 0 || ny > ROWS) { down = 1 - down; ny = y + (down ? 1 : -1); hits = (hits + 1) & 1023; }
  x = nx;
  y = ny;
}

// A view's range is derived for every state, not only those the run reaches (an edited init can
// start anywhere): the views that switch markup bound themselves.
/** Card offset from the page's top-left in px (multiples of the grid). */
export function view_dx(): i32 { return x * GRID; }
export function view_dy(): i32 { return y * GRID; }
/** Moving right? (the toggle and the arrow in the inspector) */
export function view_on(): i32 { return right ? 1 : 0; }
/** The selection outline moves to the next element of the card on every bounce. */
export function view_sel(): i32 { return (hits & 1023) % 5; }
/** Wall bounces, shown in the badge. */
export function view_hits(): i32 { return hits & 1023; }
/** 1 while the card touches two walls at once: a corner. */
export function view_corner(): i32 { return (x == 0 || x == COLS) && (y == 0 || y == ROWS) ? 1 : 0; }
