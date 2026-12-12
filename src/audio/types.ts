export type ProceduralMode =
  | 'white'
  | 'pink'
  | 'brown'
  | 'rain'
  | 'thunder'
  | 'train'
  | 'wind'
  | 'fan'
  | 'sub'
  | 'carrier';

export type ChannelKind = 'procedural' | 'sample';

export type LfoTarget = 'filter' | 'volume' | 'both' | 'reverb';

export type TrainLocale = 'us' | 'ca' | 'eu';

export interface ChannelParams {
  gain: number;         // 0..1
  filter: number;       // 0..1 (normalized log cutoff 120Hz..18000Hz)
  lfo: number;          // 0..1 (modulation depth)
  lfoRate: number;      // 0..1 (normalized log rate 0.03Hz..2.4Hz)
  lfoTarget: LfoTarget; // destination routing
  reverb: number;       // 0..1 (wet send)
  muted: boolean;
  trainLocale?: TrainLocale;
  trainDistance?: number;
  trainRate?: number;
  closeChance?: number; // probability of a nearby strike
  thunderRate?: number; // normalized, higher means more frequent
}

export interface ChannelDefinition {
  id: string;
  code: string;        // 3-char RF callsign, e.g. WHT, PNK, BRN
  name: string;
  description: string;
  kind: ChannelKind;
  mode?: ProceduralMode;
  defaults: ChannelParams;
  sampleId?: string;
}

export interface MasterParams {
  gain: number;    // 0..1
  filter: number;  // 0..1 (normalized log cutoff 200Hz..20000Hz)
}

export interface MixerState {
  master: MasterParams;
  channels: Record<string, ChannelParams>;
}

export interface PresetV1 {
  version: 1;
  id: string;
  name: string;
  builtin?: boolean;
  createdAt: number;
  state: MixerState;
}

export interface StoredSampleMeta {
  id: string;
  name: string;
  code: string;
  mimeType: string;
  size: number;
  createdAt: number;
}
