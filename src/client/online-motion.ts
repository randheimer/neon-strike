/** Jitter buffer working in server ticks instead of restarting lerp on packet arrival. */
export interface Pose { x: number; y: number; z: number; yaw: number; }
type Sample = Pose & { tick: number };

export class SnapshotClock {
  private latestTick?: number;
  private latestAt = 0;
  private offset = 0;
  private lastRender = -Infinity;

  reset(): void {
    this.latestTick = undefined;
    this.lastRender = -Infinity;
  }

  push(tick: number, arrival: number, tickRate: number): void {
    if (this.latestTick !== undefined && tick <= this.latestTick) return;
    const observed = tick - arrival * tickRate / 1000;
    if (this.latestTick === undefined || arrival - this.latestAt > 1000) {
      this.offset = observed;
    } else {
      const error = observed - this.offset;
      // Faster packets inform the baseline; delayed packets only nudge it.
      this.offset += Math.max(-1, Math.min(1, error)) * (error > 0 ? 0.18 : 0.02);
    }
    this.latestTick = tick;
    this.latestAt = arrival;
  }

  renderTick(now: number, tickRate: number, snapshotRate: number): number {
    if (this.latestTick === undefined) return 0;
    const delay = 1.5 * tickRate / snapshotRate;
    const target = Math.min(this.latestTick, now * tickRate / 1000 + this.offset - delay);
    this.lastRender = Math.max(this.lastRender, target);
    return this.lastRender;
  }
}

/** Write the rendered pose without per-frame allocations. */
export class PoseBuffer {
  private frames: Sample[] = [];

  push(tick: number, pose: Pose, discontinuity = false): void {
    const current = this.frames.at(-1);
    if (current && tick <= current.tick) return;
    if (discontinuity) this.frames.length = 0;
    if (this.frames.length === 8) this.frames.shift();
    const { x, y, z, yaw } = pose;
    this.frames.push({ tick, x, y, z, yaw });
  }

  sample(tick: number, out: Pose): void {
    if (!this.frames.length) return;
    let a = this.frames[0]!, b = a;
    for (let i = 1; i < this.frames.length; i++) {
      if (tick <= a.tick) break;
      b = this.frames[i]!;
      if (b.tick >= tick) break;
      a = b;
    }
    const alpha = b.tick === a.tick ? 0 : (tick - a.tick) / (b.tick - a.tick);
    out.x = a.x + (b.x - a.x) * alpha;
    out.y = a.y + (b.y - a.y) * alpha;
    out.z = a.z + (b.z - a.z) * alpha;
    const delta = b.yaw - a.yaw;
    out.yaw = a.yaw + Math.atan2(Math.sin(delta), Math.cos(delta)) * alpha;
  }
}
