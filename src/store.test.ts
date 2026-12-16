import { describe, expect, it } from 'vitest';
import { addLevel, createPiece, removeLevel, setPoolSize } from './engine';
import { holdOf, Store } from './store';

describe('looping', () => {
  it('follows the selection when its pool shrinks', () => {
    const store = new Store(createPiece(31));
    store.set({ selection: { kind: 'atom', atom: 5 }, loop: true });
    expect(holdOf(store.state)).toEqual({ layer: 0, index: 5 });
    store.edit((p) => setPoolSize(p, 0, 4));
    expect(holdOf(store.state)).toEqual({ layer: 0, index: 3 });
  });

  it('ends when its level is removed', () => {
    const store = new Store(addLevel(createPiece(32)));
    store.set({ selection: { kind: 'node', level: 1, node: 2 }, loop: true });
    expect(holdOf(store.state)).toEqual({ layer: 2, index: 2 });
    store.edit((p) => removeLevel(p));
    expect(store.state.selection).toEqual({ kind: 'root' });
    expect(holdOf(store.state)).toBeNull();
  });

  it('cannot start at the root or come back on after visiting it', () => {
    const store = new Store(createPiece(33));
    store.set({ loop: true });
    store.select({ kind: 'root' });
    store.set({ loop: true });
    store.select({ kind: 'atom', atom: 1 });
    expect(store.state.loop).toBe(false);
  });
});
