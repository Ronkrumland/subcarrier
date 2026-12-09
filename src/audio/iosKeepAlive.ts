/**
 * Keeps Web Audio alive on iOS Safari when the screen locks or app backgrounds
 * by pairing a silent looping <audio> element with Media Session API controls.
 */
export class IOSBackgroundAudio {
  private audioEl: HTMLAudioElement | null = null;
  private objectUrl: string | null = null;
  private onPlayCallback: (() => void) | null = null;
  private onPauseCallback: (() => void) | null = null;

  constructor(callbacks: { onPlay: () => void; onPause: () => void }) {
    this.onPlayCallback = callbacks.onPlay;
    this.onPauseCallback = callbacks.onPause;
    this.setupMediaSession();
  }

  private ensureAudioElement(): HTMLAudioElement {
    if (this.audioEl) return this.audioEl;

    const wavBlob = this.createSilentWavBlob(2, 8000);
    this.objectUrl = URL.createObjectURL(wavBlob);

    const el = document.createElement('audio');
    el.src = this.objectUrl;
    el.loop = true;
    el.preload = 'auto';
    el.setAttribute('playsinline', '');
    el.setAttribute('webkit-playsinline', '');
    el.volume = 0.01; // Non-zero so iOS keeps the media session active
    this.audioEl = el;
    return el;
  }

  private createSilentWavBlob(seconds: number, sampleRate: number): Blob {
    const numSamples = seconds * sampleRate;
    const dataSize = numSamples * 2; // 16-bit mono
    const buffer = new ArrayBuffer(44 + dataSize);
    const view = new DataView(buffer);

    const writeStr = (offset: number, str: string) => {
      for (let i = 0; i < str.length; i++) {
        view.setUint8(offset + i, str.charCodeAt(i));
      }
    };

    writeStr(0, 'RIFF');
    view.setUint32(4, 36 + dataSize, true);
    writeStr(8, 'WAVE');
    writeStr(12, 'fmt ');
    view.setUint32(16, 16, true);       // PCM chunk size
    view.setUint16(20, 1, true);        // PCM format
    view.setUint16(22, 1, true);        // Mono
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeStr(36, 'data');
    view.setUint32(40, dataSize, true);
    // Remaining bytes are zero-initialized (pure silence)

    return new Blob([buffer], { type: 'audio/wav' });
  }

  private setupMediaSession(): void {
    if (!('mediaSession' in navigator)) return;

    this.updateMetadata('Ambient Mix');

    try {
      navigator.mediaSession.setActionHandler('play', () => {
        this.onPlayCallback?.();
      });
      navigator.mediaSession.setActionHandler('pause', () => {
        this.onPauseCallback?.();
      });
      navigator.mediaSession.setActionHandler('stop', () => {
        this.onPauseCallback?.();
      });
    } catch {
      // Some browsers restrict specific action handlers
    }
  }

  public updateMetadata(presetName: string): void {
    if (!('mediaSession' in navigator) || typeof MediaMetadata === 'undefined') return;

    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: presetName || 'Custom Signal',
        artist: 'SUBCARRIER',
        album: 'Ambient Signal Synthesizer',
      });
    } catch {
      // Ignore metadata errors on unsupported browsers
    }
  }

  public async start(): Promise<void> {
    const el = this.ensureAudioElement();
    try {
      await el.play();
    } catch {
      // Autoplay policies may block if not triggered by direct user gesture
    }
    if ('mediaSession' in navigator) {
      navigator.mediaSession.playbackState = 'playing';
    }
  }

  public stop(): void {
    if (this.audioEl) {
      this.audioEl.pause();
    }
    if ('mediaSession' in navigator) {
      navigator.mediaSession.playbackState = 'paused';
    }
  }

  public dispose(): void {
    this.stop();
    if (this.objectUrl) {
      URL.revokeObjectURL(this.objectUrl);
      this.objectUrl = null;
    }
    this.audioEl = null;
  }
}
