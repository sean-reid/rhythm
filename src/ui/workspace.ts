import type { Player } from '../audio/player';
import {
  addLevel,
  at,
  BEATS,
  type Beats,
  layerSize,
  LIMITS,
  rerollAtom,
  setAtomShape,
  setPoolSize,
  type Subdiv,
  SUBDIVS,
} from '../engine';
import type { Selection, State, Store } from '../store';
import { chain } from './chain';
import { button, el, segmented, stepper } from './dom';
import { levelDetail } from './level';
import { levelName, ordinal, selectionName } from './names';
import { voiceRows } from './voices';

interface Part {
  el: HTMLElement;
  update(s: State): void;
}

/** Layer a selection belongs to: 0 for patterns, k for levels[k - 1], null for the root. */
function layerOf(sel: Selection): number | null {
  if (sel.kind === 'root') return null;
  return sel.kind === 'atom' ? 0 : sel.level + 1;
}

function pickIn(layer: number, index: number): Selection {
  return layer === 0
    ? { kind: 'atom', atom: index }
    : { kind: 'node', level: layer - 1, node: index };
}

/** Names a control across rebuilds; segmented buttons share labels, so their group counts too. */
function controlName(c: Element | null): string {
  const group = c?.closest('[role="group"]')?.getAttribute('aria-label') ?? '';
  return `${group}/${c?.getAttribute('aria-label') ?? c?.textContent ?? ''}`;
}

/** Everything that changes which controls exist; other edits refresh them in place. */
function structureKey({ selection, piece, voice }: State): string {
  const sizes = piece.levels.map((lv) => lv.nodes.length);
  return JSON.stringify([selection, piece.voices, voice, piece.atoms.length, sizes]);
}

/** The editor that is always open: a tab per layer, a chip per pattern or matrix, then its controls. */
export function workspace(store: Store, player: Player) {
  const root = el('section', { class: 'workspace', 'aria-label': 'editor' });
  let key = '';
  let parts: Part[] = [];

  const playingIn = (layer: number) => {
    const { state } = player.current();
    return layer === 0 ? state.atom : state.nodes[layer - 1];
  };

  function tabs(s: State): HTMLElement {
    const layer = layerOf(s.selection);
    const tab = (label: string, name: string, on: boolean, to: () => Selection) =>
      button(label, () => on || store.select(to()), {
        'aria-label': name,
        'aria-pressed': String(on),
      });
    const layerTab = (label: string, name: string, k: number) =>
      tab(label, name, layer === k, () => pickIn(k, playingIn(k) ?? 0));
    return el(
      'nav',
      { class: 'tabs', 'aria-label': 'layers' },
      layerTab('patterns', 'patterns', 0),
      ...s.piece.levels.map((_, k) => layerTab(levelName(k), `level ${ordinal(k)}`, k + 1)),
      tab('root', 'root', layer === null, () => ({ kind: 'root' })),
      button(
        '+ level',
        () => {
          store.edit(addLevel);
          store.select({ kind: 'root' });
        },
        { 'aria-label': 'add level', disabled: s.piece.levels.length >= LIMITS.levels.max },
      ),
    );
  }

  function chips(s: State, layer: number): Part {
    const n = layerSize(s.piece, layer);
    const chosen = JSON.stringify(s.selection);
    const buttons = Array.from({ length: n }, (_, i) => {
      const to = pickIn(layer, i);
      return button(ordinal(i), () => store.select(to), {
        class: 'chip',
        'aria-label': selectionName(to),
        'aria-pressed': String(JSON.stringify(to) === chosen),
      });
    });
    return {
      el: el(
        'div',
        { class: 'chips' },
        ...buttons,
        stepper({
          label: layer === 0 ? 'patterns' : `${levelName(layer - 1)} matrices`,
          value: n,
          min: LIMITS.pool.min,
          max: LIMITS.pool.max,
          onChange: (v) => {
            store.edit((p) => setPoolSize(p, layer, v));
            if (v > n) store.select(pickIn(layer, v - 1));
          },
        }),
      ),
      update() {
        const now = playingIn(layer);
        buttons.forEach((b, i) => b.classList.toggle('now', i === now));
      },
    };
  }

  function shape(s: State, atom: number): Part {
    const { beats, subdiv } = at(s.piece.atoms, atom);
    const beatsSeg = segmented<Beats>(
      BEATS,
      beats,
      (b) => store.edit((p) => setAtomShape(p, atom, b, at(p.atoms, atom).subdiv)),
      'beats',
    );
    const subSeg = segmented<Subdiv>(
      SUBDIVS,
      subdiv,
      (d) => store.edit((p) => setAtomShape(p, atom, at(p.atoms, atom).beats, d)),
      'steps per beat',
    );
    return {
      el: el(
        'div',
        { class: 'group' },
        el('div', { class: 'field' }, el('span', { text: 'beats' }), beatsSeg.el),
        el('div', { class: 'field' }, el('span', { text: 'steps per beat' }), subSeg.el),
        button('reroll pattern', () => store.edit((p) => rerollAtom(p, atom))),
      ),
      update(next) {
        const a = next.piece.atoms[atom];
        if (!a) return;
        beatsSeg.set(a.beats);
        subSeg.set(a.subdiv);
      },
    };
  }

  function build(s: State): void {
    const sel = s.selection;
    const layer = layerOf(sel);
    const pick = layer === null ? null : chips(s, layer);
    const rows = voiceRows(store, player, s);
    const form = sel.kind === 'atom' ? shape(s, sel.atom) : null;
    const detail =
      sel.kind === 'atom' ? chain(store, s, sel.atom) : levelDetail(store, player, s, sel);
    parts = [pick, rows, form, detail].filter((p) => p !== null);
    const focused = root.contains(document.activeElement)
      ? controlName(document.activeElement)
      : null;
    root.replaceChildren(
      el('div', { class: 'picker' }, tabs(s), pick?.el),
      el(
        'div',
        { class: `panes ${sel.kind === 'atom' ? 'on-pattern' : 'on-level'}` },
        el('div', { class: 'pane' }, rows.el, form?.el),
        detail.el,
      ),
    );
    if (focused !== null) restoreFocus(focused);
  }

  /** Back to the control that had focus, or to the selected tab if it is gone or disabled. */
  function restoreFocus(name: string): void {
    const controls = [...root.querySelectorAll<HTMLElement>('button, input, select')];
    const same = controls.find((c) => controlName(c) === name && !c.matches(':disabled'));
    (same ?? root.querySelector<HTMLElement>('[aria-pressed="true"]'))?.focus({
      preventScroll: true,
    });
  }

  function update(s: State): void {
    const next = structureKey(s);
    if (next !== key) {
      key = next;
      build(s);
    }
    for (const p of parts) p.update(s);
  }
  return { el: root, update };
}
