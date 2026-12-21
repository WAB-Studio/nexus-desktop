import { describe, expect, it } from "vitest";
import { ActivityTracker, IDLE_AFTER_MS } from "./activeTime";

const s = 1000;

describe("ActivityTracker", () => {
  it("is active only with the tab visible, the window focused and recent input", () => {
    const t = new ActivityTracker(0, true, true);
    expect(t.isActive(IDLE_AFTER_MS - 1)).toBe(true);
    expect(t.isActive(IDLE_AFTER_MS)).toBe(false);
    t.input(IDLE_AFTER_MS + 10 * s);
    expect(t.isActive(IDLE_AFTER_MS + 11 * s)).toBe(true);
    t.setFocused(false, IDLE_AFTER_MS + 12 * s);
    expect(t.isActive(IDLE_AFTER_MS + 13 * s)).toBe(false);
    t.setFocused(true, IDLE_AFTER_MS + 14 * s);
    t.setVisible(false, IDLE_AFTER_MS + 15 * s);
    expect(t.isActive(IDLE_AFTER_MS + 16 * s)).toBe(false);
  });

  it("counts active time only, up to the idle limit after the last input", () => {
    const t = new ActivityTracker(0, true, true);
    t.input(50 * s);
    t.advance(60 * s);
    expect(t.take()).toBe(60);
    // Idle for 10 minutes: only the 3 minutes after the last input count.
    t.input(50 * s + 10 * 60 * s);
    t.advance(50 * s + 10 * 60 * s + 5 * s);
    expect(t.totalMs).toBe(50 * s + IDLE_AFTER_MS + 5 * s);
  });

  it("does not count while hidden or unfocused, even with input", () => {
    const t = new ActivityTracker(0, true, true);
    t.setVisible(false, 10 * s);
    t.input(20 * s);
    t.setVisible(true, 30 * s);
    t.setFocused(false, 40 * s);
    t.input(45 * s);
    t.setFocused(true, 50 * s);
    t.advance(55 * s);
    expect(t.totalMs).toBe(10 * s + 10 * s + 5 * s);
  });

  it("takes whole seconds capped at 120, keeping the rest for the next heartbeat", () => {
    const t = new ActivityTracker(0, true, true);
    t.input(150_500);
    expect(t.take()).toBe(120);
    expect(t.take()).toBe(30);
    expect(t.take()).toBe(0);
    t.restore(30);
    expect(t.take()).toBe(30);
  });
});
