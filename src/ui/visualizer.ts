export type VisualizerMode = 'scope' | 'spectrum';

export class SignalVisualizer {
  private canvas: HTMLCanvasElement;
  private ctx2d: CanvasRenderingContext2D;
  private getAnalyser: () => AnalyserNode | null;
  private isPlaying: () => boolean;
  private mode: VisualizerMode = 'scope';
  private rafId: number | null = null;
  private timeData = new Uint8Array(1024);
  private freqData = new Uint8Array(512);

  constructor(
    canvas: HTMLCanvasElement,
    getAnalyser: () => AnalyserNode | null,
    isPlaying: () => boolean
  ) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Could not initialize 2D canvas context');
    }
    this.ctx2d = ctx;
    this.getAnalyser = getAnalyser;
    this.isPlaying = isPlaying;

    this.resize();
    window.addEventListener('resize', () => this.resize());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        this.stop();
      } else if (this.isPlaying()) {
        this.start();
      } else {
        this.drawFrame();
      }
    });
  }

  public syncPlayback(playing: boolean): void {
    if (playing && !document.hidden) {
      this.start();
    } else {
      this.stop();
      this.drawFrame();
    }
  }

  public setMode(mode: VisualizerMode): void {
    this.mode = mode;
    this.drawFrame();
  }

  public getMode(): VisualizerMode {
    return this.mode;
  }

  public resize(): void {
    const rect = this.canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = Math.max(120, Math.floor(rect.width * dpr));
    const height = Math.max(56, Math.floor(rect.height * dpr));
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
    }
    this.drawFrame();
  }

  public start(): void {
    if (this.rafId !== null || document.hidden) return;
    const tick = () => {
      this.drawFrame();
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  public stop(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private drawGraticule(w: number, h: number): void {
    const ctx = this.ctx2d;
    ctx.clearRect(0, 0, w, h);

    // Subtle RF screen background
    ctx.fillStyle = '#07090c';
    ctx.fillRect(0, 0, w, h);

    // Graticule grid
    ctx.strokeStyle = 'rgba(56, 217, 192, 0.08)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    const cols = 8;
    const rows = 4;
    for (let i = 1; i < cols; i++) {
      const x = Math.round((w / cols) * i) + 0.5;
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
    }
    for (let j = 1; j < rows; j++) {
      const y = Math.round((h / rows) * j) + 0.5;
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
    }
    ctx.stroke();

    // Center zero-axis
    ctx.strokeStyle = 'rgba(245, 166, 35, 0.16)';
    ctx.beginPath();
    const midY = Math.round(h / 2) + 0.5;
    ctx.moveTo(0, midY);
    ctx.lineTo(w, midY);
    ctx.stroke();
  }

  private drawFrame(): void {
    const w = this.canvas.width;
    const h = this.canvas.height;
    this.drawGraticule(w, h);

    const ctx = this.ctx2d;
    const analyser = this.getAnalyser();
    const active = this.isPlaying() && analyser !== null;

    if (!active || !analyser) {
      // Flat standby carrier line
      ctx.strokeStyle = 'rgba(245, 166, 35, 0.35)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(0, h / 2);
      ctx.lineTo(w, h / 2);
      ctx.stroke();
      return;
    }

    if (this.mode === 'scope') {
      if (this.timeData.length !== analyser.fftSize) {
        this.timeData = new Uint8Array(analyser.fftSize);
      }
      analyser.getByteTimeDomainData(this.timeData);

      ctx.strokeStyle = '#f5a623';
      ctx.lineWidth = Math.max(1.5, w / 420);
      ctx.shadowColor = 'rgba(245, 166, 35, 0.45)';
      ctx.shadowBlur = 6;
      ctx.beginPath();

      const sliceWidth = w / this.timeData.length;
      let x = 0;
      for (let i = 0; i < this.timeData.length; i++) {
        const v = (this.timeData[i] - 128) / 128;
        const y = h / 2 + v * (h * 0.44);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
        x += sliceWidth;
      }
      ctx.stroke();
      ctx.shadowBlur = 0;
    } else {
      if (this.freqData.length !== analyser.frequencyBinCount) {
        this.freqData = new Uint8Array(analyser.frequencyBinCount);
      }
      analyser.getByteFrequencyData(this.freqData);

      const barCount = 48;
      const barWidth = w / barCount;
      ctx.fillStyle = '#38d9c0';

      for (let i = 0; i < barCount; i++) {
        // Logarithmic bin mapping for natural audio spectrum display
        const logIdx = Math.floor(Math.pow(i / barCount, 1.8) * (this.freqData.length * 0.72));
        const val = this.freqData[Math.min(this.freqData.length - 1, logIdx)] / 255;
        const barH = Math.max(2, val * h * 0.88);
        const x = i * barWidth + 1;
        const y = h - barH;
        ctx.fillStyle = val > 0.72 ? '#f5a623' : 'rgba(56, 217, 192, 0.82)';
        ctx.fillRect(x, y, Math.max(1, barWidth - 2), barH);
      }
    }
  }
}
