import { createFallbackNoiseBuffer, makeSeamlessLoopBuffer, type NoiseWorkletMode } from './fallbackNoise';
import { normalizedToChannelFreq, normalizedToLfoRate } from './channels';
import { TrainHorns } from './trainHorns';
import { Thunder } from './thunder';
import type { ChannelDefinition, ChannelParams } from './types';

export class ChannelStrip {
  public readonly def: ChannelDefinition;
  private readonly ctx: AudioContext;
  private readonly toneFilter: BiquadFilterNode;
  private readonly lfoGainNode: GainNode;
  private readonly lfoOsc: OscillatorNode;
  private readonly lfoAmpDepth: GainNode;
  private readonly lfoFilterDepth: GainNode;
  private readonly lfoReverbDepth: GainNode;
  private readonly lfoAnalyser: AnalyserNode;
  private readonly lfoSampleBuf = new Float32Array(32);
  private readonly channelGain: GainNode;
  private readonly reverbSend: GainNode;
  private readonly sourceNodes: AudioNode[] = [];
  private readonly stoppableNodes: Array<{ stop: () => void }> = [];
  private eventVoice?: Thunder | TrainHorns;
  private disposed = false;

  constructor(
    ctx: AudioContext,
    def: ChannelDefinition,
    masterInput: AudioNode,
    reverbInput: AudioNode,
    useWorklet: boolean,
    sampleBuffer?: AudioBuffer
  ) {
    this.ctx = ctx;
    this.def = def;

    // Shared processing chain
    this.toneFilter = ctx.createBiquadFilter();
    this.toneFilter.type = 'lowpass';
    this.toneFilter.Q.value = 0.707;

    this.lfoGainNode = ctx.createGain();
    this.lfoGainNode.gain.value = 1.0;

    this.channelGain = ctx.createGain();
    this.channelGain.gain.value = 0;

    this.reverbSend = ctx.createGain();
    this.reverbSend.gain.value = 0;

    // Channel LFO modulating selected destination(s) smoothly
    this.lfoOsc = ctx.createOscillator();
    this.lfoOsc.type = 'sine';
    this.lfoOsc.frequency.value = normalizedToLfoRate(def.defaults.lfoRate);

    this.lfoAnalyser = ctx.createAnalyser();
    this.lfoAnalyser.fftSize = 32;

    this.lfoAmpDepth = ctx.createGain();
    this.lfoAmpDepth.gain.value = 0;

    this.lfoFilterDepth = ctx.createGain();
    this.lfoFilterDepth.gain.value = 0;

    this.lfoReverbDepth = ctx.createGain();
    this.lfoReverbDepth.gain.value = 0;

    this.lfoOsc.connect(this.lfoAnalyser);
    this.lfoOsc.connect(this.lfoAmpDepth);
    this.lfoAmpDepth.connect(this.lfoGainNode.gain);

    this.lfoOsc.connect(this.lfoFilterDepth);
    this.lfoFilterDepth.connect(this.toneFilter.frequency);

    this.lfoOsc.connect(this.lfoReverbDepth);
    this.lfoReverbDepth.connect(this.reverbSend.gain);
    this.lfoOsc.start();
    this.stoppableNodes.push(this.lfoOsc);

    // Wire chain
    this.toneFilter.connect(this.lfoGainNode);
    this.lfoGainNode.connect(this.channelGain);
    this.channelGain.connect(masterInput);
    this.channelGain.connect(this.reverbSend);
    this.reverbSend.connect(reverbInput);

    // Build source voice
    if (def.kind === 'sample' && sampleBuffer) {
      this.buildSampleSource(sampleBuffer);
    } else {
      this.buildProceduralSource(def.mode ?? 'pink', useWorklet);
    }

    this.applyParams(def.defaults, true);
  }

  private createNoiseSource(mode: NoiseWorkletMode, useWorklet: boolean): AudioNode {
    if (useWorklet) {
      try {
        const worklet = new AudioWorkletNode(this.ctx, 'subcarrier-noise', {
          numberOfInputs: 0,
          numberOfOutputs: 1,
          outputChannelCount: [2],
          processorOptions: { mode },
        });
        this.sourceNodes.push(worklet);
        return worklet;
      } catch {
        // Fall through to buffer fallback
      }
    }

    const buffer = createFallbackNoiseBuffer(this.ctx, mode, 8);
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    src.start(0, Math.random() * 4);
    this.sourceNodes.push(src);
    this.stoppableNodes.push(src);
    return src;
  }

