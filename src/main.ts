import './ui/styles.css';
import {
  BUILTIN_CHANNELS,
  createDefaultMixerState,
  formatFreq,
  formatGainDb,
  formatLfoRate,
  normalizedToChannelFreq,
  normalizedToLfoRate,
  normalizedToMasterFreq,
  thunderInterval,
  trainInterval,
} from './audio/channels';
import { SubcarrierEngine } from './audio/engine';
import type { ChannelDefinition, ChannelParams, LfoTarget, MixerState, PresetV1 } from './audio/types';
import {
  BUILTIN_PRESETS,
  deleteUserPreset,
  loadLastState,
  loadUserPresets,
  saveLastState,
  upsertUserPreset,
} from './state/presets';
import {
  deleteSampleRecord,
  deriveSampleCode,
  loadAllSamples,
  saveSampleRecord,
  type StoredSampleRecord,
} from './state/sampleStore';
import { formatCountdown, SleepTimer } from './state/sleepTimer';
import { WakeLockController } from './state/wakeLock';
import { SignalVisualizer } from './ui/visualizer';

const appRoot = document.getElementById('app');
if (!appRoot) throw new Error('#app root missing');

// Initial state hydration
const channelDefs: ChannelDefinition[] = [...BUILTIN_CHANNELS];
const savedSession = loadLastState();
const initialState: MixerState = mergeStateWithChannels(
  savedSession?.state ?? BUILTIN_PRESETS[0].state,
  channelDefs
);

let state: MixerState = initialState;
let activePresetId: string | null = savedSession ? savedSession.activePresetId : BUILTIN_PRESETS[0].id;
let userPresets: PresetV1[] = loadUserPresets();
let activeTimerMinutes: number | null = null;
let saveDebounce: number | null = null;

const engine = new SubcarrierEngine(channelDefs, state);
const wakeLock = new WakeLockController();
const sleepTimer = new SleepTimer(() => {
  activeTimerMinutes = null;
  engine.fadeOutAndStop(8);
  showToast('Sleep timer complete — fading out');
  updateTimerUI(null);
});

// Build static shell once
appRoot.innerHTML = `
  <div class="app-shell">
    <header class="topbar">
      <div class="brand">
        <div class="carrier-led" id="carrier-led"></div>
        <div>
          <h1 class="brand-title">SUBCARRIER</h1>
          <div class="brand-sub">RF Ambient Signal Synthesizer</div>
        </div>
      </div>

      <div class="topbar-tools">
        <div class="timer-group" role="group" aria-label="Sleep timer">
          <button class="timer-btn" data-timer="15">15M</button>
          <button class="timer-btn" data-timer="30">30M</button>
          <button class="timer-btn" data-timer="60">60M</button>
          <button class="timer-btn" data-timer="0">OFF</button>
          <span class="timer-readout" id="timer-readout">OFF</span>
        </div>

        <button class="btn" id="wake-lock-btn" title="Keep screen awake">
          <span class="btn-dot"></span>WAKE LOCK
        </button>

        <button class="btn" id="import-btn" title="Import local audio sample (.wav, .mp3, .ogg)">
          + SAMPLE
        </button>
        <input class="hidden-input" id="sample-file-input" type="file" accept="audio/*" />
      </div>
    </header>

    <section class="master-deck" aria-label="Master controls">
      <button class="power-btn" id="power-btn" aria-pressed="false">
        <span class="power-icon" id="power-icon">▶</span>
        <span id="power-label">STANDBY</span>
      </button>

      <div class="scope-wrap">
        <canvas class="scope-canvas" id="scope-canvas"></canvas>
        <button class="scope-mode-btn" id="scope-mode-btn" title="Toggle oscilloscope / spectrum">SCOPE</button>
      </div>

      <div class="master-controls">
        <div class="param-row primary-gain">
          <div class="param-meta">
            <span class="param-label">Master Gain</span>
            <span class="param-val" id="master-gain-val"></span>
          </div>
          <input class="rf-slider amber" id="master-gain" type="range" min="0" max="1" step="0.005" aria-label="Master gain" />
        </div>

        <div class="param-row">
          <div class="param-meta">
            <span class="param-label">Master LPF</span>
            <span class="param-val" id="master-filter-val"></span>
          </div>
          <input class="rf-slider cyan" id="master-filter" type="range" min="0" max="1" step="0.005" aria-label="Master low-pass filter" />
        </div>
      </div>
    </section>

    <section class="presets-bar" aria-label="Presets">
      <span class="section-tag">Presets</span>
      <div class="preset-list" id="preset-list"></div>
      <form class="preset-save-form" id="preset-save-form">
        <input class="preset-input" id="preset-name-input" type="text" maxlength="28" placeholder="Preset name..." />
        <button class="btn" type="submit">SAVE</button>
      </form>
    </section>

    <main class="rack-grid" id="rack-grid" aria-label="Signal channels"></main>
  </div>
  <div class="status-toast" id="status-toast" role="status" aria-live="polite"></div>
`;

