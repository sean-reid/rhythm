import { type Matrix, normalizeRow } from './matrix';
import type { Piece } from './piece';
import { at, clamp, replaceAt } from './util';

export const FEELS = ['density', 'accent'] as const;
/** Density is the share of steps that sound; accent is the share of those that are accented. */
export type Feel = (typeof FEELS)[number];

export const FEEL_RANGE = { min: 0.02, max: 0.98 } as const;

const ACCENT = 3;
const RESTART = 1e-9;
/** Keeps an emptied cell recoverable when a control scales it back up. */
const FLOOR = 1e-3;

/**
 * Long-run share of time a chain that starts at rest spends in each state, by
 * eliminating states from the last down. The small restart to rest keeps every
 * state connected, so chains that get stuck still have one answer.
 */
export function stationary(m: Matrix): number[] {
  const n = m.length;
  const a = m.map((row) => row.map((v, to) => (to === 0 ? v + RESTART : v)));
  for (let k = n - 1; k > 0; k--) {
    const last = at(a, k);
    let down = 0;
    for (let j = 0; j < k; j++) down += at(last, j);
    for (let i = 0; i < k; i++) {
      const row = at(a, i);
      const share = at(row, k) / down;
      row[k] = share;
      for (let j = 0; j < k; j++) row[j] = at(row, j) + share * at(last, j);
    }
  }
  const p = [1];
  for (let k = 1; k < n; k++) p.push(p.reduce((sum, v, i) => sum + v * at(at(a, i), k), 0));
  return normalizeRow(p);
}

export function feelOf(m: Matrix, feel: Feel): number {
  const p = stationary(m);
  const sounding = 1 - at(p, 0);
  if (feel === 'density') return sounding;
  return sounding > 0 ? at(p, ACCENT) / sounding : 0;
}

/** Scale the columns a feel controls by whatever factor brings it to `target`. */
function scaleTo(m: Matrix, feel: Feel, target: number): Matrix {
  const scaled = (factor: number) =>
    m.map((row) =>
      normalizeRow(
        row.map((v, to) => {
          const controlled = feel === 'density' ? to > 0 : to === ACCENT;
          return Math.max(v, FLOOR) * (controlled ? factor : 1);
        }),
      ),
    );
  let lo = -14;
  let hi = 14;
  for (let i = 0; i < 32; i++) {
    const mid = (lo + hi) / 2;
    if (feelOf(scaled(Math.exp(mid)), feel) < target) lo = mid;
    else hi = mid;
  }
  return scaled(Math.exp((lo + hi) / 2));
}

export function withFeel(m: Matrix, feel: Feel, value: number): Matrix {
  const target = clamp(value, FEEL_RANGE.min, FEEL_RANGE.max);
  if (feel === 'density') return scaleTo(m, feel, target);
  const density = clamp(feelOf(m, 'density'), FEEL_RANGE.min, FEEL_RANGE.max);
  let out = m;
  for (let i = 0; i < 4; i++) out = scaleTo(scaleTo(out, 'accent', target), 'density', density);
  return out;
}

const logit = (v: number) => {
  const c = clamp(v, FEEL_RANGE.min, FEEL_RANGE.max);
  return Math.log(c / (1 - c));
};

/**
 * Bring one voice of one atom to `value`. With `everywhere`, the other atoms
 * move by the same amount from where they are, so they keep their differences.
 */
export function setFeel(
  p: Piece,
  atom: number,
  voice: number,
  feel: Feel,
  value: number,
  everywhere: boolean,
): Piece {
  const delta = logit(value) - logit(feelOf(at(at(p.atoms, atom).step, voice), feel));
  return {
    ...p,
    atoms: p.atoms.map((a, i) => {
      if (i !== atom && !everywhere) return a;
      const m = at(a.step, voice);
      const target = i === atom ? value : 1 / (1 + Math.exp(-(logit(feelOf(m, feel)) + delta)));
      return { ...a, step: replaceAt(a.step, voice, withFeel(m, feel, target)) };
    }),
  };
}
