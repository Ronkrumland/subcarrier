import { trainInterval } from './channels';
import { EventClock } from './eventClock';
import type { ChannelParams, TrainLocale } from './types';

// Representative fundamentals in Hz. North American bells sound together.
const pitches = {
  us: [311, 370, 415, 494, 622],
  ca: [261, 311, 440, 470, 512],
  eu: [660, 370],
};

export class TrainHorns {
  private clock: EventClock;
  private locale: TrainLocale = 'us';
  private wave: PeriodicWave;
  private air: BiquadFilterNode;
  private direct: GainNode;
  private reflections: GainNode;
  private active?: GainNode;

  constructor(private ctx: AudioContext, output: AudioNode) {
    this.clock = new EventClock(ctx, output, start => this.call(start));
    const harmonics = new Float32Array([0, 1, 0.72, 0.55, 0.28, 0.36, 0.18, 0.12, 0.08, 0.06]);
    this.wave = ctx.createPeriodicWave(new Float32Array(harmonics.length), harmonics);
    this.air = ctx.createBiquadFilter();
    this.air.type = 'lowpass';
    this.air.Q.value = -3;
    this.direct = ctx.createGain();
    this.air.connect(this.direct).connect(output);

    this.reflections = ctx.createGain();
    this.air.connect(this.reflections);
    for (const [seconds, pan, level] of [[0.24, -0.6, 1], [0.49, 0.7, 0.6], [0.81, -0.2, 0.32]]) {
      const delay = ctx.createDelay();
      delay.delayTime.value = seconds;
      const echo = ctx.createGain();
      echo.gain.value = level;
      const stereo = ctx.createStereoPanner();
      stereo.pan.value = pan;
      this.reflections.connect(delay).connect(echo).connect(stereo).connect(output);
    }
  }

  update(params: ChannelParams): void {
    const locale = params.trainLocale ?? 'us';
    const enabled = !params.muted && params.gain > 0;
    if (!enabled || locale !== this.locale) this.stop();
    this.locale = locale;
    const distance = params.trainDistance ?? 0.7;
    const now = this.ctx.currentTime;
    this.air.frequency.setTargetAtTime(6200 * Math.pow(0.13, distance), now, 0.06);
    this.direct.gain.setTargetAtTime(1 - 0.76 * distance, now, 0.06);
    this.reflections.gain.setTargetAtTime(0.06 + 0.07 * distance, now, 0.06);
    this.clock.update(enabled, trainInterval(params.trainRate ?? 0.5));
  }

  stop(): void {
    this.clock.stop();
    this.active?.gain.setTargetAtTime(0, this.ctx.currentTime, 0.025);
    this.active = undefined;
  }

  private call(start: number): void {
    const bus = this.ctx.createGain();
    bus.connect(this.air);
    this.active = bus;
    const notes = pitches[this.locale];
    const european = this.locale === 'eu';
    const tempo = 0.88 + Math.random() * 0.24;
    const durations = european ? [0.85, 1.3] : [1.45, 1.3, 0.42, 1.85];
    const drift = Math.random() * 10 - 5;
    const level = (0.14 + Math.random() * 0.035) / Math.sqrt(european ? 1 : notes.length);

    // Keep each bell's tuning through the phrase, with a slight pressure sag on release.
    const tuning = notes.map(() => drift + Math.random() * 7 - 3.5);
    let time = start + 0.03;
    durations.forEach((duration, index) => {
      const end = time + duration * tempo;
      notes.forEach((hz, bell) => {
        if (european && index !== bell) return;
        const onset = time + Math.random() * 0.045;
        const osc = this.ctx.createOscillator();
        osc.setPeriodicWave(this.wave);
        osc.frequency.value = hz;
        const cents = tuning[bell] - index * 3;
        osc.detune.setValueAtTime(cents - 32, onset);
        osc.detune.linearRampToValueAtTime(cents, onset + 0.09);
        osc.detune.linearRampToValueAtTime(cents - 5, end);
        osc.detune.linearRampToValueAtTime(cents - 55, end + 0.18);
        const env = this.ctx.createGain();
        env.gain.setValueAtTime(0, onset);
        env.gain.linearRampToValueAtTime(level, onset + 0.1);
        env.gain.linearRampToValueAtTime(level * 0.86, end);
        env.gain.setTargetAtTime(0, end, 0.045);
        osc.connect(env).connect(bus);
        osc.start(onset);
        osc.stop(end + 0.4);
      });
      time = end + (european ? 0.12 : 0.48) * tempo;
    });
  }
}