// DOM references
const carrierLed = document.getElementById('carrier-led')!;
const powerBtn = document.getElementById('power-btn') as HTMLButtonElement;
const powerIcon = document.getElementById('power-icon')!;
const powerLabel = document.getElementById('power-label')!;
const masterGainInput = document.getElementById('master-gain') as HTMLInputElement;
const masterGainVal = document.getElementById('master-gain-val')!;
const masterFilterInput = document.getElementById('master-filter') as HTMLInputElement;
const masterFilterVal = document.getElementById('master-filter-val')!;
const scopeCanvas = document.getElementById('scope-canvas') as HTMLCanvasElement;
const scopeModeBtn = document.getElementById('scope-mode-btn') as HTMLButtonElement;
const presetListEl = document.getElementById('preset-list')!;
const presetSaveForm = document.getElementById('preset-save-form') as HTMLFormElement;
const presetNameInput = document.getElementById('preset-name-input') as HTMLInputElement;
const rackGridEl = document.getElementById('rack-grid')!;
const wakeLockBtn = document.getElementById('wake-lock-btn') as HTMLButtonElement;
const timerReadout = document.getElementById('timer-readout')!;
const importBtn = document.getElementById('import-btn') as HTMLButtonElement;
const sampleFileInput = document.getElementById('sample-file-input') as HTMLInputElement;
const toastEl = document.getElementById('status-toast')!;

// Visualizer (only animates while playing & visible)
const visualizer = new SignalVisualizer(
  scopeCanvas,
  () => engine.getAnalyser(),
  () => engine.isPlaying()
);
visualizer.syncPlayback(false);

scopeModeBtn.addEventListener('click', () => {
  const next = visualizer.getMode() === 'scope' ? 'spectrum' : 'scope';
  visualizer.setMode(next);
  scopeModeBtn.textContent = next === 'scope' ? 'SCOPE' : 'SPEC';
});

// Power button
powerBtn.addEventListener('click', () => {
  void engine.togglePlay();
});

engine.onStateChange((playing) => {
  carrierLed.classList.toggle('active', playing);
  powerBtn.classList.toggle('playing', playing);
  powerBtn.setAttribute('aria-pressed', String(playing));
  powerIcon.textContent = playing ? '■' : '▶';
  powerLabel.textContent = playing ? 'ON AIR' : 'STANDBY';
  visualizer.syncPlayback(playing);
  syncLfoAnimation(playing);
});

// Keyboard shortcut: Space toggles playback (when not focused on an interactive control)
window.addEventListener('keydown', (e) => {
  if (e.code !== 'Space') return;
  const target = e.target;
  if (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLButtonElement ||
    target instanceof HTMLSelectElement ||
    target instanceof HTMLAnchorElement
  ) {
    return;
  }
  e.preventDefault();
  void engine.togglePlay();
});

// Master sliders
masterGainInput.addEventListener('input', () => {
  state.master.gain = parseFloat(masterGainInput.value);
  markCustomMix();
  engine.setMaster(state.master);
  syncMasterUI();
  scheduleSave();
});

