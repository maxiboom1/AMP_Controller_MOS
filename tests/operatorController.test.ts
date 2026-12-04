import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OperatorController, type OperatorList } from "../src/main/operatorController.js";
import { defaultPlayerState } from "../src/main/playerState.js";
import { DEFAULT_OPERATOR } from "../src/shared/operator.js";

function harness() {
  const settings = { ...DEFAULT_OPERATOR, autoCueOnEnd: true };
  const player = {
    ...defaultPlayerState("A"),
    connection: "connected" as const,
    loadedPath: " exact ",
    state: "playing" as const,
    repeatMode: 0 as const
  };
  const item = (id: string, more = {}) => ({
    id,
    commandId: id === "one" ? " exact " : id,
    channel: "A" as const,
    online: true,
    hold: false,
    ...more
  });
  const list: OperatorList = { mode: "manual", roID: "", items: [item("one"), item("two"), item("three")] };
  let owned = true;
  const cue = vi.fn();
  const controller = new OperatorController({ settings: () => settings, list: () => list, player: () => player, owned: () => owned, cue });
  const finish = () => {
    controller.status("A", true, false);
    controller.position("A", 99, 100);
    player.state = "cued";
    controller.status("A", false, false);
  };
  return {
    settings,
    player,
    list,
    controller,
    cue,
    finish,
    unown: () => {
      owned = false;
    }
  };
}
beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());
describe("owned clip-end auto-cue", () => {
  it.each(["manual", "newsroom"] as const)("cues once after confirmed end and delay in %s without wrapping or playing", async (mode) => {
    const h = harness();
    h.list.mode = mode;
    h.list.roID = mode === "newsroom" ? "ro" : "";
    h.controller.play("A", "one");
    h.finish();
    await vi.advanceTimersByTimeAsync(1999);
    expect(h.cue).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(h.cue).toHaveBeenCalledExactlyOnceWith(h.list.items[1], { mode, roID: h.list.roID });
    h.controller.status("A", false, false);
    await vi.advanceTimersByTimeAsync(4000);
    expect(h.cue).toHaveBeenCalledTimes(1);
  });
  it("does not arm from optimistic state/ACK or a stopped near-start position", async () => {
    const h = harness();
    h.controller.play("A", "one");
    h.controller.position("A", 99, 100);
    h.controller.status("A", false, false);
    await vi.advanceTimersByTimeAsync(5000);
    expect(h.cue).not.toHaveBeenCalled();
    h.controller.status("A", true, false);
    h.controller.position("A", 2, 100);
    h.controller.status("A", false, false);
    await vi.advanceTimersByTimeAsync(5000);
    expect(h.cue).not.toHaveBeenCalled();
  });
  it.each([
    "manual intervention",
    "mode",
    "rundown",
    "disconnect",
    "loop",
    "pending loop",
    "unknown loop",
    "hold",
    "delete",
    "reassign",
    "ownership",
    "disabled",
    "seek"
  ])("cancels on %s", async (reason) => {
    const h = harness();
    h.controller.play("A", "one");
    h.finish();
    switch (reason) {
      case "manual intervention":
        h.controller.cancel("A");
        break;
      case "mode":
        h.list.mode = "newsroom";
        break;
      case "rundown":
        h.list.roID = "new";
        break;
      case "disconnect":
        h.player.connection = "disconnected";
        break;
      case "loop":
        h.player.repeatMode = 1;
        break;
      case "pending loop":
        h.player.loopPending = true;
        break;
      case "unknown loop":
        h.player.repeatMode = null;
        break;
      case "hold":
        h.list.items[0].hold = true;
        break;
      case "delete":
        h.list.items.shift();
        break;
      case "reassign":
        h.list.items[0].channel = "B";
        break;
      case "ownership":
        h.unown();
        break;
      case "disabled":
        h.settings.autoCueOnEnd = false;
        break;
      case "seek":
        h.player.seekPending = true;
        break;
    }
    h.controller.validate();
    await vi.advanceTimersByTimeAsync(3000);
    expect(h.cue).not.toHaveBeenCalled();
  });
  it("skips unavailable/other-channel/skipped rows, but permits a held target", async () => {
    const h = harness();
    h.list.items[1].online = false;
    h.list.items[2].channel = "B";
    h.list.items.push({ ...h.list.items[0], id: "skip", skipped: true }, { ...h.list.items[0], id: "target", hold: true });
    h.controller.play("A", "one");
    h.finish();
    await vi.advanceTimersByTimeAsync(2000);
    expect(h.cue.mock.calls[0][0].id).toBe("target");
  });
  it("never wraps or reacts to a late/stale position", async () => {
    const h = harness();
    h.list.items = [h.list.items[0]];
    h.controller.play("A", "one");
    h.finish();
    await vi.advanceTimersByTimeAsync(2000);
    expect(h.cue).not.toHaveBeenCalled();
    h.list.items.push({ ...h.list.items[0], id: "target" });
    h.controller.play("A", "one");
    h.controller.status("A", true, false);
    h.controller.position("A", 99, 100);
    await vi.advanceTimersByTimeAsync(2000);
    h.controller.status("A", false, false);
    await vi.advanceTimersByTimeAsync(3000);
    expect(h.cue).not.toHaveBeenCalled();
  });
  it("waits out initial cue/loop confirmation and cancels if playback resumes during delay", async () => {
    const h = harness();
    h.player.loopPending = true;
    h.controller.play("A", "one");
    h.controller.status("A", true, true);
    h.player.loopPending = false;
    h.finish();
    h.player.state = "playing";
    h.controller.status("A", true, false);
    await vi.advanceTimersByTimeAsync(2000);
    expect(h.cue).not.toHaveBeenCalled();
  });
});
