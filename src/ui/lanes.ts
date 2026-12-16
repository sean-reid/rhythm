import type { Player } from '../audio/player';
import { type Entry, entriesUntil, stepsFor } from '../audio/timeline';
import { at, atomSteps } from '../engine';
import type { Selection, Store } from '../store';
import { el } from './dom';
import { levelName, ordinal, STRENGTH_ALPHA, VOICE_COLOR } from './names';

const LABEL_W = 60;
const META_H = 24;
const ATOM_HEAD = 18;
const PLAYHEAD = 0.18;
const FONT = '11px ui-monospace, SFMono-Regular, Menlo, monospace';

interface Geometry {
  width: number;
  height: number;
  voiceH: number;
  laneTop: number[];
  atomTop: number;
  atomH: number;
  pxPerSec: number;
  x0: number;
  now: number;
}

/** Scrolling timeline: one lane per level, slowest on top, the patterns at the bottom. */
export function lanes(store: Store, player: Player) {
  const canvas = el('canvas', { role: 'img', 'aria-label': 'timeline of levels and patterns' });
  const root = el('section', { class: 'lanes' }, canvas);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('canvas unavailable');
  const ctx: CanvasRenderingContext2D = context;

  let colors = { fg: '', dim: '', line: '', accent: '', bg: '' };
  const readColors = () => {
    const style = getComputedStyle(root);
    const css = (name: string) => style.getPropertyValue(name).trim();
    colors = {
      fg: css('--fg'),
      dim: css('--dim'),
      line: css('--line'),
      accent: css('--accent'),
      bg: css('--bg'),
    };
  };

  function geometry(): Geometry {
    const { piece } = store.state;
    const width = root.clientWidth;
    const voiceH = width < 600 ? 11 : 15;
    const levels = piece.levels.length;
    const atomTop = levels * META_H;
    const atomH = ATOM_HEAD + piece.voices.length * voiceH;
    const visibleBeats = width < 600 ? 10 : width < 1000 ? 18 : 26;
    const pxPerBeat = (width - LABEL_W) / visibleBeats;
    return {
      width,
      height: atomTop + atomH,
      voiceH,
      laneTop: piece.levels.map((_, k) => (levels - 1 - k) * META_H),
      atomTop,
      atomH,
      pxPerSec: (pxPerBeat * piece.bpm) / 60,
      x0: LABEL_W + (width - LABEL_W) * PLAYHEAD,
      now: player.now(),
    };
  }

  function visible(g: Geometry): Entry[] {
    const left = g.now - (g.x0 - LABEL_W) / g.pxPerSec;
    const right = g.now + (g.width - g.x0) / g.pxPerSec;
    const past = player.played.filter((e) => e.start + e.duration > left);
    return [...past, ...entriesUntil(store.state.piece, player.head, right, player.hold)];
  }

  const xAt = (g: Geometry, t: number) => g.x0 + (t - g.now) * g.pxPerSec;

  function isSelected(
    sel: Selection,
    kind: 'node' | 'atom',
    level: number,
    index: number,
  ): boolean {
    if (kind === 'atom') return sel.kind === 'atom' && sel.atom === index;
    return sel.kind === 'node' && sel.level === level && sel.node === index;
  }

  function draw(): void {
    const g = geometry();
    const dpr = window.devicePixelRatio || 1;
    if (
      canvas.width !== Math.round(g.width * dpr) ||
      canvas.height !== Math.round(g.height * dpr)
    ) {
      canvas.width = Math.round(g.width * dpr);
      canvas.height = Math.round(g.height * dpr);
      canvas.style.height = `${g.height}px`;
      readColors();
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, g.width, g.height);
    const { piece, selection } = store.state;
    const entries = visible(g);
    const { muted, solo } = store.state;
    const audible = (v: number) => !muted[v] && (solo === null || solo === v);
    ctx.font = FONT;
    ctx.textBaseline = 'middle';

    for (let k = piece.levels.length - 1; k >= 0; k--) {
      const top = at(g.laneTop, k);
      ctx.fillStyle = colors.dim;
      ctx.fillText(levelName(k), 12, top + META_H / 2);
      let i = 0;
      while (i < entries.length) {
        const e = at(entries, i);
        const node = at(e.state.nodes, k);
        let j = i + 1;
        while (j < entries.length && at(at(entries, j).state.nodes, k) === node) j++;
        const last = at(entries, j - 1);
        const xa = Math.max(LABEL_W, xAt(g, e.start));
        const xb = Math.min(g.width, xAt(g, last.start + last.duration));
        const isNow = e.start <= g.now && last.start + last.duration > g.now;
        const past = last.start + last.duration <= g.now;
        const count = at(piece.levels, k).nodes.length;
        const shade = 0.12 + (0.3 * (node + 1)) / count;
        ctx.globalAlpha = past ? 0.55 : 1;
        ctx.fillStyle = `rgba(230,230,230,${shade.toFixed(3)})`;
        ctx.fillRect(xa, top + 3, Math.max(0, xb - xa - 1), META_H - 6);
        if (isSelected(selection, 'node', k, node)) {
          ctx.strokeStyle = colors.fg;
          ctx.lineWidth = 1;
          ctx.strokeRect(xa + 0.5, top + 3.5, Math.max(0, xb - xa - 2), META_H - 7);
        }
        if (isNow) {
          ctx.fillStyle = colors.accent;
          ctx.fillRect(xa, top + 3, Math.max(0, xb - xa - 1), 2);
        }
        for (let m = i; m < j; m++) {
          const em = at(entries, m);
          if (m > i && at(em.state.counters, k) === 0) {
            ctx.fillStyle = colors.bg;
            ctx.fillRect(xAt(g, em.start) - 1, top + 3, 1, META_H - 6);
          }
        }
        if (xb - xa > 18) {
          ctx.fillStyle = colors.fg;
          ctx.fillText(ordinal(node), xa + 5, top + META_H / 2);
        }
        ctx.globalAlpha = 1;
        i = j;
      }
    }

    const top = g.atomTop;
    ctx.fillStyle = colors.line;
    ctx.fillRect(LABEL_W, top, g.width - LABEL_W, 1);
    ctx.fillStyle = colors.dim;
    ctx.fillText('pattern', 12, top + ATOM_HEAD / 2);
    piece.voices.forEach((v, r) => {
      ctx.fillStyle = VOICE_COLOR[v];
      ctx.globalAlpha = audible(r) ? 1 : 0.35;
      ctx.fillText(v.slice(0, 6), 12, top + ATOM_HEAD + r * g.voiceH + g.voiceH / 2);
    });
    ctx.globalAlpha = 1;
    for (const e of entries) {
      const atom = at(piece.atoms, e.state.atom);
      const steps = stepsFor(piece, e.state.atom);
      const n = atomSteps(atom);
      const xa = xAt(g, e.start);
      const w = e.duration * g.pxPerSec;
      if (xa + w < LABEL_W || xa > g.width) continue;
      const past = e.start + e.duration <= g.now;
      const isNow = e.start <= g.now && e.start + e.duration > g.now;
      ctx.save();
      ctx.beginPath();
      ctx.rect(LABEL_W, top, g.width - LABEL_W, g.atomH);
      ctx.clip();
      ctx.globalAlpha = past ? 0.5 : 1;
      ctx.fillStyle = colors.line;
      ctx.fillRect(xa, top, 1, g.atomH);
      ctx.fillStyle = isSelected(selection, 'atom', 0, e.state.atom) ? colors.fg : colors.dim;
      ctx.fillText(ordinal(e.state.atom), xa + 4, top + ATOM_HEAD / 2);
      const cw = w / n;
      for (let r = 0; r < steps.length; r++) {
        const row = at(steps, r);
        ctx.fillStyle = VOICE_COLOR[at(piece.voices, r)];
        const shown = (past ? 0.5 : 1) * (audible(r) ? 1 : 0.25);
        for (let s = 0; s < n; s++) {
          const v = row[s] ?? 0;
          if (v === 0) continue;
          ctx.globalAlpha = shown * (STRENGTH_ALPHA[v] ?? 1);
          ctx.fillRect(
            xa + s * cw + 1,
            top + ATOM_HEAD + r * g.voiceH + 1,
            Math.max(1, cw - 2),
            g.voiceH - 2,
          );
        }
      }
      if (isNow) {
        const s = Math.min(n - 1, Math.floor(((g.now - e.start) / e.duration) * n));
        ctx.fillStyle = colors.accent;
        ctx.globalAlpha = 0.18;
        ctx.fillRect(xa + s * cw, top + ATOM_HEAD, cw, g.atomH - ATOM_HEAD);
        ctx.globalAlpha = 1;
      }
      ctx.restore();
    }

    ctx.fillStyle = colors.accent;
    ctx.fillRect(Math.round(g.x0), 0, 1, g.height);
  }

  function hit(x: number, y: number): Selection | undefined {
    const g = geometry();
    const t = g.now + (x - g.x0) / g.pxPerSec;
    const e =
      x < LABEL_W
        ? player.current()
        : visible(g).find((en) => en.start <= t && en.start + en.duration > t);
    if (!e) return undefined;
    if (y >= g.atomTop) return { kind: 'atom', atom: e.state.atom };
    const level = g.laneTop.findIndex((top) => y >= top && y < top + META_H);
    return level < 0 ? undefined : { kind: 'node', level, node: at(e.state.nodes, level) };
  }

  /** Blocks move while playing, so a click picks what was there when it went down. */
  let pressed: Selection | undefined;
  canvas.addEventListener('pointerdown', (ev) => {
    const r = canvas.getBoundingClientRect();
    pressed = hit(ev.clientX - r.left, ev.clientY - r.top);
  });
  canvas.addEventListener('click', () => {
    if (pressed) store.select(pressed);
    pressed = undefined;
  });

  new ResizeObserver(() => draw()).observe(root);

  return { el: root, draw };
}
