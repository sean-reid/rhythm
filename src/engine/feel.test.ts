import { describe, expect, it } from 'vitest';
import { decodePiece, encodePiece } from './codec';
import { feelOf, setFeel, stationary, withFeel } from './feel';
import { createPiece } from './piece';
import { at } from './util';

const chain = (p = createPiece(21), atom = 0, voice = 0) => at(at(p.atoms, atom).step, voice);

describe('feel', () => {
  it('measures chains that hardly move and chains that get stuck', () => {
    const sticky = [
      [0.999, 0, 0.001, 0],
      [0.25, 0.25, 0.25, 0.25],
      [0.003, 0, 0.997, 0],
      [0.25, 0.25, 0.25, 0.25],
    ];
    expect(stationary(sticky)[0]).toBeCloseTo(0.75, 4);
    expect(feelOf(withFeel(sticky, 'density', 0.6), 'density')).toBeCloseTo(0.6, 2);
    const stuck = sticky.map((row, i) => (i === 0 ? [1, 0, 0, 0] : row));
    expect(feelOf(stuck, 'density')).toBeCloseTo(0, 6);
    expect(feelOf(withFeel(stuck, 'density', 0.5), 'density')).toBeCloseTo(0.5, 2);
  });

  it('reaches the requested density and accent', () => {
    for (const target of [0.05, 0.3, 0.8]) {
      expect(feelOf(withFeel(chain(), 'density', target), 'density')).toBeCloseTo(target, 2);
      const accented = withFeel(chain(), 'accent', target);
      expect(feelOf(accented, 'accent')).toBeCloseTo(target, 1);
      expect(feelOf(accented, 'density')).toBeCloseTo(feelOf(chain(), 'density'), 2);
    }
  });

  it('keeps every row a distribution and returns to where it started', () => {
    const start = chain();
    const there = withFeel(start, 'density', 0.9);
    for (const row of there) expect(row.reduce((s, v) => s + v, 0)).toBeCloseTo(1, 6);
    const back = withFeel(there, 'density', feelOf(start, 'density'));
    back.forEach((row, i) => row.forEach((v, j) => expect(v).toBeCloseTo(at(at(start, i), j), 2)));
  });

  it('brings back a voice that was silenced and shared', async () => {
    const quiet = setFeel(createPiece(22), 0, 0, 'density', 0, true);
    const shared = await decodePiece(await encodePiece(quiet));
    const loud = setFeel(shared, 0, 0, 'density', 0.5, false);
    expect(feelOf(chain(loud), 'density')).toBeCloseTo(0.5, 1);
  });

  it('touches one atom, or moves all of them and keeps their order', () => {
    const p = createPiece(23);
    const one = setFeel(p, 1, 2, 'density', 0.4, false);
    expect(one.atoms.filter((a, i) => a !== p.atoms[i])).toHaveLength(1);
    const all = setFeel(p, 1, 2, 'density', 0.4, true);
    const order = (q: typeof p) =>
      q.atoms
        .map((a, i) => ({ i, d: feelOf(at(a.step, 2), 'density') }))
        .sort((a, b) => a.d - b.d)
        .map((x) => x.i);
    expect(order(all)).toEqual(order(p));
    all.atoms.forEach((a, i) => expect(a.step[0]).toBe(p.atoms[i]?.step[0]));
  });
});
