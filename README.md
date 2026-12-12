# SUBCARRIER

An RF-inspired ambient sound and white noise synthesizer for the web, built with zero-framework Vanilla TypeScript and the Web Audio API.

## Features

- **Thunder (THN)** starts silent. Raise Gain to hear a strike. Distance sets the odds of a distant roll versus a nearby crack. Frequency sets the average gap from 120 seconds down to 5 seconds. Each strike varies in timing, tone, intensity and echoes.
- **Hybrid Audio Engine:** Real-time `AudioWorklet` stereo procedural noise (White, Pink, Brown, Rain, Wind, Airframe, Sub-Drone, RF Subcarrier) with automatic `AudioBuffer` fallback, plus seamless crossfade-looped sample playback.
- **Sample Import:** Import local `.wav`, `.mp3`, `.ogg`, or `.m4a` files via **+ SAMPLE**; loops are crossfaded automatically and stored offline in `IndexedDB`.
- **Per-Channel Signal Chain:** Gain fader + mute, Low-Pass Filter (`LPF`), slow organic drift (`LFO`), and wet send (`REV`) to a procedurally generated stereo ambient reverb bus.
- **Master Section:** Master gain, Master Low-Pass Filter, transparent output limiter, live oscilloscope / spectrum analyzer (`SCOPE` / `SPEC`), and Sleep Timer with exponential fade-out.
- **Presets:** 5 curated built-in presets + unlimited custom presets saved to `localStorage`.
- **Mobile & Offline PWA:** iOS background audio keep-alive + Media Session lock-screen controls, Screen Wake Lock toggle, Web App Manifest, and offline Service Worker.

## Local Development

```bash
npm install
npm run dev
```

## Production Build & GitHub Pages

```bash
npm run build
```

Push to `main` and enable **Settings → Pages → Source: GitHub Actions** to deploy automatically via [deploy.yml](.github/workflows/deploy.yml).
