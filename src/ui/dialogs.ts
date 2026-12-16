import { renderMidi, renderWav } from '../audio/render';
import { download } from '../download';
import { beatsToSeconds } from '../engine';
import type { State, Store } from '../store';
import { button, el, segmented } from './dom';

const KEYS = [
  ['space', 'play or pause'],
  ['o', 'loop the selection'],
  ['r', 'reroll seed'],
  ['n', 'new piece'],
  ['l', 'add level'],
  ['t', 'tap tempo'],
  ['s', 'copy share link'],
  ['e', 'export'],
  ['esc', 'close'],
  ['arrows', 'move in a matrix'],
  ['+ -', 'change a cell'],
] as const;

function exportDialog(store: Store) {
  let bars = 16;
  const length = el('p', { class: 'hint' });
  const describe = (s: State) => {
    const seconds = Math.round(beatsToSeconds(bars * 4, s.piece.bpm));
    const clock = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
    length.textContent = `${bars} bars at ${s.piece.bpm} bpm, ${clock}`;
  };
  const barsSeg = segmented(
    [8, 16, 32, 64],
    bars,
    (b) => {
      bars = b;
      describe(store.state);
    },
    'bars',
  );
  const name = () => `rhythm-${store.state.piece.seed.toString(16)}`;
  const status = el('p', { class: 'hint', role: 'status' });

  const midi = button('midi', () => {
    const { piece, muted, solo } = store.state;
    download(renderMidi(piece, bars, { muted, solo }), `${name()}.mid`, 'audio/midi');
    status.textContent = 'midi saved';
  });
  const wav = button('wav', () => void saveWav());

  async function saveWav(): Promise<void> {
    const { piece, muted, solo } = store.state;
    const file = `${name()}.wav`;
    wav.disabled = true;
    status.textContent = 'rendering wav';
    try {
      download(await renderWav(piece, bars, { muted, solo }), file, 'audio/wav');
      status.textContent = 'wav saved';
    } catch {
      status.textContent = 'wav failed, try again';
    } finally {
      wav.disabled = false;
    }
  }

  const dialog = el(
    'dialog',
    { class: 'overlay', 'aria-label': 'export' },
    el('h2', { text: 'export' }),
    el('div', { class: 'field' }, el('span', { text: 'bars' }), barsSeg.el),
    length,
    el(
      'div',
      { class: 'group' },
      midi,
      wav,
      button('close', () => store.set({ overlay: null })),
    ),
    status,
  );
  return { dialog, describe, reset: () => (status.textContent = '') };
}

export function dialogs(store: Store) {
  const keys = el(
    'dialog',
    { class: 'overlay', 'aria-label': 'help' },
    el('h2', { text: 'how it works' }),
    el('p', {
      text: 'Each pattern is a short bar of drums drawn from chances you can change. L1 picks which pattern comes next, and every level above picks which matrix the level below is using.',
    }),
    el('h2', { text: 'keys' }),
    el('dl', {}, ...KEYS.flatMap(([k, v]) => [el('dt', { text: k }), el('dd', { text: v })])),
    button('close', () => store.set({ overlay: null })),
  );
  const exp = exportDialog(store);
  const all = { keys, export: exp.dialog };
  for (const d of Object.values(all)) {
    d.addEventListener('close', () => store.state.overlay && store.set({ overlay: null }));
    d.addEventListener('click', (e) => {
      const r = d.getBoundingClientRect();
      const inside =
        e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
      if (e.target === d && !inside) d.close();
    });
  }

  function update(s: State): void {
    for (const [name, d] of Object.entries(all)) {
      const open = s.overlay === name;
      if (open && !d.open) {
        exp.reset();
        exp.describe(s);
        d.showModal();
      }
      if (!open && d.open) d.close();
    }
  }
  return { els: Object.values(all), update };
}
