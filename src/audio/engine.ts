import { ChannelStrip } from './channelStrip';
import { normalizedToMasterFreq } from './channels';
import { IOSBackgroundAudio } from './iosKeepAlive';
import { createAmbientImpulseResponse } from './reverb';
import type { ChannelDefinition, ChannelParams, MasterParams, MixerState } from './types';

export type EngineStateListener = (isPlaying: boolean) => void;

export class SubcarrierEngine {
  private ctx: AudioContext | null = null;
  private masterFilter: BiquadFilterNode | null = null;
  private limiter: DynamicsCompressorNode | null = null;
  private masterGain: GainNode | null = null;
  private analyser: AnalyserNode | null = null;
  private reverbConvolver: ConvolverNode | null = null;
  private reverbReturn: GainNode | null = null;
  private masterBus: GainNode | null = null;

  private strips = new Map<string, ChannelStrip>();
  private sampleBuffers = new Map<string, AudioBuffer>();
  private channelDefs: ChannelDefinition[] = [];
  private state: MixerState;
  private useWorklet = false;
  private playing = false;
  private listeners = new Set<EngineStateListener>();
  private iosAudio: IOSBackgroundAudio;
  private fadeTimeout: number | null = null;

  constructor(initialDefs: ChannelDefinition[], initialState: MixerState) {
    this.channelDefs = [...initialDefs];
    this.state = {
      master: { ...initialState.master },
      channels: Object.fromEntries(
        Object.entries(initialState.channels).map(([k, v]) => [k, { ...v }])
      ),
    };

    this.iosAudio = new IOSBackgroundAudio({
      onPlay: () => {
        void this.play();
      },
      onPause: () => {
        void this.pause();
      },
    });
  }

  public onStateChange(listener: EngineStateListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emitState(): void {
    for (const fn of this.listeners) fn(this.playing);
  }

  public isPlaying(): boolean {
    return this.playing;
  }

  public getAnalyser(): AnalyserNode | null {
    return this.analyser;
  }

  public updateMediaTitle(title: string): void {
    this.iosAudio.updateMetadata(title);
  }

  private async initContext(): Promise<AudioContext> {
    if (this.ctx) return this.ctx;

    const AudioCtx =
      window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AudioCtx({ latencyHint: 'playback' });
    this.ctx = ctx;

    // Load AudioWorklet if supported
    if (ctx.audioWorklet) {
      try {
        await ctx.audioWorklet.addModule('./noise-processor.js');
        this.useWorklet = true;
      } catch {
        this.useWorklet = false;
      }
    }

    // Master chain: masterBus -> masterFilter -> limiter -> masterGain -> analyser -> destination
    this.masterBus = ctx.createGain();
    this.masterBus.gain.value = 1.0;

    this.masterFilter = ctx.createBiquadFilter();
    this.masterFilter.type = 'lowpass';
    this.masterFilter.Q.value = 0.707;
    this.masterFilter.frequency.value = normalizedToMasterFreq(this.state.master.filter);

    this.limiter = ctx.createDynamicsCompressor();
    this.limiter.threshold.value = -3;
    this.limiter.knee.value = 12;
    this.limiter.ratio.value = 8;
    this.limiter.attack.value = 0.005;
    this.limiter.release.value = 0.15;

    this.masterGain = ctx.createGain();
    this.masterGain.gain.value = 0; // Ramp in on play

    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 1024;
    this.analyser.smoothingTimeConstant = 0.82;

    // Shared procedural reverb bus
    this.reverbConvolver = ctx.createConvolver();
    this.reverbConvolver.buffer = createAmbientImpulseResponse(ctx, 2.8, 2.6);
    this.reverbReturn = ctx.createGain();
    this.reverbReturn.gain.value = 0.65;

    this.reverbConvolver.connect(this.reverbReturn);
    this.reverbReturn.connect(this.masterBus);

    this.masterBus.connect(this.masterFilter);
    this.masterFilter.connect(this.limiter);
    this.limiter.connect(this.masterGain);
    this.masterGain.connect(this.analyser);
    this.analyser.connect(ctx.destination);

    // Build all registered strips
    for (const def of this.channelDefs) {
      this.mountStrip(def);
    }

    // Recover from iOS audio interruptions (calls, Siri, route changes)
    ctx.addEventListener('statechange', () => {
      if (this.playing && (ctx.state === 'suspended' || (ctx.state as string) === 'interrupted')) {
        void ctx.resume().catch(() => {});
      }
    });

    return ctx;
  }

  private mountStrip(def: ChannelDefinition): void {
    if (!this.ctx || !this.masterBus || !this.reverbConvolver) return;
    if (this.strips.has(def.id)) return;

    const sampleBuf = def.sampleId ? this.sampleBuffers.get(def.sampleId) : undefined;
    if (def.kind === 'sample' && !sampleBuf) return;

    const strip = new ChannelStrip(
      this.ctx,
      def,
      this.masterBus,
      this.reverbConvolver,
      this.useWorklet,
      sampleBuf
    );
    const params = this.state.channels[def.id] ?? def.defaults;
    strip.applyParams(params, true);
    this.strips.set(def.id, strip);
  }

  public async registerSampleChannel(def: ChannelDefinition, arrayBuffer: ArrayBuffer): Promise<void> {
    const ctx = await this.initContext();
    const decoded = await ctx.decodeAudioData(arrayBuffer.slice(0));
    if (def.sampleId) {
      this.sampleBuffers.set(def.sampleId, decoded);
    }
    if (!this.channelDefs.some((c) => c.id === def.id)) {
      this.channelDefs.push(def);
    }
    if (!this.state.channels[def.id]) {
      this.state.channels[def.id] = { ...def.defaults };
    }
    this.mountStrip(def);
  }

  public removeSampleChannel(channelId: string, sampleId?: string): void {
    const strip = this.strips.get(channelId);
    if (strip) {
      strip.dispose();
      this.strips.delete(channelId);
    }
    if (sampleId) {
      this.sampleBuffers.delete(sampleId);
    }
    this.channelDefs = this.channelDefs.filter((c) => c.id !== channelId);
    delete this.state.channels[channelId];
  }

  public async play(): Promise<void> {
    this.cancelFade();
    const ctx = await this.initContext();
    if (ctx.state !== 'running') {
      await ctx.resume();
    }
    await this.iosAudio.start();

    if (this.masterGain) {
      const now = ctx.currentTime;
      const target = this.state.master.gain * this.state.master.gain;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setTargetAtTime(target, now, 0.08);
    }

    this.playing = true;
    this.emitState();
  }

  public async pause(): Promise<void> {
    this.cancelFade();
    this.playing = false;
    this.emitState();

    if (this.ctx && this.masterGain) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setTargetAtTime(0, now, 0.05);

      const ctx = this.ctx;
      window.setTimeout(() => {
        if (!this.playing && ctx.state === 'running') {
          void ctx.suspend().catch(() => {});
        }
      }, 220);
    }
    this.iosAudio.stop();
  }

