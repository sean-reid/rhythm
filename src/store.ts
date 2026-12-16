import type { Piece } from './engine';

export type Selection =
  | { kind: 'root' }
  | { kind: 'node'; level: number; node: number }
  | { kind: 'atom'; atom: number }
  | null;

export interface State {
  piece: Piece;
  selection: Selection;
  muted: boolean[];
  solo: number | null;
  overlay: 'keys' | 'export' | null;
  notice: string | null;
}

type Listener = (state: State, prev: State) => void;

export class Store {
  private listeners = new Set<Listener>();
  state: State;

  constructor(piece: Piece) {
    this.state = {
      piece,
      selection: null,
      muted: piece.voices.map(() => false),
      solo: null,
      overlay: null,
      notice: null,
    };
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  set(patch: Partial<State>): void {
    const prev = this.state;
    this.state = { ...prev, ...patch };
    for (const fn of this.listeners) fn(this.state, prev);
  }

  /** Apply an engine edit; mute and solo follow their voice. */
  edit(fn: (p: Piece) => Piece): void {
    const piece = fn(this.state.piece);
    if (piece === this.state.piece) return;
    const patch: Partial<State> = { piece };
    const { piece: prev, muted, solo } = this.state;
    if (piece.voices.join() !== prev.voices.join()) {
      patch.muted = piece.voices.map((v) => muted[prev.voices.indexOf(v)] ?? false);
      const soloed = solo === null ? -1 : piece.voices.findIndex((v) => v === prev.voices[solo]);
      patch.solo = soloed < 0 ? null : soloed;
    }
    this.set(patch);
  }

  select(selection: Selection): void {
    this.set({ selection });
  }

  notify(notice: string, ms = 1800): void {
    this.set({ notice });
    setTimeout(() => {
      if (this.state.notice === notice) this.set({ notice: null });
    }, ms);
  }
}
