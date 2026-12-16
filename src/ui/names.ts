import type { VoiceName } from '../engine';
import type { Selection } from '../store';

/** People count from one; the engine counts from zero. */
export const ordinal = (index: number) => String(index + 1);

export const ordinals = (n: number) => Array.from({ length: n }, (_, i) => ordinal(i));

export const levelName = (level: number) => `L${ordinal(level)}`;

export function selectionName(sel: Selection): string {
  if (sel.kind === 'root') return 'root';
  if (sel.kind === 'atom') return `pattern ${ordinal(sel.atom)}`;
  return `${levelName(sel.level)} matrix ${ordinal(sel.node)}`;
}

export const VOICE_COLOR: Record<VoiceName, string> = {
  kick: '#ff7a59',
  snare: '#f2c14e',
  hat: '#5cc8d7',
  perc: '#b79cf2',
  openhat: '#6fa8ff',
  rim: '#e58ac0',
  clap: '#f59a3d',
  tom: '#7fcf7a',
  ride: '#9fb8c9',
  shaker: '#c9d36a',
};

/** Opacity of a step by strength, shared by the timeline and the step grid. */
export const STRENGTH_ALPHA = [0, 0.32, 0.66, 1] as const;

export const STRENGTHS = ['rest', 'ghost', 'hit', 'accent'] as const;
