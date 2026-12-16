import type { Hold, Piece, VoiceName, WalkState } from '../engine';
import { at, conform, initialState, settle } from '../engine';
import { scheduleHit } from './hit';
import { loadKit, type Sample } from './kit';
import { type Entry, entryFor, entryHits, nextEntry } from './timeline';

const LOOKAHEAD = 0.15;
const TICK_MS = 25;
const START_DELAY = 0.05;
const FADE = 0.01;
const MASTER_GAIN = 0.9;

export interface Mix {
  muted: readonly boolean[];
  solo: number | null;
}

/**
 * Lookahead scheduler. Hits reach the audio clock only once they fall inside the
 * horizon, so stopping can cancel them and edits are heard within the current atom.
 */
export class Player {
  ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private voiceGains: GainNode[] = [];
  private samples = new Map<VoiceName, Sample>();
  private sounding = new Set<AudioBufferSourceNode>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private piece: Piece;
  private mix: Mix = { muted: [], solo: null };
  hold: Hold | null = null;
  /** Next entry to begin. */
  head: Entry;
  /** Entries already begun, oldest first, trimmed as they fall off the visible past. */
  played: Entry[] = [];
  playing = false;
  private starting = false;
  /** Bumped by every start and stop, so a start that was waiting on samples can tell it is stale. */
  private run = 0;
  private load: Promise<void> | null = null;
  private pausedAt = 0;
  /** Hits before this time are already on the audio clock. */
  private scheduledTo = 0;
  onChange: (() => void) | null = null;
  onError: (() => void) | null = null;
  loading = false;

  constructor(piece: Piece) {
    this.piece = piece;
    this.head = entryFor(piece, initialState(piece), 0);
  }

  now(): number {
    if (!this.playing || !this.ctx) return this.pausedAt;
    return this.ctx.currentTime;
  }

  /** Track the live piece: future entries re-derive from `head` automatically. */
  setPiece(piece: Piece): void {
    const prev = this.piece;
    const shapeChanged =
      piece.atoms.length !== prev.atoms.length ||
      piece.levels.length !== prev.levels.length ||
      piece.levels.some((lv, k) => lv.nodes.length !== prev.levels[k]?.nodes.length);
    const voicesChanged = piece.voices.join() !== prev.voices.join();
    const kitChanged = piece.kit !== prev.kit;
    this.piece = piece;
    if (piece.bpm !== prev.bpm) this.retime(prev.bpm / piece.bpm);
    if (shapeChanged)
      this.played = this.played.map((e) => ({ ...e, state: conform(piece, e.state) }));
    const state: WalkState = shapeChanged ? conform(piece, this.head.state) : this.head.state;
    this.head = entryFor(piece, state, this.head.start);
    if (this.ctx && (voicesChanged || kitChanged)) void this.loadSamples();
    if (voicesChanged) this.ensureVoiceGains();
  }

  /** Loop one atom or node from the next entry on, or let the walk continue with null. */
  setHold(hold: Hold | null): void {
    this.hold = hold;
    this.head = entryFor(this.piece, settle(this.head.state, hold), this.head.start);
  }

  /** The entry under the playhead. */
  current(): Entry {
    const now = this.now();
    return this.played.findLast((e) => e.start <= now && e.start + e.duration > now) ?? this.head;
  }

  setMix(mix: Mix): void {
    this.mix = mix;
    this.applyMix();
  }

  async start(): Promise<void> {
    if (this.playing || this.starting) return;
    const run = ++this.run;
    this.starting = true;
    try {
      const { ctx, master } = this.ensureContext();
      if (ctx.state === 'suspended') await ctx.resume();
      if (this.samples.size === 0 && run === this.run) await this.loadSamples();
      if (run !== this.run) return;
      this.starting = false;
      if (this.samples.size === 0) return;
      master.gain.cancelScheduledValues(0);
      master.gain.setValueAtTime(MASTER_GAIN, ctx.currentTime);
      this.shift(ctx.currentTime + START_DELAY - this.pausedAt);
      this.playing = true;
      this.tick();
      this.timer = setInterval(() => this.tick(), TICK_MS);
    } finally {
      if (run === this.run) this.starting = false;
      this.onChange?.();
    }
  }

  stop(): void {
    this.run++;
    this.starting = false;
    if (this.playing && this.ctx) {
      if (this.timer) clearInterval(this.timer);
      this.timer = null;
      this.playing = false;
      this.pausedAt = this.ctx.currentTime;
      this.silence();
      this.master?.gain.setValueAtTime(MASTER_GAIN, this.pausedAt);
      this.master?.gain.linearRampToValueAtTime(0, this.pausedAt + FADE);
      const open = this.played.findIndex((e) => e.start > this.pausedAt);
      if (open >= 0) {
        this.head = entryFor(this.piece, at(this.played, open).state, at(this.played, open).start);
        this.played.length = open;
      }
    }
    this.onChange?.();
  }

