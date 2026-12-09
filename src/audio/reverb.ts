/**
 * Procedurally synthesizes a warm, dense stereo impulse response for ambient reverb.
 * Zero external audio assets required.
 */
export function createAmbientImpulseResponse(
  ctx: AudioContext,
  durationSeconds = 2.8,
  decay = 2.6
): AudioBuffer {
  const sampleRate = ctx.sampleRate;
  const length = Math.floor(sampleRate * durationSeconds);
  const buffer = ctx.createBuffer(2, length, sampleRate);

  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < length; i++) {
      const t = i / length;
      // Gentle pre-delay fade-in over first 18ms so transients stay clean
      const attack = Math.min(1, i / (sampleRate * 0.018));
      const envelope = Math.pow(1 - t, decay) * attack;
      const white = Math.random() * 2 - 1;
      // Progressive high-frequency damping as the tail decays
      const coeff = 0.25 * (1 - t * 0.72) + 0.04;
      lp += coeff * (white - lp);
      data[i] = lp * envelope * 0.9;
    }
  }

  return buffer;
}
