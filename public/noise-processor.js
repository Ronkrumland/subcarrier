// Real-time stereo procedural noise generator (AudioWorklet)
// Supports: 'white', 'pink', 'brown', 'rain', 'static'

class SubcarrierNoiseProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const opts = (options && options.processorOptions) || {};
    this.mode = opts.mode || 'white';

    // Independent stereo states for wide, natural soundstage
    this.pink = [
      { b0: 0, b1: 0, b2: 0, b3: 0, b4: 0, b5: 0, b6: 0 },
      { b0: 0, b1: 0, b2: 0, b3: 0, b4: 0, b5: 0, b6: 0 },
    ];
    this.brown = [0, 0];
    this.rainEnv = [0, 0];
    this.rainDecay = [0.996, 0.996];
    this.staticEnv = [0, 0];
    this.lpState = [0, 0];
  }

  nextPink(ch, white) {
    const p = this.pink[ch];
    p.b0 = 0.99886 * p.b0 + white * 0.0555179;
    p.b1 = 0.99332 * p.b1 + white * 0.0750759;
    p.b2 = 0.96900 * p.b2 + white * 0.1538520;
    p.b3 = 0.86650 * p.b3 + white * 0.3104856;
    p.b4 = 0.55000 * p.b4 + white * 0.5329522;
    p.b5 = -0.7616 * p.b5 - white * 0.0168980;
    const out = p.b0 + p.b1 + p.b2 + p.b3 + p.b4 + p.b5 + p.b6 + white * 0.5362;
    p.b6 = white * 0.115926;
    return out * 0.11;
  }

  nextBrown(ch, white) {
    let last = (this.brown[ch] + 0.02 * white) / 1.02;
    if (last > 1) last = 1;
    else if (last < -1) last = -1;
    this.brown[ch] = last;
    return last * 2.4;
  }

  process(_inputs, outputs) {
    const output = outputs[0];
    if (!output || output.length === 0) return true;

    const channelCount = Math.min(output.length, 2);
    const frameCount = output[0].length;
    const mode = this.mode;

    for (let ch = 0; ch < channelCount; ch++) {
      const buf = output[ch];
      for (let i = 0; i < frameCount; i++) {
        const white = Math.random() * 2 - 1;
        let sample = 0;

        if (mode === 'white') {
          sample = white * 0.32;
        } else if (mode === 'pink') {
          sample = this.nextPink(ch, white) * 0.55;
        } else if (mode === 'brown') {
          sample = this.nextBrown(ch, white) * 0.45;
        } else if (mode === 'rain') {
          // Soft pink rain bed + stochastic stereo micro-droplet bursts
          const bed = this.nextPink(ch, white) * 0.42;
          if (Math.random() < 0.00055) {
            this.rainEnv[ch] = Math.min(1, this.rainEnv[ch] + 0.25 + Math.random() * 0.55);
            this.rainDecay[ch] = 0.992 + Math.random() * 0.0065;
          }
          this.rainEnv[ch] *= this.rainDecay[ch];
          // High-passed droplet texture
          this.lpState[ch] += 0.25 * (white - this.lpState[ch]);
          const drop = (white - this.lpState[ch]) * this.rainEnv[ch] * 0.55;
          sample = bed + drop;
        } else if (mode === 'static') {
          // Low-level RF noise floor + occasional soft QRN atmospheric crackles
          const floor = this.nextPink(ch, white) * 0.28 + white * 0.08;
          if (Math.random() < 0.00018) {
            this.staticEnv[ch] = 0.35 + Math.random() * 0.65;
          }
          this.staticEnv[ch] *= 0.975;
          const crackle = white * this.staticEnv[ch] * 0.7;
          sample = floor + crackle;
        }

        buf[i] = sample;
      }
    }

    // If mono output requested, channel 0 is already filled; if >2 channels, copy
    for (let ch = 2; ch < output.length; ch++) {
      output[ch].set(output[ch % 2]);
    }

    return true;
  }
}

registerProcessor('subcarrier-noise', SubcarrierNoiseProcessor);