masterFilterInput.addEventListener('input', () => {
  state.master.filter = parseFloat(masterFilterInput.value);
  markCustomMix();
  engine.setMaster(state.master);
  syncMasterUI();
  scheduleSave();
});

// Wake Lock
if (!wakeLock.isSupported()) {
  wakeLockBtn.style.display = 'none';
} else {
  wakeLockBtn.addEventListener('click', () => {
    void wakeLock.toggle().then((active) => {
      showToast(active ? 'Screen Wake Lock enabled' : 'Screen Wake Lock released');
    });
  });
  wakeLock.onChange((active) => {
    wakeLockBtn.classList.toggle('active', active);
  });
}

// Sleep Timer
document.querySelectorAll<HTMLButtonElement>('[data-timer]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const mins = parseInt(btn.dataset.timer || '0', 10);
    if (mins <= 0) {
      activeTimerMinutes = null;
      sleepTimer.cancel();
      showToast('Sleep timer cancelled');
    } else {
      activeTimerMinutes = mins;
      sleepTimer.start(mins);
      showToast(`Sleep timer set for ${mins}m`);
    }
    updateTimerUI(sleepTimer.getRemainingSeconds());
  });
});

sleepTimer.onTick((remaining) => {
  updateTimerUI(remaining);
});

function updateTimerUI(remaining: number | null): void {
  timerReadout.textContent = formatCountdown(remaining);
  document.querySelectorAll<HTMLButtonElement>('[data-timer]').forEach((btn) => {
    const mins = parseInt(btn.dataset.timer || '0', 10);
    btn.classList.toggle('active', remaining !== null && activeTimerMinutes === mins);
  });
}

// Presets
presetSaveForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const name = presetNameInput.value.trim();
  if (!name) {
    presetNameInput.focus();
    return;
  }
  const existing = userPresets.find((p) => p.name.toLowerCase() === name.toLowerCase());
  userPresets = upsertUserPreset(name, state, existing?.id);
  const saved = existing ? userPresets.find((p) => p.id === existing.id) : userPresets[0];
  activePresetId = saved?.id ?? null;
  presetNameInput.value = '';
  engine.updateMediaTitle(name);
  renderPresets();
  scheduleSave();
  showToast(existing ? `Updated preset "${name}"` : `Saved preset "${name}"`);
});

function renderPresets(): void {
  const all = [...BUILTIN_PRESETS, ...userPresets];
  presetListEl.innerHTML = '';

  for (const preset of all) {
    const chip = document.createElement('div');
    chip.className = `preset-chip${preset.id === activePresetId ? ' active' : ''}`;

    const btn = document.createElement('button');
    btn.className = 'preset-chip-btn';
    btn.type = 'button';
    btn.textContent = preset.name;
    btn.addEventListener('click', () => {
      activePresetId = preset.id;
      state = mergeStateWithChannels(preset.state, channelDefs);
      engine.applyMixerState(state);
      engine.updateMediaTitle(preset.name);
      syncMasterUI();
      syncAllChannelCards();
      renderPresets();
      scheduleSave();
    });
    chip.appendChild(btn);

    if (!preset.builtin) {
      const del = document.createElement('button');
      del.className = 'preset-del-btn';
      del.type = 'button';
      del.title = `Delete ${preset.name}`;
      del.textContent = '×';
      del.addEventListener('click', () => {
        userPresets = deleteUserPreset(preset.id);
        if (activePresetId === preset.id) activePresetId = null;
        renderPresets();
        showToast(`Deleted "${preset.name}"`);
      });
      chip.appendChild(del);
    }

    presetListEl.appendChild(chip);
  }
}

// Sample Import
importBtn.addEventListener('click', () => {
  sampleFileInput.click();
});

