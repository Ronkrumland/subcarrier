import type { ChannelDefinition, MixerState } from './types';

export const BUILTIN_CHANNELS: ChannelDefinition[] = [
  {
    id: 'wht',
    code: 'WHT',
    name: 'White Noise',
    description: 'Flat full-spectrum noise floor',
    kind: 'procedural',
    mode: 'white',
    defaults: { gain: 0, filter: 0.72, lfo: 0, lfoRate: 0.3, lfoTarget: 'both', reverb: 0.05, muted: false },
  },
  {
    id: 'pnk',
    code: 'PNK',
    name: 'Pink Noise',
    description: '1/f balanced acoustic spectrum',
    kind: 'procedural',
    mode: 'pink',
    defaults: { gain: 0.35, filter: 0.78, lfo: 0.15, lfoRate: 0.25, lfoTarget: 'both', reverb: 0.1, muted: false },
  },
  {
    id: 'brn',
    code: 'BRN',
    name: 'Brown Noise',
    description: 'Deep 1/f² low-frequency rumble',
    kind: 'procedural',
    mode: 'brown',
    defaults: { gain: 0.52, filter: 0.68, lfo: 0.1, lfoRate: 0.2, lfoTarget: 'filter', reverb: 0.12, muted: false },
  },
  {
    id: 'ran',
    code: 'RAN',
    name: 'Rain',
    description: 'Filtered wash with stereo droplets',
    kind: 'procedural',
    mode: 'rain',
    defaults: { gain: 0, filter: 0.82, lfo: 0.2, lfoRate: 0.34, lfoTarget: 'both', reverb: 0.3, muted: false },
  },
  {
    id: 'thn',
    code: 'THN',
    name: 'Thunder',
    description: 'Distant rolls & sharp nearby cracks',
    kind: 'procedural',
    mode: 'thunder',
    defaults: {
      gain: 0, filter: 0.88, lfo: 0, lfoRate: 0.2, lfoTarget: 'filter', reverb: 0.32, muted: false,
      closeChance: 0.3, thunderRate: 0.5,
    },
  },
  {
    id: 'trn',
    code: 'TRN',
    name: 'Train Horns',
    description: 'Distant railway calls & fading echoes',
    kind: 'procedural',
    mode: 'train',
    defaults: {
      gain: 0, filter: 0.86, lfo: 0, lfoRate: 0.2, lfoTarget: 'filter', reverb: 0.42, muted: false,
      trainLocale: 'us', trainDistance: 0.7, trainRate: 0.5,
    },
  },
  {
    id: 'wnd',
    code: 'WND',
    name: 'Wind',
    description: 'Resonant sweeping air current',
    kind: 'procedural',
    mode: 'wind',
    defaults: { gain: 0, filter: 0.7, lfo: 0.35, lfoRate: 0.22, lfoTarget: 'filter', reverb: 0.35, muted: false },
  },
  {
    id: 'fan',
    code: 'FAN',
    name: 'Airframe',
    description: 'Cabin airflow & low turbine hum',
    kind: 'procedural',
    mode: 'fan',
    defaults: { gain: 0, filter: 0.65, lfo: 0.05, lfoRate: 0.16, lfoTarget: 'volume', reverb: 0.15, muted: false },
  },
  {
    id: 'sub',
    code: 'SUB',
    name: 'Sub-Drone',
    description: 'Detuned 55 Hz harmonic bass bed',
    kind: 'procedural',
    mode: 'sub',
    defaults: { gain: 0.22, filter: 0.58, lfo: 0.25, lfoRate: 0.12, lfoTarget: 'filter', reverb: 0.4, muted: false },
  },
  {
    id: 'car',
    code: 'CAR',
    name: 'Subcarrier',
    description: 'RF noise floor & subtle carrier tone',
    kind: 'procedural',
    mode: 'carrier',
    defaults: { gain: 0.15, filter: 0.62, lfo: 0.2, lfoRate: 0.35, lfoTarget: 'both', reverb: 0.35, muted: false },
  },
];

export function createDefaultMixerState(channels: ChannelDefinition[] = BUILTIN_CHANNELS): MixerState {
  const channelMap: MixerState['channels'] = {};
  for (const ch of channels) {
    channelMap[ch.id] = { ...ch.defaults };
  }
  return {
    master: {
      gain: 0.78,
      filter: 0.88,
    },
    channels: channelMap,
  };
}

export function normalizedToChannelFreq(value: number): number {
  const clamped = Math.max(0, Math.min(1, value));
  // Logarithmic 120 Hz -> 18,000 Hz
  return 120 * Math.pow(150, clamped);
}

export function normalizedToMasterFreq(value: number): number {
  const clamped = Math.max(0, Math.min(1, value));
  // Logarithmic 200 Hz -> 20,000 Hz
  return 200 * Math.pow(100, clamped);
}

export function trainInterval(rate: number): number {
  return 300 * Math.pow(12 / 300, rate);
}

export function thunderInterval(rate: number): number {
  return 120 * Math.pow(5 / 120, rate);
}

export function normalizedToLfoRate(value: number): number {
  const clamped = Math.max(0, Math.min(1, value));
  // Logarithmic 0.03 Hz -> 2.4 Hz
  return 0.03 * Math.pow(80, clamped);
}

export function formatLfoRate(hz: number): string {
  if (hz >= 1) {
    return `${hz.toFixed(1)}Hz`;
  }
  return `${hz.toFixed(2)}Hz`;
}

export function formatFreq(hz: number): string {
  if (hz >= 1000) {
    return `${(hz / 1000).toFixed(hz >= 10000 ? 1 : 2)}k`;
  }
  return `${Math.round(hz)}Hz`;
}

export function formatGainDb(value: number, muted = false): string {
  if (muted || value <= 0.001) return '-∞ dB';
  // Quadratic fader taper to dB
  const linear = value * value;
  const db = 20 * Math.log10(linear);
  return `${db >= 0 ? '+' : ''}${db.toFixed(1)}dB`;
}
