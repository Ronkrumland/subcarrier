export type TimerTickListener = (remainingSeconds: number | null) => void;

export class SleepTimer {
  private endTimeMs: number | null = null;
  private intervalId: number | null = null;
  private listeners = new Set<TimerTickListener>();
  private onExpire: () => void;

  constructor(onExpire: () => void) {
    this.onExpire = onExpire;
  }

  public onTick(fn: TimerTickListener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(remainingSeconds: number | null): void {
    for (const fn of this.listeners) fn(remainingSeconds);
  }

  public getRemainingSeconds(): number | null {
    if (this.endTimeMs === null) return null;
    return Math.max(0, Math.ceil((this.endTimeMs - Date.now()) / 1000));
  }

  public start(minutes: number): void {
    this.cancel();
    if (minutes <= 0) return;

    this.endTimeMs = Date.now() + minutes * 60 * 1000;
    this.emit(minutes * 60);

    this.intervalId = window.setInterval(() => {
      const remaining = this.getRemainingSeconds();
      if (remaining === null || remaining <= 0) {
        this.cancel();
        this.onExpire();
      } else {
        this.emit(remaining);
      }
    }, 1000);
  }

  public cancel(): void {
    if (this.intervalId !== null) {
      window.clearInterval(this.intervalId);
      this.intervalId = null;
    }
    this.endTimeMs = null;
    this.emit(null);
  }
}

export function formatCountdown(seconds: number | null): string {
  if (seconds === null) return 'OFF';
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}