sampleFileInput.addEventListener('change', async () => {
  const file = sampleFileInput.files?.[0];
  sampleFileInput.value = '';
  if (!file) return;

  try {
    const arrayBuffer = await file.arrayBuffer();
    const id = `smp-${Date.now().toString(36)}`;
    const cleanName = file.name.replace(/\.[^.]+$/, '').slice(0, 22);
    const code = deriveSampleCode(file.name);

    const record: StoredSampleRecord = {
      id,
      name: cleanName,
      code,
      mimeType: file.type || 'audio/mpeg',
      size: file.size,
      createdAt: Date.now(),
      data: arrayBuffer,
    };

    const def = sampleRecordToDef(record);
    await engine.registerSampleChannel(def, arrayBuffer);
    await saveSampleRecord(record);

    channelDefs.push(def);
    state.channels[def.id] = { ...def.defaults };
    renderRack();
    scheduleSave();
    showToast(`Imported "${cleanName}"`);
  } catch {
    showToast('Could not decode audio file');
  }
});

function sampleRecordToDef(rec: StoredSampleRecord): ChannelDefinition {
  return {
    id: rec.id,
    code: rec.code,
    name: rec.name,
    description: 'Imported audio loop',
    kind: 'sample',
    sampleId: rec.id,
    defaults: { gain: 0.5, filter: 0.9, lfo: 0, lfoRate: 0.25, lfoTarget: 'both', reverb: 0.15, muted: false },
  };
}

// Track LFO pip elements for phase-locked animation
const lfoPips = new Map<string, HTMLElement>();

