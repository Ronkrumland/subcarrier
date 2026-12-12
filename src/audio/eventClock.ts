export class EventClock {
  private clock?: ConstantSourceNode;
  private interval = 0;
  private lastEvent?: number;
  private jitter = 1;

  constructor(private ctx: AudioContext, private output: AudioNode, private play: (start: number) => void) {}

  update(enabled: boolean, interval: number): void {
    if (!enabled) {
      this.stop();
      return;
    }

    if (!this.clock) {
      this.schedule(this.ctx.currentTime + 0.45);
    } else if (this.lastEvent !== undefined && interval !== this.interval) {
      // Replace the pending stop time without restarting the wait on every drag.
      this.clock.stop(Math.max(this.ctx.currentTime, this.lastEvent + interval * this.jitter));
    }
    this.interval = interval;
  }

  stop(): void {
    if (!this.clock) return;
    this.clock.onended = null;
    this.clock.stop();
    this.clock.disconnect();
    this.clock = undefined;
    this.lastEvent = undefined;
  }

  private schedule(time: number): void {
    // A silent audio clock pauses with playback and avoids background timer throttling.
    const clock = this.ctx.createConstantSource();
    clock.offset.value = 0;
    clock.connect(this.output);
    clock.onended = () => {
      clock.disconnect();
      if (this.clock !== clock) return;
      this.lastEvent = this.ctx.currentTime;
      this.play(this.lastEvent);
      this.jitter = 0.65 + Math.random() * 0.7;
      this.schedule(this.lastEvent + this.interval * this.jitter);
    };
    this.clock = clock;
    clock.start();
    clock.stop(time);
  }
}
