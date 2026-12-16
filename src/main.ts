import { Player } from './audio/player';
import { holdOf, Store } from './store';
import { dialogs } from './ui/dialogs';
import { el } from './ui/dom';
import { bindKeys } from './ui/keys';
import { lanes } from './ui/lanes';
import { transport } from './ui/transport';
import { workspace } from './ui/workspace';
import { pieceFromLocation, syncLocation } from './url';

async function boot(): Promise<void> {
  const app = document.getElementById('app');
  if (!app) return;
  const piece = await pieceFromLocation();
  const store = new Store(piece);
  const player = new Player(piece);

  const head = transport(store, player);
  const timeline = lanes(store, player);
  const editor = workspace(store, player);
  const overlays = dialogs(store);
  app.append(head.el, el('main', {}, timeline.el, editor.el), ...overlays.els);

  const paint = () => {
    head.update(store.state);
    editor.update(store.state);
    overlays.update(store.state);
    timeline.draw();
  };

  store.subscribe((s, prev) => {
    if (s.piece !== prev.piece) {
      player.setPiece(s.piece);
      syncLocation(s.piece);
    }
    if (s.muted !== prev.muted || s.solo !== prev.solo)
      player.setMix({ muted: s.muted, solo: s.solo });
    const hold = holdOf(s);
    if (hold?.layer !== player.hold?.layer || hold?.index !== player.hold?.index)
      player.setHold(hold);
    paint();
  });

  let frame = 0;
  const loop = () => {
    timeline.draw();
    editor.update(store.state);
    frame = player.playing ? requestAnimationFrame(loop) : 0;
  };
  player.onChange = () => {
    paint();
    if (player.playing && frame === 0) frame = requestAnimationFrame(loop);
  };

  player.onError = () => store.notify('sounds failed to load, try again', 4000);

  bindKeys(store, player);
  syncLocation(piece);
  paint();
}

void boot();
