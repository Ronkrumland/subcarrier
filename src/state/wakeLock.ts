export type WakeLockListener = (active: boolean) => void;

export class WakeLockController {
  private sentinel: WakeLockSentinel | null = null;
  private desired = false;
  private listeners = new Set<WakeLockListener>();

  constructor() {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && this.desired && !this.sentinel) {
        void this.acquire();
      }
    });
  }

  public isSupported(): boolean {
    return typeof navigator !== 'undefined' && 'wakeLock' in navigator;
  }

  public isActive(): boolean {
    return this.desired && this.sentinel !== null;
  }

  public onChange(fn: WakeLockListener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(): void {
    const active = this.isActive();
    for (const fn of this.listeners) fn(active);
  }

  public async toggle(): Promise<boolean> {
    if (this.desired) {
      await this.release();
    } else {
      await this.acquire();
    }
    return this.isActive();
  }

  public async acquire(): Promise<void> {
    if (!this.isSupported()) return;
    this.desired = true;
    try {
      this.sentinel = await navigator.wakeLock.request('screen');
      this.sentinel.addEventListener('release', () => {
        this.sentinel = null;
        this.emit();
      });
    } catch {
      this.desired = false;
      this.sentinel = null;
    }
    this.emit();
  }

  public async release(): Promise<void> {
    this.desired = false;
    if (this.sentinel) {
      try {
        await this.sentinel.release();
      } catch {
        // Ignore
      }
      this.sentinel = null;
    }
    this.emit();
  }
}
