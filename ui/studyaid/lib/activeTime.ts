// Active time on the exercise screen: pure logic, no DOM and no clock (the
// caller passes `now` in ms). The student counts as active while the tab is
// visible, the window has the focus and there was input in the last
// IDLE_AFTER_MS. Only the time before going idle is counted, so a gap with no
// input never adds more than IDLE_AFTER_MS.

import { MAX_HEARTBEAT_SECONDS } from "studyaid-client/api";

/** Without input for this long, the student counts as inactive. */
export const IDLE_AFTER_MS = 3 * 60_000;

export class ActivityTracker {
  private lastInputAt: number;
  private countedUntil: number;
  /** Counted but not yet taken for a heartbeat. */
  pendingMs = 0;
  /** Counted since creation, taken or not. */
  totalMs = 0;

  constructor(
    now: number,
    private visible: boolean,
    private focused: boolean,
    private readonly idleAfterMs = IDLE_AFTER_MS,
  ) {
    // Opening the screen counts as input.
    this.lastInputAt = now;
    this.countedUntil = now;
  }

  isActive(now: number): boolean {
    return this.visible && this.focused && now - this.lastInputAt < this.idleAfterMs;
  }

  /** Counts the time since the last call while the student was active. */
  advance(now: number): void {
    if (this.visible && this.focused) {
      const end = Math.min(now, this.lastInputAt + this.idleAfterMs);
      const ms = Math.max(0, end - this.countedUntil);
      this.pendingMs += ms;
      this.totalMs += ms;
    }
    this.countedUntil = Math.max(this.countedUntil, now);
  }

  input(now: number): void {
    this.advance(now);
    this.lastInputAt = now;
  }

  setVisible(visible: boolean, now: number): void {
    this.advance(now);
    this.visible = visible;
  }

  setFocused(focused: boolean, now: number): void {
    this.advance(now);
    this.focused = focused;
  }

  /** Whole seconds for a heartbeat (at most MAX_HEARTBEAT_SECONDS); the rest stays pending. */
  take(): number {
    const seconds = Math.min(Math.floor(this.pendingMs / 1000), MAX_HEARTBEAT_SECONDS);
    this.pendingMs -= seconds * 1000;
    return seconds;
  }

  /** Puts back seconds whose heartbeat could not be sent. */
  restore(seconds: number): void {
    this.pendingMs += seconds * 1000;
  }
}