// Render Channel Rack
function renderRack(): void {
  rackGridEl.innerHTML = '';
  lfoPips.clear();

  for (const def of channelDefs) {
    const params = state.channels[def.id] ?? { ...def.defaults };
    state.channels[def.id] = params;

    const card = document.createElement('article');
    card.className = 'channel-card';
    card.dataset.channelId = def.id;
    const distanceKey = def.mode === 'train' ? 'trainDistance' : 'closeChance';
    const rateKey = def.mode === 'train' ? 'trainRate' : 'thunderRate';

    card.innerHTML = `
      <div class="ch-header">
        <div class="ch-id-group">
          <span class="ch-led"></span>
          <span class="ch-code">${escapeHtml(def.code)}</span>
          <span class="ch-name" title="${escapeHtml(def.description)}">${escapeHtml(def.name)}</span>
        </div>
        <div class="ch-actions">
          <button class="ch-mini-btn mute-btn" type="button" title="Mute channel">M</button>
          ${def.kind === 'sample' ? '<button class="ch-mini-btn remove-btn" type="button" title="Remove sample">×</button>' : ''}
        </div>
      </div>

      <div class="param-row primary-gain">
        <div class="param-meta">
          <span class="param-label" data-label="gain">Gain</span>
          <span class="param-val" data-readout="gain"></span>
        </div>
        <input class="rf-slider amber" data-param="gain" type="range" min="0" max="1" step="0.005" aria-label="${escapeHtml(def.name)} gain" />
      </div>

      <div class="ch-sub-params">
        <div class="param-row">
          <div class="param-meta">
            <span class="param-label" data-label="filter">LPF</span>
            <span class="param-val" data-readout="filter"></span>
          </div>
          <input class="rf-slider cyan" data-param="filter" type="range" min="0" max="1" step="0.005" aria-label="${escapeHtml(def.name)} low-pass filter" />
        </div>

        <div class="param-row">
          <div class="param-meta">
            <span class="param-label" data-label="reverb">REV</span>
            <span class="param-val" data-readout="reverb"></span>
          </div>
          <input class="rf-slider" data-param="reverb" type="range" min="0" max="1" step="0.01" aria-label="${escapeHtml(def.name)} reverb send" />
        </div>
      </div>

      ${def.mode === 'train' ? `
        <label class="param-meta">
          <span class="param-label">Locale</span>
          <select class="train-locale" aria-label="Train horn locale">
            <option value="us">U.S. · K5LA</option>
            <option value="ca">Canada · Five-flute</option>
            <option value="eu">Europe · Two-tone</option>
          </select>
        </label>
      ` : ''}

      ${def.mode === 'train' || def.mode === 'thunder' ? `
        <div class="param-row">
          <div class="param-meta">
            <span class="param-label">Distance</span>
            <span class="param-val" data-readout="${distanceKey}"></span>
          </div>
          <input class="rf-slider cyan" data-param="${distanceKey}" type="range" min="0" max="1" step="0.01" aria-label="${def.name} distance" />
        </div>
        <div class="param-row">
          <div class="param-meta">
            <span class="param-label">Frequency</span>
            <span class="param-val" data-readout="${rateKey}"></span>
          </div>
          <input class="rf-slider" data-param="${rateKey}" type="range" min="0" max="1" step="0.01" aria-label="${def.name} frequency" />
        </div>
      ` : ''}

      <div class="ch-lfo-box" data-lfo-box>
        <div class="ch-lfo-header">
          <div class="lfo-status">
            <span class="param-label">LFO</span>
            <div class="lfo-meter" aria-hidden="true">
              <div class="lfo-pip" data-lfo-pip></div>
            </div>
          </div>
          <div class="lfo-route-group" role="group" aria-label="LFO destination">
            <button class="lfo-route-btn" type="button" data-lfo-target="filter" title="Route LFO to Filter">LPF</button>
            <button class="lfo-route-btn" type="button" data-lfo-target="volume" title="Route LFO to Volume">VOL</button>
            <button class="lfo-route-btn" type="button" data-lfo-target="both" title="Route LFO to Filter + Volume">F+V</button>
            <button class="lfo-route-btn" type="button" data-lfo-target="reverb" title="Route LFO to Reverb">REV</button>
          </div>
        </div>

        <div class="ch-lfo-sliders">
          <div class="param-row">
            <div class="param-meta">
              <span class="param-label">Depth</span>
              <span class="param-val" data-readout="lfo"></span>
            </div>
            <input class="rf-slider" data-param="lfo" type="range" min="0" max="1" step="0.01" aria-label="${escapeHtml(def.name)} LFO depth" />
          </div>

          <div class="param-row">
            <div class="param-meta">
              <span class="param-label">Rate</span>
              <span class="param-val" data-readout="lfoRate"></span>
            </div>
            <input class="rf-slider" data-param="lfoRate" type="range" min="0" max="1" step="0.005" aria-label="${escapeHtml(def.name)} LFO rate" />
          </div>
        </div>
      </div>
    `;

    const pip = card.querySelector<HTMLElement>('[data-lfo-pip]');
    if (pip) {
      lfoPips.set(def.id, pip);
    }

    const muteBtn = card.querySelector<HTMLButtonElement>('.mute-btn')!;
    muteBtn.addEventListener('click', () => {
      const cur = state.channels[def.id];
      cur.muted = !cur.muted;
      markCustomMix();
      engine.setChannel(def.id, cur);
      syncChannelCard(card, cur);
      scheduleSave();
    });

    const removeBtn = card.querySelector<HTMLButtonElement>('.remove-btn');
    if (removeBtn) {
      removeBtn.addEventListener('click', async () => {
        engine.removeSampleChannel(def.id, def.sampleId);
        const idx = channelDefs.findIndex((c) => c.id === def.id);
        if (idx !== -1) channelDefs.splice(idx, 1);
        delete state.channels[def.id];
        if (def.sampleId) {
          await deleteSampleRecord(def.sampleId).catch(() => {});
        }
        renderRack();
        scheduleSave();
        showToast(`Removed "${def.name}"`);
      });
    }

    card.querySelectorAll<HTMLButtonElement>('[data-lfo-target]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = btn.dataset.lfoTarget as LfoTarget;
        const cur = state.channels[def.id];
        cur.lfoTarget = target;
        markCustomMix();
        engine.setChannel(def.id, cur);
        syncChannelCard(card, cur);
        scheduleSave();
      });
    });

    const locale = card.querySelector<HTMLSelectElement>('.train-locale');
    locale?.addEventListener('change', () => {
      const cur = state.channels[def.id];
      cur.trainLocale = locale.value as ChannelParams['trainLocale'];
      markCustomMix();
      engine.setChannel(def.id, cur);
      scheduleSave();
    });

    card.querySelectorAll<HTMLInputElement>('[data-param]').forEach((input) => {
      const paramKey = input.dataset.param as SliderKey;
      input.addEventListener('input', () => {
        const cur = state.channels[def.id];
        cur[paramKey] = parseFloat(input.value);
        markCustomMix();
        engine.setChannel(def.id, cur);
        syncChannelCard(card, cur);
        scheduleSave();
      });
    });

    syncChannelCard(card, params);
    rackGridEl.appendChild(card);
  }
}

