import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OpenGearSeek } from "../src/main/opengear/seek.js";
import { channelPositions, positionClipMatches } from "../src/main/opengear/position.js";
import { CHANNELS } from "../src/shared/channels.js";
function harness(units = 1) {
  const wire = { write: vi.fn(), read: vi.fn(), changed: vi.fn() };
  const seek = new OpenGearSeek(wire);
  const row = {
    channel: "A" as const,
    clipPath: " exact ",
    speed: 100,
    position: 10,
    maximum: 100 * units,
    writablePosition: true,
    writableSpeed: true
  };
  seek.update(row);
  return { wire, seek, row };
}
beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());
describe("OGP stop and position transaction", () => {
  it.each(CHANNELS)("handles the reported 2065/1032 clip on %s without writing before stop confirmation", async (channel) => {
    const { seek, row, wire } = harness(2);
    const feedback = { ...row, channel, clipPath: "IMPORTS\\BOK_VO_HAFGANA_YAMIN_0212", maximum: 2065 };
    seek.update(feedback);
    expect(seek.available(channel, feedback.clipPath, 1032)).toBe(true);
    const done = seek.seek(channel, feedback.clipPath, 1031, 1032);
    expect(wire.write.mock.calls).toEqual([[channel, "speed", 0]]);
    seek.update({ ...feedback, speed: 0 });
    expect(wire.write.mock.calls[1]).toEqual([channel, "position", 2062]);
    seek.update({ ...feedback, speed: 0, position: 2062 });
    await done;
    expect(wire.write).toHaveBeenCalledTimes(2);
  });
  it.each([
    [2065, 1032, 0, 0],
    [2065, 1032, 516, 1032],
    [2065, 1032, 1031, 2062],
    [2065, 1033, 1032, 2064],
    [2063, 1032, 1031, 2062],
    [2064, 1032, 1031, 2062],
    [1032, 1032, 1031, 1031],
    [3, 1, 0, 0],
    [3, 2, 1, 2]
  ])("keeps native length %i / duration %i target %i inside native bounds", async (maximum, duration, frame, target) => {
    const { seek, row, wire } = harness();
    const feedback = { ...row, maximum };
    seek.update(feedback);
    const done = seek.seek("A", " exact ", frame, duration);
    seek.update({ ...feedback, speed: 0 });
    expect(wire.write.mock.calls[1]).toEqual(["A", "position", target]);
    expect(target).toBeLessThan(maximum);
    seek.update({ ...feedback, speed: 0, position: target });
    await done;
    await expect(seek.seek("A", " exact ", duration, duration)).rejects.toThrow();
    expect(wire.write).toHaveBeenCalledTimes(2);
  });
  it.each([2062, 2066, 2067, 3096, 1033, 0, -1, 2065.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1])(
    "rejects unrelated or invalid native length %s",
    async (maximum) => {
      const { seek, row, wire } = harness();
      seek.update({ ...row, maximum });
      expect(seek.available("A", " exact ", 1032)).toBe(false);
      await expect(seek.seek("A", " exact ", 50, 1032)).rejects.toThrow();
      expect(wire.write).not.toHaveBeenCalled();
    }
  );
  it("does not write position if a fresh shorter native length makes the target invalid", async () => {
    const { seek, row, wire } = harness(2);
    const done = seek.seek("A", " exact ", 99, 100);
    const failed = expect(done).rejects.toThrow("native clip bounds");
    seek.update({ ...row, speed: 0, maximum: 100 });
    await failed;
    expect(wire.write.mock.calls).toEqual([["A", "speed", 0]]);
  });
  it("preserves meaningful name spaces and rejects a different folder", () => {
    expect(positionClipMatches("IMPORTS\\ exact ", " exact ")).toBe(true);
    expect(positionClipMatches("IMPORTS\\ exact ", "exact")).toBe(false);
    expect(positionClipMatches("IMPORTS\\exact", "OTHER/exact")).toBe(false);
  });
  it.each([1, 2])("confirms stop before positioning with %i native units per display frame", async (units) => {
    const { wire, seek, row } = harness(units);
    const done = seek.seek("A", " exact ", 49, 100);
    expect(wire.write.mock.calls).toEqual([["A", "speed", 0]]);
    seek.update({ channel: "A", speed: 0 });
    expect(wire.write).toHaveBeenCalledTimes(1); // cached clip isn't fresh confirmation
    seek.update({ ...row, speed: 0 });
    expect(wire.write.mock.calls[1]).toEqual(["A", "position", 49 * units]);
    expect(seek.busy("A")).toBe(true);
    seek.update({ ...row, speed: 0, position: 49 * units });
    await done;
    expect(seek.busy("A")).toBe(false);
    expect(wire.write).toHaveBeenCalledTimes(2); // never resume
  });
  it.each([0, 99])("accepts frame boundary %i without adding a source start-timecode offset", async (frame) => {
    const { seek, row, wire } = harness(2);
    const done = seek.seek("A", " exact ", frame, 100);
    seek.update({ ...row, speed: 0 });
    expect(wire.write).toHaveBeenLastCalledWith("A", "position", frame * 2);
    seek.update({ ...row, speed: 0, position: frame * 2 });
    await done;
  });
  it("rejects unknown units, missing capabilities, stale clip and out-of-bounds targets before writing", async () => {
    const { seek, wire, row } = harness();
    for (const frame of [-1, 100, NaN, 1.5]) await expect(seek.seek("A", " exact ", frame, 100)).rejects.toThrow();
    await expect(seek.seek("A", "other", 5, 100)).rejects.toThrow();
    seek.update({ ...row, maximum: 301 });
    expect(seek.available("A", " exact ", 100)).toBe(false);
    seek.update({ ...row, writablePosition: false });
    expect(seek.available("A", " exact ", 100)).toBe(false);
    expect(wire.write).not.toHaveBeenCalled();
  });
  it("times out without a false confirmation or resume", async () => {
    const { seek, row, wire } = harness();
    const done = seek.seek("A", " exact ", 50, 100);
    const failure = expect(done).rejects.toThrow("timed out");
    seek.update({ ...row, speed: 0 });
    seek.update({ ...row, speed: 100, position: 50 });
    await vi.advanceTimersByTimeAsync(2000);
    await failure;
    expect(wire.write.mock.calls).toEqual([
      ["A", "speed", 0],
      ["A", "position", 50]
    ]);
  });
  it.each(["clip", "disconnect", "cancel"])("cancels on %s and ignores late responses", async (reason) => {
    const { seek, row, wire } = harness();
    const done = seek.seek("A", " exact ", 50, 100);
    const failure = expect(done).rejects.toThrow();
    if (reason === "clip") seek.update({ ...row, clipPath: "new" });
    else if (reason === "disconnect") seek.reset();
    else seek.cancel("A");
    await failure;
    seek.update({ ...row, speed: 0 });
    expect(wire.write).toHaveBeenCalledTimes(1);
  });
  it("parses native descriptor constraints and partial feedback without treating timecode text as position", () => {
    const row = {
      _d_clip_name: { value: " exact " },
      _d_speed: { value: 100, readonly: false },
      _d_position: { value: 2, readonly: false, constraint: { max: 200 } }
    };
    expect(channelPositions({ type: "device", payload: { params: { "_d_mira.channel": { value: [row] } } } })).toEqual([
      { channel: "A", clipPath: " exact ", speed: 100, position: 2, maximum: 200, writablePosition: true, writableSpeed: true }
    ]);
    expect(channelPositions({ type: "value", payload: { oid: "mira.channel.3.position", value: 20 } })).toEqual([
      { channel: "D", position: 20 }
    ]);
    expect(channelPositions({ type: "param", payload: { oid: "mira.channel.0.position", constraint: { max: 200 } } })).toEqual([
      { channel: "A", maximum: 200 }
    ]);
    expect(channelPositions({ type: "value", payload: { oid: "mira.channel.0.current_time", value: "01:00:00:00" } })).toEqual([]);
  });
  it("resolves the native shared array schema without inheriting another clip's values or length", () => {
    const rows = [
      {
        _d_clip_name: { value: "A clip" },
        _d_speed: { value: 100, readonly: false },
        _d_position: { value: 10, readonly: false, constraint: { max: 200 } }
      },
      { clip_name: "B clip", speed: 0, _d_position: { value: 20, constraint: { max: 100 } } },
      {
        clip_name: "C clip",
        _d_speed: { value: 0, readonly: true },
        _d_position: { value: 30, readonly: false, constraint: { max: 300 } }
      },
      { clip_name: "D clip", speed: 0, _d_position: { readonly: true } }
    ];
    for (const message of [
      { type: "device", payload: { params: { "_d_mira.channel": { value: rows } } } },
      { type: "param", payload: { oid: "mira.channel", value: rows } }
    ]) {
      const parsed = channelPositions(message);
      expect(parsed).toEqual([
        { channel: "A", clipPath: "A clip", speed: 100, position: 10, maximum: 200, writableSpeed: true, writablePosition: true },
        { channel: "B", clipPath: "B clip", speed: 0, position: 20, maximum: 100, writableSpeed: true, writablePosition: true },
        { channel: "C", clipPath: "C clip", speed: 0, position: 30, maximum: 300, writableSpeed: false, writablePosition: true },
        { channel: "D", clipPath: "D clip", speed: 0, writableSpeed: true, writablePosition: false }
      ]);
      const engine = new OpenGearSeek({ write: vi.fn(), read: vi.fn(), changed: vi.fn() });
      parsed.forEach((row) => engine.update(row));
      expect(engine.available("A", "A clip", 100)).toBe(true);
      expect(engine.available("B", "B clip", 100)).toBe(true);
      expect(engine.available("C", "C clip", 150)).toBe(false);
      expect(engine.available("D", "D clip", 100)).toBe(false);
    }
    expect(
      channelPositions({
        type: "value",
        payload: { oid: "mira.channel", element: true, index: 1, value: { clip_name: "B clip", speed: 0, position: 20 } }
      })
    ).toEqual([{ channel: "B", clipPath: "B clip", speed: 0, position: 20 }]);
  });
});
