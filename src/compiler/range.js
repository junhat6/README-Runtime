// Interval analysis of the values the generated CSS computes for each IR node.
//
// The CSS templates compute the mathematical (un-wrapped) result of every operation, so
// the intervals here are over unbounded integers: a Wasm wrap-around shows up as an
// interval that leaves the i32 range, and therefore the exact range as well. The result is
// an over-approximation; translate() turns every node that may leave the exactly
// representable range into a CSS guard, so a viewer who edits the initial value sees
// either the exact Wasm result or OUT OF RANGE, never a plausible wrong number.
import { topoOrder } from './ir.js';

const BIG = 2 ** 62; // cap to keep arithmetic finite; anything this large is out of range anyway
const cap = (v) => Math.max(-BIG, Math.min(BIG, v));
export const interval = (lo, hi) => ({ lo: cap(Math.min(lo, hi)), hi: cap(Math.max(lo, hi)) });
const I = interval;
const hull = (a, b) => I(Math.min(a.lo, b.lo), Math.max(a.hi, b.hi));
const BOOL = I(0, 1);

// Smallest n with [lo, hi] inside [-2^n, 2^n).
function width(r) {
  let n = 0;
  while (n < 63 && (r.lo < -(2 ** n) || r.hi >= 2 ** n)) n++;
  return n;
}

export function transfer(n, A, B, C) {
  const cb = n.args[1]?.op === 'const' ? n.args[1].value : undefined;
  switch (n.op) {
    case 'const': return I(n.value, n.value);
    case 'add': return I(A.lo + B.lo, A.hi + B.hi);
    case 'sub': return I(A.lo - B.hi, A.hi - B.lo);
    case 'mul': {
      const p = [A.lo * B.lo, A.lo * B.hi, A.hi * B.lo, A.hi * B.hi];
      return I(Math.min(...p), Math.max(...p));
    }
    case 'div_s': {
      if (cb !== undefined && cb !== 0) return I(Math.trunc(A.lo / cb), Math.trunc(A.hi / cb));
      const m = Math.max(Math.abs(A.lo), Math.abs(A.hi));
      return I(-m, m);
    }
    case 'rem_s': {
      const m = cb !== undefined && cb !== 0 ? Math.abs(cb) - 1 : Math.max(Math.abs(B.lo), Math.abs(B.hi));
      const lo = A.lo >= 0 ? 0 : -Math.min(m, -A.lo);
      const hi = A.hi <= 0 ? 0 : Math.min(m, A.hi);
      return I(lo, hi);
    }
    case 'div_u': {
      if (cb !== undefined && cb > 0) {
        if (A.lo >= 0) return I(Math.floor(A.lo / cb), Math.floor(A.hi / cb));
        return I(Math.min(0, Math.floor(Math.max(A.lo, 0) / cb)), Math.floor((2 ** 32 - 1) / cb));
      }
      if (cb !== undefined && cb < 0) return BOOL;
      return I(Math.min(0, A.lo), Math.max(0, A.hi)); // valid domain a >= 0, b > 0 is guarded
    }
    case 'rem_u': {
      if (cb !== undefined && cb > 0) return I(0, cb - 1);
      if (cb !== undefined && cb < 0) return I(Math.min(A.lo, 0), Math.max(A.hi, A.lo < 0 ? A.lo - cb : 0));
      return I(Math.min(0, A.lo), Math.max(0, A.hi, B.hi));
    }
    case 'and': case 'or': case 'xor': {
      if (n.op === 'and') {
        if (A.lo >= 0 && B.lo >= 0) return I(0, Math.min(A.hi, B.hi));
        if (A.lo >= 0) return I(0, A.hi);
        if (B.lo >= 0) return I(0, B.hi);
      }
      if (n.op === 'xor' && cb === -1) return I(-A.hi - 1, -A.lo - 1);
      const w = Math.max(width(A), width(B));
      if (A.lo >= 0 && B.lo >= 0) return I(0, 2 ** w - 1);
      return I(-(2 ** w), 2 ** w - 1);
    }
    case 'shl': {
      if (cb !== undefined) { const f = 2 ** (cb & 31); return I(A.lo * f, A.hi * f); }
      return I(Math.min(A.lo, A.lo * 2 ** 31), Math.max(A.hi, A.hi * 2 ** 31));
    }
    case 'shr_s': {
      if (cb !== undefined) { const f = 2 ** (cb & 31); return I(Math.floor(A.lo / f), Math.floor(A.hi / f)); }
      return I(Math.min(A.lo, A.lo < 0 ? -1 : 0), Math.max(A.hi, 0));
    }
    case 'shr_u': {
      if (cb === undefined) return I(Math.min(0, A.lo), 2 ** 32);
      const k = cb & 31;
      if (k === 0) return A;
      const f = 2 ** k, top = 2 ** (32 - k);
      const c = [];
      if (A.hi >= 0) c.push(Math.floor(Math.max(A.lo, 0) / f), Math.floor(A.hi / f));
      if (A.lo < 0) c.push(Math.floor(A.lo / f) + top, Math.floor(Math.min(A.hi, -1) / f) + top);
      return I(Math.min(...c), Math.max(...c));
    }
    case 'clz': case 'ctz': case 'popcnt': return I(0, 32);
    case 'extend8_s': return I(-128, 127);
    case 'extend16_s': return I(-32768, 32767);
    case 'select': return hull(B, C);
    case 'eqz': case 'eq': case 'ne': case 'lt_s': case 'lt_u': case 'gt_s': case 'gt_u':
    case 'le_s': case 'le_u': case 'ge_s': case 'ge_u': case 'land': case 'lor': case 'lnot':
      return BOOL;
    default:
      return I(-BIG, BIG);
  }
}