function syncMasterUI(): void {
  masterGainInput.value = String(state.master.gain);
  masterGainVal.textContent = formatGainDb(state.master.gain);
  masterFilterInput.value = String(state.master.filter);
  masterFilterVal.textContent = formatFreq(normalizedToMasterFreq(state.master.filter));
}

type SliderKey = Exclude<keyof ChannelParams, 'lfoTarget' | 'muted' | 'trainLocale'>;

function syncChannelCard(card: HTMLElement, params: ChannelParams): void {
  const isActive = params.gain > 0.005;
  const lfoActive = isActive && !params.muted && params.lfo > 0.005;
  const target = params.lfoTarget ?? 'both';

  card.classList.toggle('active', isActive);
  card.classList.toggle('muted', params.muted);

  const muteBtn = card.querySelector<HTMLButtonElement>('.mute-btn');
  if (muteBtn) muteBtn.classList.toggle('muted-on', params.muted);

  const lfoBox = card.querySelector<HTMLElement>('[data-lfo-box]');
  if (lfoBox) lfoBox.classList.toggle('lfo-active', lfoActive);

  card.querySelectorAll<HTMLButtonElement>('[data-lfo-target]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.lfoTarget === target);
  });

  // Highlight modulated parameter label(s)
  const gainLbl = card.querySelector<HTMLElement>('[data-label="gain"]');
  const filterLbl = card.querySelector<HTMLElement>('[data-label="filter"]');
  const reverbLbl = card.querySelector<HTMLElement>('[data-label="reverb"]');
  if (gainLbl) gainLbl.classList.toggle('lfo-linked', lfoActive && (target === 'volume' || target === 'both'));
  if (filterLbl) filterLbl.classList.toggle('lfo-linked', lfoActive && (target === 'filter' || target === 'both'));
  if (reverbLbl) reverbLbl.classList.toggle('lfo-linked', lfoActive && target === 'reverb');

  const setVal = (
    key: SliderKey,
    text: string
  ) => {
    const slider = card.querySelector<HTMLInputElement>(`[data-param="${key}"]`);
    const readout = card.querySelector<HTMLElement>(`[data-readout="${key}"]`);
    if (slider) {
      slider.value = String(params[key]);
      slider.setAttribute('aria-valuetext', text);
    }
    if (readout) readout.textContent = text;
  };

  if (params.trainDistance !== undefined && params.trainRate !== undefined) {
    const locale = card.querySelector<HTMLSelectElement>('.train-locale');
    if (locale) locale.value = params.trainLocale ?? 'us';
    setVal('trainDistance', `Near → Far · ${Math.round(params.trainDistance * 100)}%`);
    setVal('trainRate', `Every ${Math.round(trainInterval(params.trainRate))}s avg`);
  }
  if (params.closeChance !== undefined && params.thunderRate !== undefined) {
    const close = Math.round(params.closeChance * 100);
    setVal('closeChance', `${100 - close}% distant / ${close}% close`);
    setVal('thunderRate', `Every ${Math.round(thunderInterval(params.thunderRate))}s avg`);
  }
  setVal('gain', formatGainDb(params.gain, params.muted));
  setVal('filter', formatFreq(normalizedToChannelFreq(params.filter)));
  setVal('lfo', `${Math.round(params.lfo * 100)}%`);
  setVal('lfoRate', formatLfoRate(normalizedToLfoRate(params.lfoRate ?? 0.25)));
  setVal('reverb', `${Math.round(params.reverb * 100)}%`);
}