  private buildSampleSource(rawBuffer: AudioBuffer): void {
    const loopBuffer = makeSeamlessLoopBuffer(this.ctx, rawBuffer);
    const src = this.ctx.createBufferSource();
    src.buffer = loopBuffer;
    src.loop = true;
    src.start();
    src.connect(this.toneFilter);
    this.sourceNodes.push(src);
    this.stoppableNodes.push(src);
  }

  private buildProceduralSource(mode: NonNullable<ChannelDefinition['mode']>, useWorklet: boolean): void {
    if (mode === 'white' || mode === 'pink' || mode === 'brown' || mode === 'rain') {
      const noise = this.createNoiseSource(mode, useWorklet);
      noise.connect(this.toneFilter);
      return;
    }

    if (mode === 'thunder' || mode === 'train') {
      const Voice = mode === 'train' ? TrainHorns : Thunder;
      this.eventVoice = new Voice(this.ctx, this.toneFilter);
      return;
    }

    if (mode === 'wind') {
      const noise = this.createNoiseSource('pink', useWorklet);
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 480;
      bp.Q.value = 2.1;

      // Internal slow wind gust modulator
      const gustOsc = this.ctx.createOscillator();
      gustOsc.type = 'sine';
      gustOsc.frequency.value = 0.055;
      const gustGain = this.ctx.createGain();
      gustGain.gain.value = 220;
      gustOsc.connect(gustGain);
      gustGain.connect(bp.frequency);
      gustOsc.start();
      this.stoppableNodes.push(gustOsc);

      const boost = this.ctx.createGain();
      boost.gain.value = 1.65;

      noise.connect(bp);
      bp.connect(boost);
      boost.connect(this.toneFilter);
      this.sourceNodes.push(bp, gustGain, boost);
      return;
    }

    if (mode === 'fan') {
      const noise = this.createNoiseSource('brown', useWorklet);
      const fanLp = this.ctx.createBiquadFilter();
      fanLp.type = 'lowpass';
      fanLp.frequency.value = 420;
      noise.connect(fanLp);
      fanLp.connect(this.toneFilter);

      // Subtle turbine harmonics
      const osc1 = this.ctx.createOscillator();
      osc1.type = 'sine';
      osc1.frequency.value = 62;
      const g1 = this.ctx.createGain();
      g1.gain.value = 0.055;
      osc1.connect(g1);
      g1.connect(this.toneFilter);
      osc1.start();

      const osc2 = this.ctx.createOscillator();
      osc2.type = 'triangle';
      osc2.frequency.value = 124.2;
      const g2 = this.ctx.createGain();
      g2.gain.value = 0.022;
      osc2.connect(g2);
      g2.connect(this.toneFilter);
      osc2.start();

      this.stoppableNodes.push(osc1, osc2);
      this.sourceNodes.push(fanLp, g1, g2);
      return;
    }

    if (mode === 'sub') {
      const subLp = this.ctx.createBiquadFilter();
      subLp.type = 'lowpass';
      subLp.frequency.value = 280;
      subLp.connect(this.toneFilter);

      const freqs: Array<{ type: OscillatorType; hz: number; gain: number }> = [
        { type: 'sine', hz: 55.0, gain: 0.14 },
        { type: 'sine', hz: 55.35, gain: 0.12 },
        { type: 'triangle', hz: 110.0, gain: 0.045 },
      ];

      for (const f of freqs) {
        const osc = this.ctx.createOscillator();
        osc.type = f.type;
        osc.frequency.value = f.hz;
        const g = this.ctx.createGain();
        g.gain.value = f.gain;
        osc.connect(g);
        g.connect(subLp);
        osc.start();
        this.stoppableNodes.push(osc);
        this.sourceNodes.push(g);
      }
      this.sourceNodes.push(subLp);
      return;
    }

    if (mode === 'carrier') {
      const staticNoise = this.createNoiseSource('static', useWorklet);
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 1450;
      bp.Q.value = 0.65;
      staticNoise.connect(bp);
      bp.connect(this.toneFilter);

      // Subtle warm subcarrier harmonics
      const c1 = this.ctx.createOscillator();
      c1.type = 'sine';
      c1.frequency.value = 174;
      const cg1 = this.ctx.createGain();
      cg1.gain.value = 0.032;
      c1.connect(cg1);
      cg1.connect(this.toneFilter);
      c1.start();

      const c2 = this.ctx.createOscillator();
      c2.type = 'sine';
      c2.frequency.value = 261.63;
      const cg2 = this.ctx.createGain();
      cg2.gain.value = 0.016;
      c2.connect(cg2);
      cg2.connect(this.toneFilter);
      c2.start();

      this.stoppableNodes.push(c1, c2);
      this.sourceNodes.push(bp, cg1, cg2);
    }
  }

