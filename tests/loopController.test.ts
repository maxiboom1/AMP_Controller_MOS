import { afterEach, describe, expect, it, vi } from "vitest";
import { LoopController } from "../src/main/loopController.js";
import { AMP } from "../src/main/amp/ampProtocol.js";
import type { AmpCommandContext } from "../src/main/amp/ampClient.js";
import type { ChannelId, LoopFeedback } from "../src/shared/types.js";
import { channelRepeats } from "../src/main/opengear/repeat.js";

afterEach(() => vi.useRealTimers());
function harness() {
  vi.useFakeTimers();
  const commands: { channel: ChannelId; command: string; context: AmpCommandContext }[] = [];
  const views: Partial<Record<ChannelId, LoopFeedback>> = {};
  const request = vi.fn(),
    notify = vi.fn();
  const amp = {
    isConnected: () => true,
    cancelLoop: vi.fn(),
    send: (channel: ChannelId, command: string, _label?: string, context: AmpCommandContext = {}) => {
      commands.push({ channel, command, context });
      return true;
    }
  };
  const loops = new LoopController(
    amp,
    () => "IMPORTS",
    request,
    (channel, value) => {
      views[channel] = value;
    },
    notify
  );
  const context = () => commands.at(-1)!.context;
  const loaded = () => {
    loops.loaded("A", "TEST");
    loops.status("A", false, false);
  };
  return { loops, commands, views, request, notify, context, loaded };
}

describe("confirmed channel looping", () => {
  it("keeps the actual display until confirmation, and lets external changes win", () => {
    const h = harness();
    h.loaded();
    h.loops.request("A", true);
    expect(h.views.A).toMatchObject({ repeatMode: 0, loopPending: true, loopTarget: true });
    h.loops.response("A", AMP.ACK, h.context());
    expect(h.views.A?.loopPending).toBe(true);
    h.loops.status("A", false, true, h.context());
    expect(h.views.A).toMatchObject({ repeatMode: 1, loopPending: false, loopSource: "amp" });
    h.loops.status("A", false, false);
    expect(h.views.A?.repeatMode).toBe(0);
  });
  it("uses OGP repeat modes over AMP, then falls back and invalidates the old OGP session", () => {
    const h = harness();
    h.loaded();
    h.loops.openGearConnection(true);
    h.loops.openGear({ channel: "A", clipPath: "IMPORTS\\TEST", repeat: 3 });
    h.loops.status("A", false, false);
    expect(h.views.A).toMatchObject({ repeatMode: 3, loopSource: "opengear" });
    h.loops.openGearConnection(false);
    expect(h.views.A).toMatchObject({ repeatMode: 0, loopSource: "amp" });
    h.loops.openGearConnection(true);
    expect(h.views.A?.loopSource).toBe("amp");
    h.loops.openGear({ channel: "A", clipPath: "OTHER/TEST", repeat: 1 });
    expect(h.views.A?.loopSource).toBe("amp");
    expect(h.loops.matchesReportedClip("A", "TEST")).toBe(false);
  });
  it("does not confirm a failed command using an ACK or conflicting AMP state", () => {
    const h = harness();
    h.loaded();
    h.loops.openGearConnection(true);
    h.loops.openGear({ channel: "A", clipPath: "IMPORTS/TEST", repeat: 0 });
    h.loops.request("A", true);
    h.loops.response("A", AMP.ACK, h.context());
    h.loops.status("A", false, true, h.context());
    expect(h.views.A?.loopPending).toBe(true);
    vi.advanceTimersByTime(2000);
    expect(h.views.A).toMatchObject({ repeatMode: 0, loopPending: false });
    expect(h.notify).toHaveBeenCalledWith("warn", "Loop on was not confirmed on A");
  });
  it("uses the latest preference after cue confirmation and Busy clearance", () => {
    const h = harness();
    h.loops.cue("A", "TEST", false);
    const cueContext = h.context();
    h.loops.request("A", true);
    expect(h.loops.loaded("A", "OTHER", cueContext)).toBe(false);
    h.loops.loaded("A", "TEST", cueContext);
    h.loops.status("A", true, false, cueContext);
    expect(h.commands.some((c) => c.command === AMP.LOOP_ON)).toBe(false);
    h.loops.status("A", false, false, cueContext);
    expect(h.commands.at(-1)?.command).toBe(AMP.LOOP_ON);
    expect(h.commands.some((c) => c.command === AMP.LOOP_OFF)).toBe(false);
  });
  it("cancels old cues, queued loop work and late results on another cue/eject/disconnect", () => {
    const h = harness();
    h.loops.cue("A", "FIRST", true);
    const old = h.context();
    h.loops.cue("A", "SECOND", false);
    expect(h.loops.accepts("A", old)).toBe(false);
    expect(h.loops.loaded("A", "FIRST", old)).toBe(false);
    h.loops.reset("A");
    h.loops.disconnect();
    vi.advanceTimersByTime(6000);
    expect(h.commands.some((c) => [AMP.LOOP_ON, AMP.LOOP_OFF].includes(c.command as typeof AMP.LOOP_ON))).toBe(false);
    expect(h.views.A).toMatchObject({ repeatMode: null, loopPending: false });
  });
  it("abandons an unconfirmed load after five seconds without sending a loop command", () => {
    const h = harness();
    h.loops.cue("A", "TEST", true);
    vi.advanceTimersByTime(5000);
    expect(h.commands.some((c) => c.command === AMP.LOOP_ON)).toBe(false);
    expect(h.notify).toHaveBeenCalledWith("warn", expect.stringContaining("load was not confirmed"));
  });
  it("rejects same-name clips in another folder and preserves boundary spaces", () => {
    const h = harness();
    expect(h.loops.matches(" TEST ", "IMPORTS/ TEST ")).toBe(true);
    expect(h.loops.matches("TEST", "IMPORTS/ TEST ")).toBe(false);
    expect(h.loops.matches("TEST", "OTHER/TEST")).toBe(false);
  });
});

describe("OGP channel repeat messages", () => {
  it("reads full mixed descriptors and indexed updates", () => {
    expect(
      channelRepeats({
        type: "device",
        payload: {
          params: {
            "_d_mira.channel": {
              value: [
                { _d_repeat: { value: 1 }, _d_clip_name: { value: "IMPORTS/TEST" } },
                { repeat: 4, clip_name: "TWO" }
              ]
            }
          }
        }
      })
    ).toEqual([
      { channel: "A", repeat: 1, clipPath: "IMPORTS/TEST" },
      { channel: "B", repeat: 4, clipPath: "TWO" }
    ]);
    expect(channelRepeats({ type: "value", payload: { oid: "mira.channel", element: true, index: 3, value: { repeat: 0 } } })).toEqual([
      { channel: "D", repeat: 0 }
    ]);
    expect(channelRepeats({ type: "value", payload: { oid: "mira.channel.2.repeat", value: 2 } })).toEqual([{ channel: "C", repeat: 2 }]);
  });
  it("ignores clock traffic, unsupported channels and malformed repeat values", () => {
    for (const oid of ["mira.channel.0.current_time", "mira.channel.4.repeat", "mira.channel.0.repeat_buttons.loop"])
      expect(channelRepeats({ type: "value", payload: { oid, value: 1 } })).toEqual([]);
    for (const value of [null, "1", -1, 5, 1.5])
      expect(channelRepeats({ type: "value", payload: { oid: "mira.channel.0.repeat", value } })).toEqual([]);
  });
});
