import type { Player } from '../audio/player';
import { stepsFor } from '../audio/timeline';
import { addVoice, at, LIMITS, removeVoice, type VoiceName, VOICES } from '../engine';
import type { State, Store } from '../store';
import { button, el } from './dom';
import { STRENGTH_ALPHA, STRENGTHS, VOICE_COLOR } from './names';

/** One row per voice: pick it, mix it, and, when a pattern is selected, see its steps. */
export function voiceRows(store: Store, player: Player, s: State) {
  const { piece, selection } = s;
  const atomIndex = selection.kind === 'atom' ? selection.atom : null;
  const root = el('section', { class: 'voices', 'aria-label': 'voices' });

  const rows = piece.voices.map((voice, v) => {
    const pick = button(
      voice,
      () =>
        store.set(
          atomIndex === null
            ? { voice, selection: { kind: 'atom', atom: player.current().state.atom } }
            : { voice },
        ),
      { class: 'voice-name', title: `edit ${voice}` },
    );
    const mute = button(
      'm',
      () => store.set({ muted: store.state.muted.map((m, i) => (i === v ? !m : m)) }),
      { 'aria-label': `mute ${voice}`, title: `mute ${voice}` },
    );
    const solo = button('s', () => store.set({ solo: store.state.solo === v ? null : v }), {
      'aria-label': `solo ${voice}`,
      title: `solo ${voice}`,
    });
    const remove = button('×', () => store.edit((p) => removeVoice(p, v)), {
      'aria-label': `remove ${voice}`,
      title: `remove ${voice}`,
      disabled: piece.voices.length <= LIMITS.voices.min,
    });
    const steps = el('div', { class: 'steps', role: 'img' });
    if (atomIndex === null) steps.hidden = true;
    else steps.addEventListener('click', () => store.set({ voice }));
    const row = el('div', { class: 'voice' }, pick, mute, solo, remove, steps);
    row.style.setProperty('--voice', VOICE_COLOR[voice]);
    root.append(row);
    return { voice, row, pick, mute, solo, steps };
  });

  const free = VOICES.filter((v) => !piece.voices.includes(v));
  if (free.length > 0 && piece.voices.length < LIMITS.voices.max) {
    const select = el(
      'select',
      { 'aria-label': 'add voice' },
      el('option', { value: '', text: '+ add voice' }),
      ...free.map((v) => el('option', { value: v, text: v })),
    );
    select.addEventListener('change', () => {
      const voice = select.value as VoiceName;
      store.edit((p) => addVoice(p, voice));
      store.set({ voice });
    });
    root.append(select);
  }

  let drawn: readonly Uint8Array[] | null = null;
  let lit = -1;

  function drawSteps(next: State): void {
    if (atomIndex === null) return;
    const atom = at(next.piece.atoms, atomIndex);
    const steps = stepsFor(next.piece, atomIndex);
    if (steps === drawn) return;
    drawn = steps;
    lit = -1;
    rows.forEach(({ voice, steps: line }, v) => {
      const row = at(steps, v);
      line.style.setProperty('--steps', String(row.length));
      line.setAttribute(
        'aria-label',
        `${voice}: ${Array.from(row, (x) => STRENGTHS[x]).join(', ')}`,
      );
      line.replaceChildren(
        ...Array.from(row, (x, i) => {
          const cell = el('i', { class: i % atom.subdiv === 0 ? 'beat' : '' });
          cell.style.setProperty('--a', String(STRENGTH_ALPHA[x]));
          return cell;
        }),
      );
    });
  }

  function light(next: State): void {
    if (atomIndex === null) return;
    const e = player.current();
    const count = drawn?.[0]?.length ?? 0;
    const at01 = (player.now() - e.start) / e.duration;
    const step =
      player.playing && e.state.atom === atomIndex && next.piece.atoms[atomIndex]
        ? Math.floor(at01 * count)
        : -1;
    if (step === lit) return;
    for (const { steps } of rows) {
      steps.children[lit]?.classList.remove('now');
      steps.children[step]?.classList.add('now');
    }
    lit = step;
  }

  function update(next: State): void {
    rows.forEach(({ voice, row, pick, mute, solo }, v) => {
      const muted = next.muted[v] ?? false;
      const soloed = next.solo === v;
      pick.setAttribute('aria-pressed', String(atomIndex !== null && next.voice === voice));
      mute.setAttribute('aria-pressed', String(muted));
      solo.setAttribute('aria-pressed', String(soloed));
      row.classList.toggle('silent', muted || (next.solo !== null && !soloed));
    });
    drawSteps(next);
    light(next);
  }
  return { el: root, update };
}