  /** Returns the current real-time LFO oscillator sample in [-1, 1]. */
  public getLfoValue(): number {
    if (this.disposed) return 0;
    this.lfoAnalyser.getFloatTimeDomainData(this.lfoSampleBuf);
    const val = this.lfoSampleBuf[this.lfoSampleBuf.length - 1];
    return Number.isFinite(val) ? val : 0;
  }

  public applyParams(next: ChannelParams, immediate = false): void {
    if (this.disposed) return;

    const now = this.ctx.currentTime;
    const tau = immediate ? 0.005 : 0.045;

    // Quadratic gain curve for musical fader control
    const targetGain = next.muted ? 0 : next.gain * next.gain;
    this.eventVoice?.update(next);
    this.channelGain.gain.setTargetAtTime(targetGain, now, tau);

    // Clamp cutoff safely below Nyquist
    const maxSafeFreq = this.ctx.sampleRate * 0.45;
    const cutoff = Math.min(maxSafeFreq, normalizedToChannelFreq(next.filter));
    this.toneFilter.frequency.setTargetAtTime(cutoff, now, tau);

    // Reverb send base level
    const reverb = Math.max(0, Math.min(1, next.reverb));
    const baseReverbGain = reverb * 0.85;
    this.reverbSend.gain.setTargetAtTime(baseReverbGain, now, tau);

    // LFO speed & destination routing
    const lfo = Math.max(0, Math.min(1, next.lfo));
    const rateHz = normalizedToLfoRate(next.lfoRate ?? 0.25);
    this.lfoOsc.frequency.setTargetAtTime(rateHz, now, tau);

    const target = next.lfoTarget ?? 'both';
    const ampDepth = target === 'volume' ? lfo * 0.45 : target === 'both' ? lfo * 0.35 : 0;

    // Keep filter modulation symmetric within [40 Hz, maxSafeFreq]
    const maxFilterSwing = Math.max(0, Math.min(cutoff - 40, maxSafeFreq - cutoff));
    const desiredFilterDepth =
      target === 'filter' ? lfo * cutoff * 0.42 : target === 'both' ? lfo * cutoff * 0.28 : 0;
    const filterDepth = Math.min(desiredFilterDepth, maxFilterSwing);

    // Keep reverb modulation >= 0 so reverbSend.gain never phase-inverts
    const reverbDepth = target === 'reverb' ? Math.min(baseReverbGain, lfo * baseReverbGain) : 0;

    this.lfoAmpDepth.gain.setTargetAtTime(ampDepth, now, tau);
    this.lfoFilterDepth.gain.setTargetAtTime(filterDepth, now, tau);
    this.lfoReverbDepth.gain.setTargetAtTime(reverbDepth, now, tau);
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.eventVoice?.stop();
    for (const node of this.stoppableNodes) {
      try {
        node.stop();
      } catch {
        // Ignore already-stopped nodes
      }
    }
    for (const node of this.sourceNodes) {
      try {
        node.disconnect();
      } catch {
        // Ignore
      }
    }
    this.toneFilter.disconnect();
    this.lfoGainNode.disconnect();
    this.lfoAnalyser.disconnect();
    this.lfoAmpDepth.disconnect();
    this.lfoFilterDepth.disconnect();
    this.lfoReverbDepth.disconnect();
    this.channelGain.disconnect();
    this.reverbSend.disconnect();
  }
}