function syncAllChannelCards(): void {
  rackGridEl.querySelectorAll<HTMLElement>('.channel-card').forEach((card) => {
    const id = card.dataset.channelId;
    if (id && state.channels[id]) {
      syncChannelCard(card, state.channels[id]);
    }
  });
}

function markCustomMix(): void {
  if (activePresetId !== null) {
    activePresetId = null;
    engine.updateMediaTitle('Custom Signal');
    renderPresets();
  }
}

function scheduleSave(): void {
  if (saveDebounce !== null) window.clearTimeout(saveDebounce);
  saveDebounce = window.setTimeout(() => {
    saveLastState(state, activePresetId);
    saveDebounce = null;
  }, 250);
}

function mergeStateWithChannels(source: MixerState, defs: ChannelDefinition[]): MixerState {
  const defaults = createDefaultMixerState(defs);
  const channels: Record<string, ChannelParams> = {};
  for (const def of defs) {
    channels[def.id] = {
      ...defaults.channels[def.id],
      ...(source.channels[def.id] ?? {}),
    };
  }
  return {
    master: { ...defaults.master, ...(source.master ?? {}) },
    channels,
  };
}

let toastTimeout: number | null = null;
function showToast(msg: string): void {
  toastEl.textContent = msg;
  toastEl.classList.add('visible');
  if (toastTimeout !== null) window.clearTimeout(toastTimeout);
  toastTimeout = window.setTimeout(() => {
    toastEl.classList.remove('visible');
  }, 2600);
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// Hydrate any previously imported IndexedDB samples on startup without forcing AudioContext creation
async function hydrateStoredSamples(): Promise<void> {
  const records = await loadAllSamples();
  if (records.length === 0) return;

  for (const rec of records) {
    const def = sampleRecordToDef(rec);
    channelDefs.push(def);
    const restoredParams: ChannelParams = {
      ...def.defaults,
      ...(savedSession?.state.channels[def.id] ?? {}),
    };
    state.channels[def.id] = restoredParams;
    engine.queueSampleChannel(def, rec.data, restoredParams);
  }
  renderRack();
}

// Phase-locked animation loop for per-channel LFO modulation pips (runs only while playing & visible)
let lfoRafId: number | null = null;

function resetLfoPips(): void {
  for (const pip of lfoPips.values()) {
    pip.style.transform = 'translateX(0px)';
  }
}

function stepLfoIndicators(): void {
  if (!engine.isPlaying() || document.hidden) {
    lfoRafId = null;
    resetLfoPips();
    return;
  }

  for (const [id, pip] of lfoPips) {
    const p = state.channels[id];
    if (!p || p.muted || p.gain <= 0.005 || p.lfo <= 0.005) {
      pip.style.transform = 'translateX(0px)';
      continue;
    }
    const lfoSample = engine.getLfoValue(id);
    // Max ±16px travel inside the 44px bipolar meter, scaled by depth
    const offsetPx = lfoSample * p.lfo * 16;
    pip.style.transform = `translateX(${offsetPx.toFixed(2)}px)`;
  }

  lfoRafId = requestAnimationFrame(stepLfoIndicators);
}

function syncLfoAnimation(playing: boolean): void {
  if (playing && !document.hidden) {
    if (lfoRafId === null) {
      lfoRafId = requestAnimationFrame(stepLfoIndicators);
    }
  } else {
    if (lfoRafId !== null) {
      cancelAnimationFrame(lfoRafId);
      lfoRafId = null;
    }
    resetLfoPips();
  }
}

document.addEventListener('visibilitychange', () => {
  syncLfoAnimation(engine.isPlaying());
});

// Initial render
syncMasterUI();
renderPresets();
renderRack();
void hydrateStoredSamples();

// Register Service Worker for offline PWA support
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}
