# SUBCARRIER

An RF-inspired ambient sound and white noise synthesizer for the web, built with zero-framework Vanilla TypeScript and the Web Audio API.

## Features

- **Train Horns (TRN)** starts silent. Raise Gain to hear a call. Locale switches between a [U.S. K5LA](https://railroads.dot.gov/sites/fra.dot.gov/files/2022-02/AWD%20for%20Locomotive%20Horns.pdf#page=18), a [Canadian five-flute horn](https://tc.canada.ca/sites/default/files/2022-05/MAY_9_2022_VERSION-RAILWAY_LOCOMOTIVE_INSPECTION_AND_SAFETY_RULES_ENGLISH.pdf#page=6) and a [European two-tone horn](https://eur-lex.europa.eu/eli/reg/2014/1302/2023-09-28/eng). These synthesized profiles use representative pitches and approximate timing. Distance softens the direct sound and makes echoes more prominent. Frequency sets the average time between calls from 5 minutes down to 12 seconds.
- **Thunder (THN)** starts silent. Raise Gain to hear a strike. Distance sets the odds of a distant roll versus a nearby crack. Frequency sets the average gap from 120 seconds down to 5 seconds. Each strike varies in timing, tone, intensity and echoes.
- **Hybrid Audio Engine:** Real-time `AudioWorklet` stereo procedural noise (White, Pink, Brown, Rain, Wind, Airframe, Sub-Drone, RF Subcarrier) with automatic `AudioBuffer` fallback, plus seamless crossfade-looped sample playback.
- **Sample Import:** Import local `.wav`, `.mp3`, `.ogg`, or `.m4a` files via **+ SAMPLE**; loops are crossfaded automatically and stored offline in `IndexedDB`.
- **Per-Channel Signal Chain:** Gain fader + mute, Low-Pass Filter (`LPF`), slow organic drift (`LFO`), and wet send (`REV`) to a procedurally generated stereo ambient reverb bus.
- **Master Section:** Master gain, Master Low-Pass Filter, transparent output limiter, live oscilloscope / spectrum analyzer (`SCOPE` / `SPEC`), and Sleep Timer with exponential fade-out.
- **Presets:** Six built-in presets include Thunderstorm, which mixes rain, gusting wind and occasional thunder. Custom presets are saved to `localStorage`.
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