  toggle(): Promise<void> {
    if (this.playing || this.starting) {
      this.stop();
      return Promise.resolve();
    }
    return this.start();
  }

  /** Restart the sequence from t = 0 with the current piece, keeping the clock position. */
  rewind(): void {
    this.silence();
    const start = this.playing ? (this.ctx?.currentTime ?? 0) + START_DELAY : this.pausedAt;
    this.head = entryFor(this.piece, settle(initialState(this.piece), this.hold), start);
    this.played = [];
    this.scheduledTo = start;
    this.onChange?.();
  }

  sampleFor(voice: VoiceName): Sample | undefined {
    return this.samples.get(voice);
  }

  /** Settles once the newest load does, even when a later kit or voice change overtakes this one. */
  loadSamples(): Promise<void> {
    const { ctx } = this;
    if (!ctx) return Promise.resolve();
    const { kit, voices } = this.piece;
    this.loading = true;
    this.onChange?.();
    const load: Promise<void> = loadKit(ctx, kit, voices)
      .then(
        (samples) => {
          if (load === this.load) this.samples = samples;
        },
        () => {
          if (load === this.load) this.onError?.();
        },
      )
      .then(() => {
        if (load !== this.load) return this.load ?? undefined;
        this.loading = false;
        this.onChange?.();
        return undefined;
      });
    this.load = load;
    return load;
  }

  private ensureContext(): { ctx: AudioContext; master: GainNode } {
    if (!this.ctx || !this.master) {
      this.ctx = new AudioContext({ latencyHint: 'interactive' });
      this.master = this.ctx.createGain();
      this.master.connect(this.ctx.destination);
      this.ensureVoiceGains();
    }
    return { ctx: this.ctx, master: this.master };
  }

  /** Cut everything sounding or queued, leaving a few milliseconds for the fade. */
  private silence(): void {
    if (!this.ctx) return;
    const end = this.ctx.currentTime + FADE;
    for (const src of this.sounding) src.stop(end);
    this.sounding.clear();
  }

  /** Move the sequence along the audio clock; hits from the paused position on are due again. */
  private shift(offset: number): void {
    this.scheduledTo = this.pausedAt + offset;
    this.head = { ...this.head, start: this.head.start + offset };
    this.played = this.played.map((e) => ({ ...e, start: e.start + offset }));
  }

  /** Stretch the sequence around the current position when the tempo changes. */
  private retime(ratio: number): void {
    const now = this.now();
    const scale = (t: number) => now + (t - now) * ratio;
    this.scheduledTo = scale(this.scheduledTo);
    this.head = { ...this.head, start: scale(this.head.start) };
    this.played = this.played.map((e) => ({
      ...e,
      start: scale(e.start),
      duration: e.duration * ratio,
    }));
  }

  private ensureVoiceGains(): void {
    if (!this.ctx || !this.master) return;
    while (this.voiceGains.length < this.piece.voices.length) {
      const g = this.ctx.createGain();
      g.connect(this.master);
      this.voiceGains.push(g);
    }
    this.applyMix();
  }

  private applyMix(): void {
    this.voiceGains.forEach((g, v) => {
      const off = this.mix.muted[v] || (this.mix.solo !== null && this.mix.solo !== v);
      g.gain.value = off ? 0 : 1;
    });
  }

  private tick(): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const horizon = now + LOOKAHEAD;
    let begun = false;
    while (this.head.start < horizon) {
      this.played.push(this.head);
      this.head = nextEntry(this.piece, this.head, this.hold);
      begun = true;
    }
    for (const e of this.played) {
      if (e.start + e.duration > this.scheduledTo) this.schedule(e, this.scheduledTo, horizon);
    }
    this.scheduledTo = Math.max(this.scheduledTo, horizon);
    const keepFrom = now - 60;
    while (
      this.played.length > 0 &&
      (this.played[0]?.start ?? 0) + (this.played[0]?.duration ?? 0) < keepFrom
    ) {
      this.played.shift();
    }
    if (begun) this.onChange?.();
  }

  private schedule(e: Entry, from: number, to: number): void {
    if (!this.ctx) return;
    const until = Math.min(to, e.start + e.duration);
    for (const h of entryHits(this.piece, e)) {
      if (h.time < from || h.time >= until) continue;
      const voice = this.piece.voices[h.voice];
      const sample = voice ? this.samples.get(voice) : undefined;
      const dest = this.voiceGains[h.voice];
      if (!sample || !dest) continue;
      const src = scheduleHit(this.ctx, dest, sample, h.time, h.strength);
      this.sounding.add(src);
      src.addEventListener('ended', () => this.sounding.delete(src));
    }
  }
}
