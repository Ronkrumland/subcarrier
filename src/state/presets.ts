import { BUILTIN_CHANNELS, createDefaultMixerState } from '../audio/channels';
import type { ChannelParams, MixerState, PresetV1 } from '../audio/types';

const USER_PRESETS_KEY = 'subcarrier:presets:v1';
const LAST_STATE_KEY = 'subcarrier:lastState:v1';

function buildPresetState(
  master: { gain: number; filter: number },
  overrides: Record<string, Partial<ChannelParams>>
): MixerState {
  const base = createDefaultMixerState(BUILTIN_CHANNELS);
  base.master = { ...master };
  for (const id of Object.keys(base.channels)) {
    base.channels[id] = {
      ...base.channels[id],
      gain: 0,
      muted: false,
      ...(overrides[id] ?? {}),
    };
  }
  return base;
}

export const BUILTIN_PRESETS: PresetV1[] = [
  {
    version: 1,
    id: 'builtin-subcarrier',
    name: 'Subcarrier Drift',
    builtin: true,
    createdAt: 0,
    state: buildPresetState(
      { gain: 0.78, filter: 0.86 },
      {
        pnk: { gain: 0.34, filter: 0.74, lfo: 0.18, reverb: 0.15 },
        brn: { gain: 0.54, filter: 0.64, lfo: 0.12, reverb: 0.12 },
        sub: { gain: 0.28, filter: 0.52, lfo: 0.28, reverb: 0.42 },
        car: { gain: 0.22, filter: 0.62, lfo: 0.24, reverb: 0.38 },
      }
    ),
  },
  {
    version: 1,
    id: 'builtin-deep-focus',
    name: 'Deep Focus',
    builtin: true,
    createdAt: 0,
    state: buildPresetState(
      { gain: 0.8, filter: 0.78 },
      {
        pnk: { gain: 0.48, filter: 0.68, lfo: 0.08, reverb: 0.08 },
        brn: { gain: 0.62, filter: 0.58, lfo: 0.05, reverb: 0.08 },
        fan: { gain: 0.25, filter: 0.55, lfo: 0.04, reverb: 0.1 },
      }
    ),
  },
  {
    version: 1,
    id: 'builtin-night-rain',
    name: 'Night Rain',
    builtin: true,
    createdAt: 0,
    state: buildPresetState(
      { gain: 0.82, filter: 0.84 },
      {
        ran: { gain: 0.68, filter: 0.78, lfo: 0.25, reverb: 0.36 },
        wnd: { gain: 0.32, filter: 0.66, lfo: 0.42, reverb: 0.45 },
        brn: { gain: 0.36, filter: 0.48, lfo: 0.1, reverb: 0.2 },
      }
    ),
  },
  {
    version: 1,
    id: 'builtin-thunderstorm',
    name: 'Thunderstorm',
    builtin: true,
    createdAt: 0,
    state: buildPresetState(
      { gain: 0.78, filter: 0.86 },
      {
        ran: { gain: 0.7, filter: 0.8, lfo: 0.2, reverb: 0.3 },
        wnd: { gain: 0.48, filter: 0.68, lfo: 0.5, reverb: 0.42 },
        thn: { gain: 0.74, closeChance: 0.35, thunderRate: 0.6, reverb: 0.4 },
      }
    ),
  },
  {
    version: 1,
    id: 'builtin-cabin-cruise',
    name: 'Cabin Cruise',
    builtin: true,
    createdAt: 0,
    state: buildPresetState(
      { gain: 0.82, filter: 0.7 },
      {
        fan: { gain: 0.66, filter: 0.62, lfo: 0.08, reverb: 0.16 },
        brn: { gain: 0.56, filter: 0.52, lfo: 0.06, reverb: 0.12 },
        sub: { gain: 0.22, filter: 0.45, lfo: 0.15, reverb: 0.2 },
        wht: { gain: 0.14, filter: 0.44, lfo: 0.05, reverb: 0.08 },
      }
    ),
  },
  {
    version: 1,
    id: 'builtin-warm-blanket',
    name: 'Warm Blanket',
    builtin: true,
    createdAt: 0,
    state: buildPresetState(
      { gain: 0.85, filter: 0.62 },
      {
        brn: { gain: 0.76, filter: 0.56, lfo: 0.1, reverb: 0.18 },
        pnk: { gain: 0.28, filter: 0.52, lfo: 0.12, reverb: 0.16 },
        sub: { gain: 0.18, filter: 0.42, lfo: 0.2, reverb: 0.35 },
      }
    ),
  },
];

export function loadUserPresets(): PresetV1[] {
  try {
    const raw = localStorage.getItem(USER_PRESETS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((p): p is PresetV1 => p && p.version === 1 && typeof p.id === 'string');
  } catch {
    return [];
  }
}

export function saveUserPresets(presets: PresetV1[]): void {
  try {
    localStorage.setItem(USER_PRESETS_KEY, JSON.stringify(presets));
  } catch {
    // Quota or private mode
  }
}

export function upsertUserPreset(name: string, state: MixerState, existingId?: string): PresetV1[] {
  const presets = loadUserPresets();
  const clonedState: MixerState = JSON.parse(JSON.stringify(state));

  if (existingId) {
    const idx = presets.findIndex((p) => p.id === existingId);
    if (idx !== -1) {
      presets[idx] = {
        ...presets[idx],
        name: name.trim() || presets[idx].name,
        state: clonedState,
      };
      saveUserPresets(presets);
      return presets;
    }
  }

  const preset: PresetV1 = {
    version: 1,
    id: `user-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    name: name.trim() || 'Untitled Mix',
    builtin: false,
    createdAt: Date.now(),
    state: clonedState,
  };
  const next = [preset, ...presets];
  saveUserPresets(next);
  return next;
}

export function deleteUserPreset(id: string): PresetV1[] {
  const next = loadUserPresets().filter((p) => p.id !== id);
  saveUserPresets(next);
  return next;
}

export interface SavedSession {
  state: MixerState;
  activePresetId: string | null;
}

export function saveLastState(state: MixerState, activePresetId: string | null): void {
  try {
    const payload: SavedSession = { state, activePresetId };
    localStorage.setItem(LAST_STATE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage errors
  }
}

export function loadLastState(): SavedSession | null {
  try {
    const raw = localStorage.getItem(LAST_STATE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed) return null;

    // Support current wrapped format { state, activePresetId }
    if (parsed.state && parsed.state.master && parsed.state.channels) {
      return {
        state: parsed.state as MixerState,
        activePresetId: typeof parsed.activePresetId === 'string' ? parsed.activePresetId : null,
      };
    }

    // Backward-compatible fallback for older plain MixerState saves
    if (parsed.master && parsed.channels) {
      return {
        state: parsed as MixerState,
        activePresetId: null,
      };
    }

    return null;
  } catch {
    return null;
  }
}
