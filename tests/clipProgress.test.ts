import { describe, expect, it } from "vitest";
import { clipProgress } from "../src/shared/clipProgress.js";

describe("read-only clip progress", () => {
  it.each([25, 50])("calculates start, midpoint, end and clamped positions at %i fps", (rate) => {
    expect(clipProgress("00:00:00:00", "00:00:40:00", rate)).toBe(0);
    expect(clipProgress("00:00:20:00", "00:00:40:00", rate)).toBe(50);
    expect(clipProgress("00:00:40:00", "00:00:40:00", rate)).toBe(100);
    expect(clipProgress("00:00:41:00", "00:00:40:00", rate)).toBe(100);
    expect(clipProgress("00:00:00:01", "00:00:00:02", rate)).toBe(50);
    expect(clipProgress("00:00:00:00", "00:00:00:01", rate)).toBe(0);
    expect(clipProgress("00:00:00:01", "00:00:00:01", rate)).toBe(100);
  });

  it.each([undefined, null, "", "--:--:--:--", "00:00:00:00", "00:60:00:00", "00:00:60:00", "00:00:00:25"])(
    "does not invent a position from unavailable/invalid duration %s",
    (duration) => {
      expect(clipProgress("00:00:01:00", duration, 25)).toBeNull();
    }
  );
  it.each(["--:--:--:--", "bad", "-00:00:01:00", "00:00:60:00", "00:00:00:50"])("rejects invalid elapsed TC %s", (value) => {
    expect(clipProgress(value, "00:01:00:00", 50)).toBeNull();
  });
  it.each([0, -1, 29.97, NaN, Infinity])("rejects invalid display timebase %s", (rate) => {
    expect(clipProgress("00:00:00:00", "00:00:10:00", rate)).toBeNull();
  });
});