  public async togglePlay(): Promise<void> {
    if (this.playing) {
      await this.pause();
    } else {
      await this.play();
    }
  }

  public fadeOutAndStop(fadeSeconds = 8): void {
    if (!this.playing || !this.ctx || !this.masterGain) return;
    this.cancelFade();

    const now = this.ctx.currentTime;
    const current = Math.max(0.0001, this.masterGain.gain.value);
    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.setValueAtTime(current, now);
    this.masterGain.gain.exponentialRampToValueAtTime(0.0001, now + fadeSeconds);

    this.fadeTimeout = window.setTimeout(() => {
      this.fadeTimeout = null;
      void this.pause();
    }, fadeSeconds * 1000 + 120);
  }

  private cancelFade(): void {
    if (this.fadeTimeout !== null) {
      window.clearTimeout(this.fadeTimeout);
      this.fadeTimeout = null;
    }
  }

  public setMaster(master: MasterParams): void {
    this.state.master = { ...master };
    if (!this.ctx || !this.masterFilter || !this.masterGain) return;
    const now = this.ctx.currentTime;
    this.masterFilter.frequency.setTargetAtTime(normalizedToMasterFreq(master.filter), now, 0.045);
    if (this.playing) {
      this.masterGain.gain.setTargetAtTime(master.gain * master.gain, now, 0.045);
    }
  }

  public setChannel(channelId: string, params: ChannelParams): void {
    this.state.channels[channelId] = { ...params };
    const strip = this.strips.get(channelId);
    if (strip) {
      strip.applyParams(params);
    }
  }

  public applyMixerState(next: MixerState): void {
    this.setMaster(next.master);
    for (const [id, params] of Object.entries(next.channels)) {
      this.setChannel(id, params);
    }
  }
}
