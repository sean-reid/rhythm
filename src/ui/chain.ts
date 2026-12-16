import {
  at,
  copyStepToAll,
  FEEL_RANGE,
  FEELS,
  feelOf,
  type Matrix,
  setFeel,
  setStepCell,
} from '../engine';
import type { State, Store } from '../store';
import { button, el, segmented, slider } from './dom';
import { heatmap } from './heatmap';
import { selectionName, STRENGTHS, VOICE_COLOR } from './names';

const SCOPES = ['this pattern', 'all patterns'] as const;

/** How one voice plays in a pattern: two broad sliders over the matrix they reshape. */
export function chain(store: Store, s: State, atom: number) {
  const { voice } = s;
  const v = s.piece.voices.indexOf(voice);
  const matrixOf = (next: State): Matrix => at(at(next.piece.atoms, atom).step, v);

  const scope = segmented<(typeof SCOPES)[number]>(
    SCOPES,
    SCOPES[s.everywhere ? 1 : 0],
    (o) => store.set({ everywhere: o === 'all patterns' }),
    'apply sliders to',
  );
  const sliders = FEELS.map((feel) => ({
    feel,
    control: slider({
      label: feel,
      min: FEEL_RANGE.min * 100,
      max: FEEL_RANGE.max * 100,
      step: 1,
      value: Math.round(feelOf(matrixOf(s), feel) * 100),
      format: (x) => `${x}%`,
      onChange: (x) =>
        store.edit((p) => setFeel(p, atom, v, feel, x / 100, store.state.everywhere)),
    }),
  }));
  const hm = heatmap({
    matrix: matrixOf(s),
    rowLabels: STRENGTHS,
    colLabels: STRENGTHS,
    onChange: (i, j, value) => store.edit((p) => setStepCell(p, atom, v, i, j, value)),
  });

  const root = el(
    'section',
    { class: 'detail', 'aria-label': `${voice} chain` },
    el('div', { class: 'detail-head' }, el('h2', { text: voice }), scope.el),
    ...sliders.map((x) => x.control.el),
    el('p', {
      class: 'hint',
      text: `After a step in the row, the chance the next one is in the column. This matrix belongs to ${selectionName(s.selection)}.`,
    }),
    hm.el,
    button('copy every voice to all patterns', () => {
      store.edit((p) => copyStepToAll(p, atom));
      store.notify('copied to every pattern');
    }),
  );
  root.style.setProperty('--voice', VOICE_COLOR[voice]);

  let drawn = matrixOf(s);
  function update(next: State): void {
    scope.set(SCOPES[next.everywhere ? 1 : 0]);
    const m = matrixOf(next);
    if (m === drawn) return;
    drawn = m;
    hm.update(m);
    for (const { feel, control } of sliders) control.set(Math.round(feelOf(m, feel) * 100));
  }
  return { el: root, update };
}
