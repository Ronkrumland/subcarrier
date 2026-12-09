export type NoiseWorkletMode = 'white' | 'pink' | 'brown' | 'rain' | 'static';

/**
 * Fallback stereo noise AudioBuffer generator when AudioWorklet is unavailable
 * (e.g. insecure HTTP context or older browsers). Uses overlap-add crossfading
 * at the loop boundary so playback is click-free.
 */
export function createFallbackNoiseBuffer(
  ctx: AudioContext,
  mode: NoiseWorkletMode,
  durationSeconds = 8
): AudioBuffer {
  const sampleRate = ctx.sampleRate;
  const fadeSamples = Math.floor(sampleRate * 0.5);
  const totalSamples = Math.floor(sampleRate * durationSeconds) + fadeSamples;
  const outSamples = Math.floor(sampleRate * durationSeconds);
  const buffer = ctx.createBuffer(2, outSamples, sampleRate);

  for (let ch = 0; ch < 2; ch++) {
    const raw = new Float32Array(totalSamples);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    let brown = 0;
    let rainEnv = 0;
    let rainDecay = 0.996;
    let staticEnv = 0;
    let lp = 0;

    for (let i = 0; i < totalSamples; i++) {
      const white = Math.random() * 2 - 1;
      let sample = 0;

      if (mode === 'white') {
        sample = white * 0.32;
      } else if (mode === 'pink') {
        b0 = 0.99886 * b0 + white * 0.0555179;
        b1 = 0.99332 * b1 + white * 0.0750759;
        b2 = 0.96900 * b2 + white * 0.1538520;
        b3 = 0.86650 * b3 + white * 0.3104856;
        b4 = 0.55000 * b4 + white * 0.5329522;
        b5 = -0.7616 * b5 - white * 0.0168980;
        sample = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11 * 0.55;
        b6 = white * 0.115926;
      } else if (mode === 'brown') {
        brown = Math.max(-1, Math.min(1, (brown + 0.02 * white) / 1.02));
        sample = brown * 2.4 * 0.45;
      } else if (mode === 'rain') {
        b0 = 0.99886 * b0 + white * 0.0555179;
        b1 = 0.99332 * b1 + white * 0.0750759;
        b2 = 0.96900 * b2 + white * 0.1538520;
        b3 = 0.86650 * b3 + white * 0.3104856;
        b4 = 0.55000 * b4 + white * 0.5329522;
        b5 = -0.7616 * b5 - white * 0.0168980;
        const bed = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11 * 0.42;
        b6 = white * 0.115926;

        if (Math.random() < 0.00055) {
          rainEnv = Math.min(1, rainEnv + 0.25 + Math.random() * 0.55);
          rainDecay = 0.992 + Math.random() * 0.0065;
        }
        rainEnv *= rainDecay;
        lp += 0.25 * (white - lp);
        sample = bed + (white - lp) * rainEnv * 0.55;
      } else {
        b0 = 0.99886 * b0 + white * 0.0555179;
        b1 = 0.99332 * b1 + white * 0.0750759;
        b2 = 0.96900 * b2 + white * 0.1538520;
        b3 = 0.86650 * b3 + white * 0.3104856;
        b4 = 0.55000 * b4 + white * 0.5329522;
        b5 = -0.7616 * b5 - white * 0.0168980;
        const floor = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11 * 0.28 + white * 0.08;
        b6 = white * 0.115926;

        if (Math.random() < 0.00018) {
          staticEnv = 0.35 + Math.random() * 0.65;
        }
        staticEnv *= 0.975;
        sample = floor + white * staticEnv * 0.7;
      }
      raw[i] = sample;
    }

    // Equal-power crossfade loop seam
    const out = buffer.getChannelData(ch);
    for (let i = 0; i < outSamples; i++) {
      if (i < fadeSamples) {
        const phase = i / fadeSamples;
        const fadeIn = Math.sin(phase * Math.PI * 0.5);
        const fadeOut = Math.cos(phase * Math.PI * 0.5);
        out[i] = raw[i] * fadeIn + raw[outSamples + i] * fadeOut;
      } else {
        out[i] = raw[i];
      }
    }
  }

  return buffer;
}

/**
 * Prepares any decoded user AudioBuffer for seamless click-free looping by
 * equal-power crossfading its tail into its head.
 */
export function makeSeamlessLoopBuffer(ctx: AudioContext, source: AudioBuffer): AudioBuffer {
  const maxFade = Math.floor(source.sampleRate * 0.6);
  const fadeSamples = Math.min(maxFade, Math.floor(source.length * 0.15));

  if (fadeSamples < 64 || source.length <= fadeSamples * 2) {
    return source;
  }

  const outLength = source.length - fadeSamples;
  const out = ctx.createBuffer(source.numberOfChannels, outLength, source.sampleRate);

  for (let ch = 0; ch < source.numberOfChannels; ch++) {
    const src = source.getChannelData(ch);
    const dst = out.getChannelData(ch);

    for (let i = 0; i < outLength; i++) {
      if (i < fadeSamples) {
        const phase = i / fadeSamples;
        const fadeIn = Math.sin(phase * Math.PI * 0.5);
        const fadeOut = Math.cos(phase * Math.PI * 0.5);
        dst[i] = src[i] * fadeIn + src[outLength + i] * fadeOut;
      } else {
        dst[i] = src[i];
      }
    }
  }

  return out;
}