// ---------------------------------------------------------------------------------------
// Narrowing through conditions: select(c, t, f) is t where c holds and f where it does not, so
// `x < 0 ? 0 : x` cannot be negative and `x > 4095 ? 4095 : x` cannot exceed 4095. Plain
// interval analysis forgets the condition (the hull of both arms), so a clamped value looked as
// wide as before and could not be stored (t-rex-runner: CSS copied into every use, 4 MB).
//
// Why it is sound: ranges only matter for runs in which no guard fires (a fired guard shows OUT
// OF RANGE whatever the values). In those runs every value is an exact integer below 2^24, so
// the CSS computes each comparison exactly (clamp(0, b - a, 1), ...) and select yields exactly the
// chosen arm (t*c + f*(1 - c) with c = 0 or 1); the condition then holds for the operand values
// of the chosen arm. Unsigned comparisons are read as signed ones only where that agrees for
// such values (both operands non-negative, or a non-negative constant bound).

const meet = (a, b) => {
  if (!a || !b) return null;
  const lo = Math.max(a.lo, b.lo), hi = Math.min(a.hi, b.hi);
  return lo <= hi ? { lo, hi } : null;
};
const join = (a, b) => (!a ? b : !b ? a : hull(a, b));
// an interval that may be empty (null): a constraint that cannot hold
const span = (lo, hi) => (lo <= hi ? { lo: cap(lo), hi: cap(hi) } : null);
const UNSIGNED = { lt_u: 'lt', le_u: 'le', gt_u: 'gt', ge_u: 'ge' };
const SIGNED = { lt_s: 'lt', le_s: 'le', gt_s: 'gt', ge_s: 'ge', eq: 'eq', ne: 'ne' };

