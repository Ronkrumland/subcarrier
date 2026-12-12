import { thunderInterval } from './channels';
import { createFallbackNoiseBuffer } from './fallbackNoise';
import type { ChannelParams } from './types';

function between(low: number, high: number): number {
  return low + Math.random() * (high - low);
}

export class Thunder {
  private noise?: AudioBuffer;
  private clock?: ConstantSourceNode;
  private closeChance = 0;
  private interval = 0;
  private lastStrike?: number;
  private jitter = 1;

  constructor(private ctx: AudioContext, private output: AudioNode) {}

  update(params: ChannelParams): void {
    if (params.muted || !params.gain) {
      this.stop();
      return;
    }

    this.closeChance = params.closeChance ?? 0.3;
    const interval = thunderInterval(params.thunderRate ?? 0.5);
    if (!this.clock) {
      this.schedule(this.ctx.currentTime + 0.45);
    } else if (this.lastStrike !== undefined && interval !== this.interval) {
      // Replace the pending stop time without restarting the wait on every drag.
      this.clock.stop(Math.max(this.ctx.currentTime, this.lastStrike + interval * this.jitter));
    }
    this.interval = interval;
  }

  stop(): void {
    if (!this.clock) return;
    this.clock.onended = null;
    this.clock.stop();
    this.clock.disconnect();
    this.clock = undefined;
    this.lastStrike = undefined;
  }

  private schedule(time: number): void {
    // A silent audio clock pauses with playback and avoids background timer throttling.
    const clock = this.ctx.createConstantSource();
    clock.offset.value = 0;
    clock.connect(this.output);
    clock.onended = () => {
      clock.disconnect();
      if (this.clock !== clock) return;
      this.noise ??= createFallbackNoiseBuffer(this.ctx, 'brown', 4);
      this.lastStrike = this.ctx.currentTime;
      this.strike(this.lastStrike, Math.random() < this.closeChance);
      this.jitter = between(0.65, 1.35);
      this.schedule(this.lastStrike + this.interval * this.jitter);
    };
    this.clock = clock;
    clock.start();
    clock.stop(time);
  }

  private strike(start: number, close: boolean): void {
    const strength = between(0.8, 1.2);
    if (close) {
      // A short, bright double crack ahead of the deeper pressure wave.
      this.burst(start, 0.004, between(0.25, 0.6), between(2800, 6000), 2.1 * strength);
      this.burst(start + between(0.04, 0.16), 0.012, 0.7, between(700, 1800), strength);
    }

    const cutoff = close ? between(260, 500) : between(105, 200);
    const level = strength * (close ? 2.4 : 1.65);
    this.burst(start, close ? 0.06 : between(0.4, 1), between(3, 5), cutoff, level);

    // Stagger reflections so the tail rolls in uneven, increasingly muffled waves.
    let delay = 0;
    const count = Math.floor(between(3, 7));
    for (let i = 0; i < count; i++) {
      delay += between(0.25, 0.85);
      this.burst(start + delay, between(0.1, 0.6), between(2, 4),
        cutoff * 0.82 ** (i + 1), level * between(0.5, 0.9) * 0.8 ** i);
    }
  }

  private burst(start: number, attack: number, decay: number, hz: number, level: number): void {
    const source = this.ctx.createBufferSource();
    source.buffer = this.noise!;
    source.loop = true;
    source.playbackRate.value = between(0.75, 1.25);

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(hz, start);
    filter.frequency.exponentialRampToValueAtTime(55, start + attack + decay * 0.65);

    const envelope = this.ctx.createGain();
    envelope.gain.setValueAtTime(0, start);
    envelope.gain.linearRampToValueAtTime(level, start + attack);
    envelope.gain.exponentialRampToValueAtTime(0.0001, start + attack + decay);
    source.connect(filter).connect(envelope).connect(this.output);
    source.start(start, Math.random() * source.buffer.duration);
    source.stop(start + attack + decay);
  }
}
