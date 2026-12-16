import type { Player } from '../audio/player';
import { at, layerSize, LIMITS, type Matrix, removeLevel, setDwell, setNodeCell } from '../engine';
import type { Selection, State, Store } from '../store';
import { button, el, slider } from './dom';
import { heatmap } from './heatmap';
import { levelName, ordinals, selectionName } from './names';

/** Matrix of a level's node, or of the root, over whatever the layer below holds. */
export function levelDetail(
  store: Store,
  player: Player,
  s: State,
  sel: Exclude<Selection, { kind: 'atom' }>,
) {
  const isRoot = sel.kind === 'root';
  const level = isRoot ? s.piece.levels.length : sel.level;
  const node = isRoot ? -1 : sel.node;
  const below = level === 0 ? 'pattern' : `${levelName(level - 1)} matrix`;
  const n = layerSize(s.piece, level);
  const matrixOf = (next: State): Matrix =>
    isRoot ? next.piece.root : at(at(next.piece.levels, level).nodes, node);
  const currentRow = (): number | undefined => {
    const { state } = player.current();
    if (!isRoot && state.nodes[level] !== node) return undefined;
    return level === 0 ? state.atom : state.nodes[level - 1];
  };

  const hm = heatmap({
    matrix: matrixOf(s),
    rowLabels: ordinals(n),
    colLabels: ordinals(n),
    current: currentRow(),
    onChange: (i, j, v) => store.edit((p) => setNodeCell(p, level, node, i, j, v)),
  });
  const root = el(
    'section',
    { class: 'detail', 'aria-label': selectionName(sel) },
    el('div', { class: 'detail-head' }, el('h2', { text: selectionName(sel) })),
    el('p', {
      class: 'hint',
      text: `After the ${below} in the row, the chance of going to the one in the column.`,
    }),
    hm.el,
  );

  const dwell = isRoot
    ? null
    : slider({
        label: 'dwell',
        min: LIMITS.dwell.min,
        max: LIMITS.dwell.max,
        step: 1,
        value: at(s.piece.levels, level).dwell,
        format: (v) => `${v} pick${v === 1 ? '' : 's'}`,
        onChange: (v) => store.edit((p) => setDwell(p, level, v)),
      });
  if (dwell) {
    root.append(
      dwell.el,
      el('p', {
        class: 'hint',
        text: `How many times ${levelName(level)} picks ${level === 0 ? 'a' : 'an'} ${below} before it may switch matrix.`,
      }),
    );
    if (level === s.piece.levels.length - 1 && level >= LIMITS.levels.min)
      root.append(
        button(`remove ${levelName(level)}`, () => store.edit((p) => removeLevel(p, node))),
      );
  }

  function update(next: State): void {
    hm.update(matrixOf(next), currentRow());
    const lv = next.piece.levels[level];
    if (lv) dwell?.set(lv.dwell);
  }
  return { el: root, update };
}
