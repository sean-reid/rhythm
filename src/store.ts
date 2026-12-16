import { clamp, type Hold, type Piece, type VoiceName } from './engine';

export type Selection =
  { kind: 'root' } | { kind: 'node'; level: number; node: number } | { kind: 'atom'; atom: number };

export interface State {
  piece: Piece;
  selection: Selection;
  /** Voice whose chain is being edited. */
  voice: VoiceName;
  /** Voice edits apply to every pattern instead of the selected one. */
  everywhere: boolean;
  loop: boolean;
  muted: boolean[];
  solo: number | null;
  overlay: 'keys' | 'export' | null;
  notice: string | null;
}

type Listener = (state: State, prev: State) => void;

/** Keep the selection on something that still exists. */
function fitSelection(p: Piece, sel: Selection): Selection {
  if (sel.kind === 'atom') return { kind: 'atom', atom: clamp(sel.atom, 0, p.atoms.length - 1) };
  if (sel.kind === 'root') return sel;
  const level = p.levels[sel.level];
  if (!level) return { kind: 'root' };
  return { ...sel, node: clamp(sel.node, 0, level.nodes.length - 1) };
}

/** What the player should repeat: the selection while looping, nothing for the root. */
export function holdOf({ loop, selection: sel }: State): Hold | null {
  if (!loop || sel.kind === 'root') return null;
  if (sel.kind === 'atom') return { layer: 0, index: sel.atom };
  return { layer: sel.level + 1, index: sel.node };
}

export class Store {
  private listeners = new Set<Listener>();
  state: State;

  constructor(piece: Piece) {
    this.state = {
      piece,
      selection: { kind: 'atom', atom: 0 },
      voice: piece.voices[0] ?? 'kick',
      everywhere: false,
      loop: false,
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

  /** The root is the whole piece, so selecting it ends a loop. */
  set(patch: Partial<State>): void {
    const prev = this.state;
    const next = { ...prev, ...patch };
    this.state = next.selection.kind === 'root' ? { ...next, loop: false } : next;
    for (const fn of this.listeners) fn(this.state, prev);
  }

  /** Apply an engine edit; mute, solo, and the selections follow what they were set on. */
  edit(fn: (p: Piece) => Piece): void {
    const { piece: prev, muted, solo, selection, voice } = this.state;
    const piece = fn(prev);
    if (piece === prev) return;
    const patch: Partial<State> = { piece, selection: fitSelection(piece, selection) };
    if (piece.voices.join() !== prev.voices.join()) {
      patch.muted = piece.voices.map((v) => muted[prev.voices.indexOf(v)] ?? false);
      const soloed = solo === null ? -1 : piece.voices.findIndex((v) => v === prev.voices[solo]);
      patch.solo = soloed < 0 ? null : soloed;
      if (!piece.voices.includes(voice)) patch.voice = piece.voices[0] ?? voice;
    }
    this.set(patch);
  }

  /** Swap in an unrelated piece with a clean mix. */
  replace(piece: Piece): void {
    this.set({
      piece,
      selection: { kind: 'atom', atom: 0 },
      voice: piece.voices[0] ?? 'kick',
      loop: false,
      muted: piece.voices.map(() => false),
      solo: null,
    });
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
