import type { Player } from '../audio/player';
import {
  createPiece,
  type Kit,
  KITS,
  LIMITS,
  randomSeed,
  rerollPiece,
  setBpm,
  setKit,
  setSwing,
} from '../engine';
import type { State, Store } from '../store';
import { shareUrl } from '../url';
import { button, el, segmented } from './dom';
import { selectionName } from './names';
import { scrub } from './scrub';

export function transport(store: Store, player: Player) {
  const play = button('play', () => void player.toggle(), {
    class: 'play',
    'aria-pressed': 'false',
  });
  const loop = button('loop', () => store.set({ loop: !store.state.loop }), {
    class: 'loop',
    'aria-pressed': 'false',
  });
  const bpm = scrub({
    label: 'bpm',
    min: LIMITS.bpm.min,
    max: LIMITS.bpm.max,
    step: 1,
    value: store.state.piece.bpm,
    onChange: (v) => store.edit((p) => setBpm(p, v)),
  });
  const swing = scrub({
    label: 'swing',
    min: 0,
    max: 100,
    step: 1,
    value: Math.round(store.state.piece.swing * 100),
    px: 2,
    onChange: (v) => store.edit((p) => setSwing(p, v / 100)),
  });
  const kit = segmented<Kit>(
    KITS,
    store.state.piece.kit,
    (k) => store.edit((p) => setKit(p, k)),
    'kit',
  );
  const seed = el('span', { class: 'seed', 'aria-label': 'seed' });
  const notice = el('output', { class: 'notice', 'aria-live': 'polite' });

  const root = el(
    'header',
    { class: 'bar' },
    el('h1', { text: 'rhythm' }),
    el('div', { class: 'group main-controls' }, play, loop, bpm.el, swing.el),
    kit.el,
    el(
      'div',
      { class: 'group' },
      button('reroll', () => {
        store.edit((p) => rerollPiece(p, randomSeed()));
        player.rewind();
      }),
      button('new', () => {
        store.replace(createPiece(randomSeed()));
        player.rewind();
      }),
      seed,
    ),
    el(
      'div',
      { class: 'group actions' },
      button('share', () => void share(store)),
      button('export', () => store.set({ overlay: 'export' })),
      button('?', () => store.set({ overlay: 'keys' }), { 'aria-label': 'help' }),
    ),
    notice,
  );

  function update(s: State): void {
    bpm.set(s.piece.bpm);
    swing.set(Math.round(s.piece.swing * 100));
    kit.set(s.piece.kit);
    seed.textContent = s.piece.seed.toString(16).padStart(8, '0');
    play.textContent = player.loading ? 'loading' : player.playing ? 'pause' : 'play';
    play.setAttribute('aria-pressed', String(player.playing));
    const loopable = s.selection.kind !== 'root';
    loop.disabled = !loopable;
    loop.setAttribute('aria-pressed', String(s.loop && loopable));
    loop.title = loopable
      ? `repeat ${selectionName(s.selection)}`
      : 'pick a pattern or a level to loop it';
    notice.textContent = s.notice ?? '';
  }

  return { el: root, update };
}

export async function share(store: Store): Promise<void> {
  try {
    const url = await shareUrl(store.state.piece);
    await navigator.clipboard.writeText(url);
    store.notify('link copied');
  } catch {
    store.notify('share failed, the URL in the address bar still works');
  }
}