// What condition `cond` being true (or false) says about its operands: [node, interval] pairs.
function constraints(cond, truth, rangeOf, out = []) {
  if (cond.op === 'lnot') return constraints(cond.args[0], !truth, rangeOf, out);
  if (cond.op === 'land' || cond.op === 'lor') {
    // a conjunction that holds (a disjunction that fails) constrains both sides
    if ((cond.op === 'land') === truth) for (const c of cond.args) constraints(c, truth, rangeOf, out);
    return out;
  }
  let rel = SIGNED[cond.op] ?? UNSIGNED[cond.op];
  if (!rel && cond.op !== 'eqz') return out;
  let [a, b] = cond.op === 'eqz' ? [cond.args[0], null] : cond.args;
  if (cond.op === 'eqz') rel = 'eq';
  let A = rangeOf(a), B = b ? rangeOf(b) : I(0, 0);
  // a > b is b < a; then a false condition is the opposite true one
  if (rel === 'gt' || rel === 'ge') { [a, b, A, B] = [b, a, B, A]; rel = rel === 'gt' ? 'lt' : 'le'; }
  if (!truth) {
    if (rel === 'lt') { [a, b, A, B] = [b, a, B, A]; rel = 'le'; } // !(a < b)  is  b <= a
    else if (rel === 'le') { [a, b, A, B] = [b, a, B, A]; rel = 'lt'; } // !(a <= b) is  b < a
    else rel = rel === 'eq' ? 'ne' : 'eq';
  }
  const put = (n, r) => { if (n && n.op !== 'const') out.push([n, r]); };
  if (UNSIGNED[cond.op] && !(A.lo >= 0 && B.lo >= 0)) {
    // u(x) = x for x >= 0 and x + 2^32 for x < 0: only a bound by a non-negative constant says
    // something about a possibly negative operand (a <u k: 0 <= a < k)
    const k = (n, R) => (n && n.op === 'const' && R.lo >= 0 ? R.lo : null);
    if (k(b, B) !== null) put(a, span(0, rel === 'lt' ? k(b, B) - 1 : k(b, B)));
    return out;
  }
  if (rel === 'lt') { put(a, span(-BIG, B.hi - 1)); put(b, span(A.lo + 1, BIG)); }
  else if (rel === 'le') { put(a, span(-BIG, B.hi)); put(b, span(A.lo, BIG)); }
  else if (rel === 'eq') { put(a, B); put(b, A); }
  else {
    // a != v trims v off the ends of a's range
    const trim = (R, v) => (R.lo === v ? span(v + 1, R.hi) : R.hi === v ? span(R.lo, v - 1) : R);
    if (B.lo === B.hi) put(a, trim(A, B.lo));
    if (A.lo === A.hi) put(b, trim(B, A.lo));
  }
  return out;
}

// Re-evaluated levels below an arm, and nodes per arm; deeper or further nodes keep their
// plain ranges (sound, only less narrow), which bounds the cost of each select.
const NARROW_DEPTH = 6;
const NARROW_BUDGET = 160;

// The range of node x where the constraints hold; null when they cannot all hold (the arm is
// never chosen).
function rangeUnder(x, cons, rangeOf) {
  if (!cons.length) return rangeOf(x);
  const limit = new Map();
  for (const [n, r] of cons) {
    const m = meet(limit.has(n.id) ? limit.get(n.id) : rangeOf(n), r);
    if (!m) return null;
    limit.set(n.id, m);
  }
  const memo = new Map();
  let visits = 0;
  const ev = (n, depth) => {
    if (memo.has(n.id)) return memo.get(n.id);
    let r;
    if (n.op === 'const' || n.op === 'input' || depth >= NARROW_DEPTH || ++visits > NARROW_BUDGET) r = rangeOf(n);
    else {
      const sub = (m) => ev(m, depth + 1);
      const args = n.args.map(sub);
      if (args.includes(null)) r = null;
      else if (args.every((a, i) => a === rangeOf(n.args[i]))) r = rangeOf(n);
      else r = n.op === 'select' ? selectRange(n, sub) : transfer(n, ...args);
    }
    if (r && limit.has(n.id)) r = meet(r, limit.get(n.id));
    memo.set(n.id, r);
    return r;
  };
  return ev(x, 0);
}

// select(c, t, f) given the ranges of the other nodes (rangeOf): never wider than the hull.
export function selectRange(n, rangeOf) {
  const [c, t, f] = n.args;
  const plain = hull(rangeOf(t), rangeOf(f));
  const r = join(rangeUnder(t, constraints(c, true, rangeOf), rangeOf), rangeUnder(f, constraints(c, false, rangeOf), rangeOf));
  return (r && meet(r, plain)) ?? plain;
}

// roots: IR nodes; inputRange: { lo, hi } for every IR input.
export function analyzeRanges(roots, inputRange) {
  const ranges = new Map();
  const rangeOf = (m) => ranges.get(m.id);
  for (const n of topoOrder(roots)) {
    if (n.op === 'input') { ranges.set(n.id, I(inputRange.lo, inputRange.hi)); continue; }
    if (n.op === 'select') { ranges.set(n.id, selectRange(n, rangeOf)); continue; }
    const [A, B, C] = n.args.map(rangeOf);
    ranges.set(n.id, transfer(n, A, B, C));
  }
  return ranges;
}
