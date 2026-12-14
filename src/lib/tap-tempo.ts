export const DEFAULT_TAP_RESET_MS = 2_000;
export const MIN_TAP_BPM = 20;
export const MAX_TAP_BPM = 300;
export const MAX_TAP_INTERVALS = 8;

export interface TapTempoOptions {
  resetMs?: number;
  maxIntervals?: number;
}

export class TapTempoTracker {
  private readonly resetMs: number;
  private readonly maxIntervals: number;
  private lastTapMs: number | null = null;
  private intervals: number[] = [];

  constructor(options: TapTempoOptions = {}) {
    const rawReset = options.resetMs;
    this.resetMs =
      typeof rawReset === 'number' && Number.isFinite(rawReset) && rawReset > 0
        ? rawReset
        : DEFAULT_TAP_RESET_MS;
    const rawMax = options.maxIntervals;
    this.maxIntervals =
      typeof rawMax === 'number' && Number.isFinite(rawMax)
        ? Math.max(1, Math.trunc(rawMax))
        : MAX_TAP_INTERVALS;
  }

  tap(nowMs: number): number | null {
    if (!Number.isFinite(nowMs)) {
      return this.currentBpm();
    }
    if (this.lastTapMs === null) {
      this.lastTapMs = nowMs;
      return null;
    }
    if (nowMs <= this.lastTapMs) {
      return this.currentBpm();
    }

    const delta = nowMs - this.lastTapMs;
    this.lastTapMs = nowMs;
    if (delta > this.resetMs) {
      this.intervals = [];
      return null;
    }

    this.intervals.push(delta);
    if (this.intervals.length > this.maxIntervals) {
      this.intervals.shift();
    }
    return this.currentBpm();
  }

  reset(): void {
    this.lastTapMs = null;
    this.intervals = [];
  }

  tapCount(): number {
    return this.lastTapMs === null ? 0 : this.intervals.length + 1;
  }

  private currentBpm(): number | null {
    if (this.intervals.length === 0) {
      return null;
    }
    const avgMs =
      this.intervals.reduce((sum, interval) => sum + interval, 0) /
      this.intervals.length;
    const rounded = Math.round((60_000 / avgMs) * 10) / 10;
    return Math.min(MAX_TAP_BPM, Math.max(MIN_TAP_BPM, rounded));
  }
}
