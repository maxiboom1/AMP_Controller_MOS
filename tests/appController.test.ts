import { EventEmitter } from "node:events";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AMP, buildAmpStringCommand } from "../src/main/amp/ampProtocol.js";
import { normalizeRundownStory } from "../src/main/mos/mosRundownParser.js";
import { AppController } from "../src/main/appController.js";
import { defaultPlayerState } from "../src/main/playerState.js";
import type { AppSettings, AppUpdate, ChannelId, MosStatus, OpenGearStatus, PersistedState, PlayerState } from "../src/shared/types.js";
import type { LoopController } from "../src/main/loopController.js";
import type { AmpCommandContext } from "../src/main/amp/ampClient.js";
import { assignmentToken, DEFAULT_OPERATOR } from "../src/shared/operator.js";
import type { AutoAssignRequest, PlaylistItem } from "../src/shared/types.js";

const updates = vi.hoisted(() => [] as AppUpdate[]);

describe("4.5 operator transport integration", () => {
  it("assigns downward from selection and rejects a selection change while the dialog is open", () => {
    const { controller, amp } = createController(state());
    controller.setListContext({ mode: "manual", roID: "" });
    controller.selectPlaylistItem("two");
    const request: AutoAssignRequest = {
      mode: "manual",
      roID: "",
      token: assignmentToken(controller.snapshot().state.playlist),
      channels: ["D"],
      fillEmptyOnly: false,
      skipCued: true,
      skipPlaying: true,
      excludeText: "",
      startFromSelected: true,
      selectedItemId: "two"
    };
    controller.selectPlaylistItem("three");
    expect(() => controller.autoAssign(request)).toThrow("Selection changed");
    controller.selectPlaylistItem("two");
    controller.autoAssign(request);
    expect(controller.snapshot().state.playlist.map((i) => i.assignedChannel)).toEqual(["A", "D", "D"]);
    expect(amp.sent).toHaveLength(0);
  });
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
  });
  const row = (id: string, channel: ChannelId = "A"): PlaylistItem => ({
    id,
    clipName: id,
    commandId: id,
    fullPath: id,
    folder: "IMPORTS",
    online: true,
    loop: false,
    assignedChannel: channel,
    state: "idle",
    duration: "00:00:04:00"
  });
  const state = () => ({ playlist: [row("one"), row("two"), row("three", "B")], selectedItemId: "one", selectedFolder: "IMPORTS" });
  const internal = (c: AppController) =>
    c as unknown as {
      players: Record<ChannelId, PlayerState>;
      loops: LoopController;
      clipDurations: Map<string, string>;
      applyTransportStatus(c: ChannelId, p: string): void;
      applyCurrentTime(c: ChannelId, p: string): void;
      syncPlaylistChannelState(c: ChannelId, s: string): void;
    };
  const prepare = (controller: AppController, channel: ChannelId, id: string) => {
    const i = internal(controller);
    i.players[channel] = {
      ...defaultPlayerState(channel),
      connection: "connected",
      currentClip: id,
      loadedPath: id,
      state: "cued",
      repeatMode: 0
    };
    i.clipDurations.set(id, "00:00:04:00");
    vi.spyOn(i.loops, "isLoadedClipConfirmed").mockReturnValue(true);
    vi.spyOn(i.loops, "feedback").mockReturnValue({ repeatMode: 0, loopSource: "amp", loopPending: false, loopTarget: null });
  };
  it("Gang toggles are command-free; only channel Play fans out; list Play advances once", () => {
    const { controller, amp } = createController(state());
    controller.setListContext({ mode: "manual", roID: "" });
    prepare(controller, "A", "one");
    prepare(controller, "B", "three");
    for (const c of ["A", "B", "C"] as const) controller.setGang(c, true);
    expect(amp.sent).toHaveLength(0);
    controller.playChannel("A");
    expect(amp.sent.filter((x) => x.command === AMP.PLAY).map((x) => x.channel)).toEqual(["A", "B"]);
    expect(controller.snapshot().state.selectedItemId).toBe("one");
    expect(controller.snapshot().status.text).toContain("skipped/unready: C");
    amp.sent = [];
    controller.playItem("one");
    expect(amp.sent.filter((x) => x.command === AMP.PLAY).map((x) => x.channel)).toEqual(["A"]);
    expect(controller.snapshot().state.selectedItemId).toBe("two");
    amp.connected.delete("A");
    controller.playItem("two");
    expect(controller.snapshot().state.selectedItemId).toBe("two");
  });
  it("batch changes release active association without transport and reject stale requests", () => {
    const { controller, amp } = createController(state());
    controller.setListContext({ mode: "manual", roID: "" });
    controller.cueItem("one");
    amp.sent = [];
    const request: AutoAssignRequest = {
      mode: "manual",
      roID: "",
      token: assignmentToken(controller.snapshot().state.playlist),
      channels: ["B"],
      fillEmptyOnly: false,
      skipCued: false,
      skipPlaying: false,
      excludeText: ""
    };
    controller.autoAssign(request);
    expect(amp.sent).toHaveLength(0);
    expect(controller.snapshot().players.A.loadedPath).toBe("one");
    expect(controller.snapshot().state.playlist[0]).toMatchObject({ state: "idle", assignedChannel: "B" });
    expect(() => controller.autoAssign(request)).toThrow("List changed");
  });
  it("seeks with OGP, keeps loop/ownership and rejects stale clip requests", async () => {
    let finish: () => void = () => {};
    const ogp = Object.assign(new FakeOpenGear(), {
      canSeek: vi.fn(() => true),
      seekPending: vi.fn(() => false),
      cancelSeek: vi.fn(),
      seek: vi.fn(
        () =>
          new Promise<void>((resolve) => {
            finish = resolve;
          })
      )
    });
    const { controller, amp } = createController(state(), { openGear: ogp });
    prepare(controller, "A", "one");
    controller.cueItem("one");
    prepare(controller, "A", "one");
    amp.sent = [];
    const seeking = controller.seekChannel("A", 500, "one");
    expect(ogp.seek).toHaveBeenCalledWith("A", "one", 99, 100);
    finish();
    expect(await seeking).toEqual({ ok: true, channel: "A", loadedPath: "one", frame: 99, revision: controller.snapshot().revision });
    expect(controller.snapshot().players.A.seekRevision).toBe(controller.snapshot().revision);
    expect(controller.snapshot().players.B.seekRevision).toBeUndefined();
    expect(amp.sent).toHaveLength(0);
    expect(controller.snapshot().players.A).toMatchObject({ state: "cued", loadedPath: "one", timecode: "00:00:03:24" });
    expect(controller.snapshot().state.playlist[0].state).toBe("cued");
    expect(await controller.seekChannel("A", 5, "stale")).toMatchObject({ ok: false });
    expect(ogp.seek).toHaveBeenCalledTimes(1);
  });
  it.each(["A", "B", "C", "D"] as const)(
    "rewinds %s through OGP without AMP/Gang commands and reports confirmation failure",
    async (channel) => {
      const ogp = Object.assign(new FakeOpenGear(), {
        canSeek: vi.fn(() => true),
        seekPending: vi.fn(() => false),
        cancelSeek: vi.fn(),
        seek: vi.fn(async () => {})
      });
      const { controller, amp } = createController(state(), { openGear: ogp });
      prepare(controller, channel, "one");
      internal(controller).players[channel].state = "playing";
      controller.setGang(channel, true);
      controller.setGang(channel === "A" ? "B" : "A", true);
      expect(await controller.seekChannel(channel, 0, "one")).toMatchObject({ ok: true, channel, frame: 0 });
      expect(ogp.seek).toHaveBeenCalledExactlyOnceWith(channel, "one", 0, 100);
      expect(controller.snapshot().players[channel]).toMatchObject({ state: "cued", timecode: "00:00:00:00", gang: true });
      expect(amp.sent).toHaveLength(0);
      internal(controller).players[channel].state = "playing";
      ogp.seek.mockRejectedValueOnce(new Error("confirmation timed out"));
      expect(await controller.seekChannel(channel, 0, "one")).toEqual({ ok: false, message: `Seek on ${channel}: confirmation timed out` });
      expect(controller.snapshot().players[channel].state).toBe("playing");
      expect(amp.sent).toHaveLength(0);
    }
  );
  it("uses actual end feedback to cue the next ready item, and pause cancels it", async () => {
    const { controller, amp } = createController(state(), { settings: { operator: { ...DEFAULT_OPERATOR, autoCueOnEnd: true } } });
    controller.setListContext({ mode: "manual", roID: "" });
    controller.cueItem("one");
    prepare(controller, "A", "one");
    internal(controller).clipDurations.set("two", "00:00:04:00");
    controller.playItem("one");
    internal(controller).applyTransportStatus("A", "0001000000");
    internal(controller).applyCurrentTime("A", "24030000");
    internal(controller).applyTransportStatus("A", "0020000000");
    amp.sent = [];
    await vi.advanceTimersByTimeAsync(2000);
    expect(amp.sent.some((x) => x.label === "cue two")).toBe(true);
    expect(amp.sent.some((x) => x.command === AMP.PLAY)).toBe(false);
    controller.playItem("one");
    internal(controller).applyTransportStatus("A", "0001000000");
    internal(controller).applyCurrentTime("A", "24030000");
    internal(controller).applyTransportStatus("A", "0020000000");
    controller.pauseChannel("A");
    amp.sent = [];
    await vi.advanceTimersByTimeAsync(2000);
    expect(amp.sent.some((x) => x.label === "cue two")).toBe(false);
  });
});

vi.mock("electron", () => ({
  app: {
    getVersion: () => "test"
  },
  BrowserWindow: {
    getAllWindows: () => [{ webContents: { send: (_name: string, update: AppUpdate) => updates.push(update) } }]
  },
  ipcMain: {
    handle: vi.fn()
  }
}));

const settings: AppSettings = {
  triaIp: "192.168.10.42",
  port: 3811,
  workingFolder: "IMPORTS",
  showSkippedStories: false,
  transportPollMs: 500,
  frameRate: 25,
  shortClipThresholdSeconds: 10,
  tallyEnabled: true,
  tallyPort: 8900,
  tallyChannelIds: {
    A: 6,
    B: 7,
    C: 8,
    D: 9
  },
  onAirGuardEnabled: true,
  loggingLevel: "normal",
  shortcuts: {
    play: "Space",
    cue: "Enter",
    loop: "KeyL",
    assignA: "Digit1",
    assignB: "Digit2",
    assignC: "Digit3",
    assignD: "Digit4"
  }
};

class FakeAmp extends EventEmitter {
  sent: Array<{ channel: ChannelId; command: string; label: string; context: AmpCommandContext }> = [];
  cancelInventory = vi.fn();
  cancelDurations = vi.fn();
  cancelLoop = vi.fn();
  connected = new Set<ChannelId>(["A", "B", "C", "D"]);

  send(channel: ChannelId, command: string, label = command.trim(), context: AmpCommandContext = {}): boolean {
    this.sent.push({ channel, command, label, context });
    return true;
  }

  isConnected(channel: ChannelId): boolean {
    return this.connected.has(channel);
  }

  connect(): void {
    return undefined;
  }

  disconnect(): void {
    return undefined;
  }

  queueSize(): number {
    return 0;
  }
}

class FakeTally extends EventEmitter {
  start = vi.fn();
  stop = vi.fn();
}

class FakeOpenGear extends EventEmitter {
  connect = vi.fn();
  disconnect = vi.fn(() => this.status(false, "disconnected"));
  requestInventory = vi.fn();
  requestRepeat = vi.fn();
  status(ready: boolean, state: OpenGearStatus["state"] = ready ? "connected" : "error"): void {
    this.emit("status", { ready, state, endpoint: "192.168.10.42:5254", lastInventoryAt: ready ? new Date().toISOString() : null });
  }
  inventory(paths: string[]): void {
    this.emit("inventory", paths);
    this.status(true);
  }
}

function emptyMosStatus(): MosStatus {
  const endpoint = {
    state: "disconnected" as const,
    lastMessage: ""
  };
  return {
    mediaClient: { ...endpoint },
    mediaListener: { ...endpoint },
    rundownClient: { ...endpoint },
    rundownListener: { ...endpoint },
    lastReceivedType: "",
    lastRundownReceivedType: "",
    lastRundownReceivedAt: "",
    lastAck: "",
    lastError: "",
    debugLog: [],
    availableRundowns: [],
    selectedRundownId: "12",
    selectedRundownSlug: "Evening",
    rundownStories: [],
    loadingRundownId: "",
    lastRundownError: ""
  };
}

class FakeMos {
  status = emptyMosStatus();
  private listeners = new Set<() => void>();

  snapshot(): MosStatus {
    return {
      ...this.status,
      debugLog: [...this.status.debugLog],
      availableRundowns: [...this.status.availableRundowns],
      rundownStories: [...this.status.rundownStories]
    };
  }

  onStatus(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  emitStatus(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }

  connect = vi.fn();
  disconnect = vi.fn();
  requestRundowns = vi.fn(() => true);
  loadRundown = vi.fn(() => true);
  removeOfflineRundown = vi.fn((roID: string) => {
    const rundown = this.status.availableRundowns.find((entry) => entry.roID === roID);
    if (!rundown || rundown.online) {
      return false;
    }
    this.status.availableRundowns = this.status.availableRundowns.filter((entry) => entry.roID !== roID);
    return true;
  });
  getObject = vi.fn(() => null);
  publishItemStatus = vi.fn(() => true);
  updateInventorySnapshot = vi.fn();
  updateSettings = vi.fn();
  prepareForShutdown = vi.fn(async () => undefined);
  prepareForDisconnect = vi.fn(async () => undefined);
  shutdown = vi.fn();
}

function createController(
  state: PersistedState,
  options: {
    settings?: Partial<AppSettings>;
    tally?: FakeTally;
    mos?: FakeMos;
    openGear?: FakeOpenGear;
    stored?: { state: PersistedState };
  } = {}
): {
  controller: AppController;
  amp: FakeAmp;
  logger: { setLevels: ReturnType<typeof vi.fn>; write: ReturnType<typeof vi.fn> };
  tally?: FakeTally;
  mos?: FakeMos;
  stored: { state: PersistedState };
} {
  const amp = new FakeAmp();
  const currentSettings = {
    ...settings,
    ...options.settings,
    shortcuts: {
      ...settings.shortcuts,
      ...options.settings?.shortcuts
    },
    tallyChannelIds: {
      ...settings.tallyChannelIds,
      ...options.settings?.tallyChannelIds
    }
  };
  const stored = options.stored ?? { state };
  const storage = {
    getSettings: () => currentSettings,
    saveSettings: (next: AppSettings) => next,
    getMosItemState: () => ({}),
    saveMosItemState: (value: unknown) => value,
    getState: () => stored.state,
    saveState: (next: PersistedState) => {
      stored.state = next;
      return next;
    }
  };
  const logger = {
    setLevels: vi.fn(),
    write: vi.fn(async () => undefined),
    openFolder: vi.fn(async () => "")
  };

  return {
    controller: new AppController(
      storage as never,
      amp as never,
      logger as never,
      options.tally as never,
      options.mos as never,
      options.openGear as never
    ),
    amp,
    logger,
    tally: options.tally,
    mos: options.mos,
    stored
  };
}

describe("openGear inventory integration", () => {
  const state: PersistedState = { playlist: [], selectedItemId: null, selectedFolder: "IMPORTS" };
  beforeEach(() => {
    vi.useFakeTimers();
    updates.length = 0;
  });
  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
  });
  const reply = (
    amp: FakeAmp,
    code: string,
    payloadHex?: string,
    context = amp.sent.filter((item) => item.context.scope === "inventory").at(-1)?.context
  ) => amp.emit("message", "A", { code, payloadHex, raw: code }, context);

  it("announces inventory deltas without mistaking baselines, unchanged lists or renames", () => {
    const openGear = new FakeOpenGear();
    const { controller } = createController(state, { openGear });
    controller.connect();
    openGear.inventory(["IMPORTS/one"]);
    expect(controller.snapshot().status.text).toBe("Inventory loaded: 1 clips");
    openGear.inventory(["IMPORTS/one", "IMPORTS/two"]);
    expect(controller.snapshot().status.text).toBe("Added new clip: IMPORTS/two");
    const previous = controller.snapshot().status;
    openGear.inventory(["IMPORTS/two", "IMPORTS/one"]);
    expect(controller.snapshot().status).toBe(previous);
    openGear.inventory(["IMPORTS/one", "IMPORTS/renamed"]);
    expect(controller.snapshot().status).toMatchObject({
      text: "Inventory updated: 1 added, 1 removed",
      details: "Added: IMPORTS/renamed\nRemoved: IMPORTS/two"
    });
    openGear.inventory(["IMPORTS/one"]);
    expect(controller.snapshot().status.text).toBe("Removed clip: IMPORTS/renamed");
    ampWarning(controller);
    openGear.inventory([]);
    expect(controller.snapshot().status.level).toBe("warn");
  });

  function ampWarning(controller: AppController): void {
    controller.cueItem("missing");
  }

  it("synchronizes active Manual loop displays without overwriting preferences or unrelated rows", () => {
    const openGear = new FakeOpenGear(),
      mos = new FakeMos();
    mos.status.rundownStories = [{ storyID: "s1", storySlug: "Test", storyNum: "1", skipped: false, raw: {} }];
    const item = (id: string) => ({
      id,
      clipName: id,
      commandId: id,
      folder: "IMPORTS",
      fullPath: `V:/IMPORTS/${id}`,
      online: true,
      loop: false,
      assignedChannel: "A" as const,
      state: "idle" as const
    });
    const { controller, amp, stored } = createController({ ...state, playlist: [item("TEST"), item("OTHER")] }, { openGear, mos });
    controller.connect();
    openGear.inventory(["IMPORTS/TEST", "IMPORTS/OTHER"]);
    controller.cueItem("TEST");
    const cue = amp.sent.findLast((entry) => entry.context.scope === "loop-cue")!.context;
    reply(amp, AMP.ID_LOADED_RETURN, "000454455354", cue);
    reply(amp, "7f20", "008181810000000000000000000000", cue);
    const loop = amp.sent.findLast((entry) => entry.command === AMP.LOOP_OFF)!;
    reply(amp, AMP.ACK, undefined, loop.context);
    openGear.emit("repeat", { channel: "A", clipPath: "IMPORTS/TEST", repeat: 0 });
    const before = amp.sent.filter((entry) => entry.command === AMP.LOOP_ON).length;
    controller.setLoop("OTHER", true);
    expect(amp.sent.filter((entry) => entry.command === AMP.LOOP_ON)).toHaveLength(before);
    controller.setLoop("TEST", true);
    expect(amp.sent.at(-1)?.command).toBe(AMP.LOOP_ON);
    reply(amp, AMP.ACK, undefined, amp.sent.at(-1)!.context);
    openGear.emit("repeat", { channel: "A", clipPath: "IMPORTS/TEST", repeat: 1 });
    expect(controller.snapshot().state.playlist[0]).toMatchObject({ loop: true, loopFeedback: { repeatMode: 1, loopPending: false } });
    reply(amp, AMP.ACK, undefined, amp.sent.at(-1)!.context);
    openGear.emit("repeat", { channel: "A", clipPath: "IMPORTS/TEST", repeat: 0 });
    expect(controller.snapshot().state.playlist[0]).toMatchObject({ loop: true, loopFeedback: { repeatMode: 0 } });
    expect(stored.state.playlist[0].loop).toBe(true);
    expect(stored.state.playlist[0].loopFeedback).toBeUndefined();
    vi.advanceTimersByTime(16);
    updates.length = 0;
    reply(amp, "7404", "01000000", {});
    vi.advanceTimersByTime(16);
    expect(updates.every((update) => !update.state?.playlist && !update.newsroom?.items)).toBe(true);
  });

  it("keeps duration caches separate for exact IDs with different boundary spaces", () => {
    const openGear = new FakeOpenGear();
    const { controller, amp } = createController(state, { openGear });
    controller.connect();
    openGear.inventory(["IMPORTS\\ test", "IMPORTS\\test"]);
    expect(amp.sent.at(-1)?.command).toBe(buildAmpStringCommand(" test", AMP.ID_DURATION_REQUEST));
    reply(amp, AMP.ID_DURATION_RETURN, "05000000", amp.sent.at(-1)!.context);
    expect(amp.sent.at(-1)?.command).toBe(buildAmpStringCommand("test", AMP.ID_DURATION_REQUEST));
    reply(amp, AMP.ID_DURATION_RETURN, "10000000", amp.sent.at(-1)!.context);
    expect(controller.snapshot().inventory.clips.map((clip) => clip.duration)).toEqual(["00:00:00:05", "00:00:00:10"]);
    controller.refreshInventory();
    expect(controller.snapshot().inventory.clips.map((clip) => clip.duration)).toEqual(["00:00:00:05", "00:00:00:10"]);
    expect(amp.sent.at(-1)?.label).toBe("duration  test");
  });

  it("keeps healthy openGear free of AMP enumeration and emits no data patches for identical or reordered lists", () => {
    const openGear = new FakeOpenGear();
    const { controller, amp } = createController(state, { openGear });
    controller.connect();
    openGear.inventory(["IMPORTS\\one", "IMPORTS\\two"]);
    vi.advanceTimersByTime(16);
    updates.length = 0;
    openGear.inventory(["IMPORTS\\two", "IMPORTS\\one"]);
    vi.advanceTimersByTime(60000);
    expect(amp.sent.filter((entry) => entry.context.scope === "inventory")).toEqual([]);
    expect(updates.every((update) => !update.inventory?.clips && !update.newsroom?.items && !update.state?.playlist)).toBe(true);
    expect(amp.sent.some((entry) => /a012/i.test(entry.command))).toBe(false);
  });

  it("falls back immediately on failure, does not overlap, and repeats 30 seconds after fallback begins", () => {
    const openGear = new FakeOpenGear();
    const { controller, amp } = createController(state, { openGear });
    controller.connect();
    vi.advanceTimersByTime(5000);
    expect(controller.snapshot().inventory).toMatchObject({ source: "amp", loading: true, stale: true });
    const initial = amp.sent.filter((entry) => entry.context.scope === "inventory");
    expect(initial).toHaveLength(1);
    expect(initial[0].channel).toBe("A");
    vi.advanceTimersByTime(30000);
    expect(amp.sent.filter((entry) => entry.context.scope === "inventory")).toHaveLength(1);
    reply(amp, AMP.ACK);
    reply(amp, AMP.NO_MORE_ID);
    vi.advanceTimersByTime(29999);
    expect(controller.snapshot().inventory.loading).toBe(false);
    vi.advanceTimersByTime(1);
    expect(controller.snapshot().inventory.loading).toBe(true);
  });

  it("validates recovery, cancels queued enumeration, rejects late results and preserves duration/transport requests", () => {
    const openGear = new FakeOpenGear();
    const { controller, amp } = createController(state, { openGear });
    controller.connect();
    openGear.status(false);
    const old = amp.sent.at(-1)!.context;
    openGear.status(false, "connected");
    expect(controller.snapshot().inventory.source).toBe("amp");
    openGear.inventory(["IMPORTS\\test"]);
    reply(amp, AMP.NO_MORE_ID, undefined, old);
    expect(controller.snapshot().inventory).toMatchObject({ source: "opengear", stale: false, clips: [{ name: "test" }] });
    expect(amp.cancelInventory).toHaveBeenCalled();
    expect(amp.cancelDurations).not.toHaveBeenCalled();
    expect(amp.sent.some((entry) => entry.label === "duration test")).toBe(true);
    const scans = amp.sent.filter((entry) => entry.context.scope === "inventory").length;
    vi.advanceTimersByTime(60000);
    expect(amp.sent.filter((entry) => entry.context.scope === "inventory")).toHaveLength(scans);
    expect(amp.sent.some((entry) => entry.label === "timecode D")).toBe(true);
  });

  it("retains stale inventory after failures and intentional disconnect, including reconnecting to the same target", () => {
    const openGear = new FakeOpenGear();
    const { controller, amp } = createController(state, { openGear });
    controller.connect();
    openGear.inventory(["IMPORTS\\test"]);
    openGear.status(false);
    reply(amp, AMP.NAK);
    expect(controller.snapshot().inventory).toMatchObject({ stale: true, clips: [{ name: "test" }] });
    controller.disconnect();
    const count = amp.sent.length;
    vi.advanceTimersByTime(60000);
    expect(amp.sent).toHaveLength(count);
    expect(controller.snapshot().inventory).toMatchObject({ source: "none", stale: true, clips: [{ name: "test" }] });
    controller.connect();
    openGear.inventory(["IMPORTS\\test"]);
    expect(controller.snapshot().inventory.stale).toBe(false);
  });

  it("scopes duration caches to folders, discards late durations and resumes after a duration timeout", () => {
    const openGear = new FakeOpenGear();
    const { controller, amp } = createController(state, { openGear });
    controller.connect();
    openGear.inventory(["IMPORTS\\same", "OTHER\\same", "OTHER\\second"]);
    const old = amp.sent.find((item) => item.context.scope === "duration")!.context;
    controller.saveSettings({ ...controller.snapshot().settings, workingFolder: "OTHER" });
    reply(amp, AMP.ID_DURATION_RETURN, "05000000", old);
    expect(controller.snapshot().inventory.clips[0].duration).toBeUndefined();
    const current = amp.sent.filter((item) => item.context.scope === "duration").at(-1)!.context;
    amp.emit("timeout", "A", current);
    expect(amp.sent.at(-1)!.label).toBe("duration second");
    reply(amp, AMP.ID_DURATION_RETURN, "10000000", amp.sent.at(-1)!.context);
    expect(controller.snapshot().inventory.clips[1].duration).toBe("00:00:00:10");
    controller.refreshInventory();
    expect(openGear.requestInventory).toHaveBeenCalledOnce();
    expect(amp.sent.at(-1)!.label).toBe("duration same");
  });

  it("publishes timecode-only patches without inventory/rundown data and selection without replacing rows", () => {
    const { controller, amp } = createController({
      ...state,
      playlist: [
        {
          id: "one",
          clipName: "one",
          commandId: "one",
          fullPath: "V:/IMPORTS/one",
          folder: "IMPORTS",
          online: true,
          loop: false,
          assignedChannel: "A",
          state: "idle"
        }
      ]
    });
    controller.getSnapshot();
    updates.length = 0;
    controller.selectPlaylistItem("one");
    expect(updates.at(-1)?.state).toEqual({ selectedItemId: "one" });
    reply(amp, AMP.ID_LOADED_RETURN, "00036f6e65", {});
    vi.advanceTimersByTime(16);
    updates.length = 0;
    reply(amp, "7404", "01000000", {});
    vi.advanceTimersByTime(16);
    expect(updates).toHaveLength(1);
    expect(updates[0].players?.A.timecode).toBe("00:00:00:01");
    expect(updates[0].inventory).toBeUndefined();
    expect(updates[0].newsroom).toBeUndefined();
    expect(updates[0].state).toBeUndefined();
  });
});

describe("AppController transport state", () => {
  it("keeps an ejected channel Idle through sticky cue/play flags and stale cue replies", () => {
    const { controller, amp } = createController({
      selectedFolder: "IMPORTS",
      selectedItemId: "1",
      playlist: [
        {
          id: "1",
          clipName: "CLIP",
          commandId: "CLIP",
          folder: "IMPORTS",
          fullPath: "IMPORTS/CLIP",
          online: true,
          loop: false,
          assignedChannel: "A",
          state: "idle"
        }
      ]
    });
    controller.cueItem("1");
    const stale = amp.sent.findLast((message) => message.context.scope === "loop-cue")!.context;
    controller.ejectChannel("A");
    const sent = amp.sent.length;
    for (let index = 0; index < 6; index++) {
      amp.emit("message", "A", { code: "7f20", payloadHex: "0020010000" });
      expect(controller.snapshot().players.A.state).toBe("idle");
      amp.emit("message", "A", { code: AMP.NO_ID_LOADED_RETURN });
      amp.emit("message", "A", { code: "7f20", payloadHex: "0001010000" });
      amp.emit("message", "A", { code: AMP.ID_LOADED_RETURN, payloadHex: "0004434c4950" }, stale);
      expect(controller.snapshot().players.A).toMatchObject({ state: "idle", currentClip: "", loadedPath: "" });
    }
    expect(amp.sent).toHaveLength(sent);
    expect(controller.snapshot().state.playlist[0].state).toBe("idle");
    controller.cueItem("1");
    const fresh = amp.sent.findLast((message) => message.context.scope === "loop-cue")!.context;
    amp.emit("message", "A", { code: AMP.ID_LOADED_RETURN, payloadHex: "0004434c4950" }, fresh);
    amp.emit("message", "A", { code: "7f20", payloadHex: "0001000000" });
    expect(controller.snapshot().players.A.state).toBe("playing");
    amp.emit("message", "A", { code: "7f20", payloadHex: "0020010000" });
    expect(controller.snapshot().players.A.state).toBe("cued");
  });
  it("projects only the confirmed loaded clip's exact cached duration without commands or persistence", () => {
    const { controller, amp, stored } = createController({ playlist: [], selectedItemId: null, selectedFolder: "IMPORTS" });
    const internal = controller as unknown as {
      players: Record<ChannelId, PlayerState>;
      clipDurations: Map<string, string>;
      loops: LoopController;
    };
    internal.players.A = { ...defaultPlayerState("A"), connection: "connected", currentClip: "CLIP", loadedPath: " CLIP " };
    internal.clipDurations.set(" CLIP ", "00:00:10:00");
    internal.clipDurations.set("CLIP", "00:00:20:00");
    expect(controller.snapshot().players.A.clipDuration).toBeNull();
    internal.loops.loaded("A", " CLIP ");
    expect(controller.snapshot().players.A.clipDuration).toBe("00:00:10:00");
    internal.players.A = { ...internal.players.A, loadedPath: "OTHER", currentClip: "OTHER" };
    expect(controller.snapshot().players.A.clipDuration).toBeNull();
    internal.loops.loaded("A", "OTHER");
    expect(controller.snapshot().players.A.clipDuration).toBeNull();
    internal.clipDurations.set("OTHER", "00:00:30:00");
    expect(controller.snapshot().players.A.clipDuration).toBe("00:00:30:00");
    internal.players.A = { ...internal.players.A, connection: "disconnected" };
    expect(controller.snapshot().players.A.clipDuration).toBeNull();
    internal.players.A = { ...internal.players.A, connection: "connected", loadedPath: "", currentClip: "" };
    expect(controller.snapshot().players.A.clipDuration).toBeNull();
    expect(amp.sent).toEqual([]);
    expect(JSON.stringify(stored.state)).not.toContain("clipDuration");
  });
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  it("queues cue before play when playing an idle item", () => {
    const { controller, amp } = createController({
      selectedFolder: "IMPORTS",
      selectedItemId: "1",
      playlist: [
        {
          id: "1",
          clipName: "TEST",
          folder: "IMPORTS",
          fullPath: "V:/IMPORTS/TEST",
          commandId: "TEST",
          online: true,
          loop: false,
          assignedChannel: "A",
          state: "idle"
        }
      ]
    });

    controller.playItem("1");
    expect(
      amp.sent
        .filter((entry) => entry.context.scope !== "loop-cue")
        .map((entry) => entry.label)
        .slice(0, 2)
    ).toEqual(["cue TEST", "play TEST"]);
    expect(amp.sent.map((entry) => entry.label)).toContain("duration TEST");
    expect(controller.snapshot().state.playlist[0]).toMatchObject({ state: "playing" });
  });

  it.each([" TEST", "TEST "])("preserves the exact Tria ID for manual cue and duration commands (%j)", (exactCommandId) => {
    const { controller, amp } = createController({
      selectedFolder: "IMPORTS",
      selectedItemId: "1",
      playlist: [
        {
          id: "1",
          clipName: "TEST",
          folder: "IMPORTS",
          fullPath: `V:/IMPORTS/${exactCommandId}`,
          commandId: exactCommandId,
          online: true,
          loop: false,
          assignedChannel: "A",
          state: "idle"
        }
      ]
    });
    const internals = controller as unknown as {
      handleAmpMessage: (channel: ChannelId, code: string, payloadHex?: string) => void;
      players: Record<ChannelId, ReturnType<typeof defaultPlayerState>>;
    };

    controller.playItem("1");

    expect(amp.sent[0]).toMatchObject({
      label: `cue ${exactCommandId}`,
      command: buildAmpStringCommand(exactCommandId, AMP.LOAD_CLIP)
    });
    expect(amp.sent.find((entry) => entry.label === `duration ${exactCommandId}`)).toMatchObject({
      label: `duration ${exactCommandId}`,
      command: buildAmpStringCommand(exactCommandId, AMP.ID_DURATION_REQUEST)
    });

    internals.players.A.timecode = "00:00:00:00";
    internals.handleAmpMessage("A", AMP.ID_DURATION_RETURN, "05000000");
    expect(controller.snapshot().players.A.remaining).toBe("00:00:00:05");
  });

  it("inhibits offline cue without sending AMP commands", () => {
    const { controller, amp } = createController({
      selectedFolder: "IMPORTS",
      selectedItemId: "1",
      playlist: [
        {
          id: "1",
          clipName: "TEST",
          folder: "IMPORTS",
          fullPath: "V:/IMPORTS/TEST",
          commandId: "TEST",
          online: false,
          loop: false,
          assignedChannel: "A",
          state: "idle"
        }
      ]
    });

    controller.cueItem("1");
    expect(amp.sent).toEqual([]);
    expect(controller.snapshot().status).toMatchObject({ level: "warn" });
  });

  it("removes only offline Octopus rundowns on operator request", () => {
    const mos = new FakeMos();
    mos.status.availableRundowns = [
      { roID: "online", roSlug: "Online", receivedAt: "2026-07-11T10:00:00.000Z", online: true },
      { roID: "offline", roSlug: "Offline", receivedAt: "2026-07-11T10:00:00.000Z", online: false }
    ];
    const stored: { state: PersistedState } = {
      state: { selectedFolder: "IMPORTS", selectedItemId: null, playlist: [] }
    };
    const { controller } = createController(stored.state, { mos, stored });

    controller.removeOfflineMosRundown("online");
    expect(mos.status.availableRundowns.map((rundown) => rundown.roID)).toEqual(["online", "offline"]);
    expect(controller.snapshot().status).toMatchObject({ level: "warn" });

    controller.removeOfflineMosRundown("offline");
    expect(mos.status.availableRundowns.map((rundown) => rundown.roID)).toEqual(["online"]);
    expect(controller.snapshot().status).toMatchObject({ level: "info" });
  });

  it("eject clears channel playlist states", () => {
    const { controller } = createController({
      selectedFolder: "IMPORTS",
      selectedItemId: "1",
      playlist: [
        {
          id: "1",
          clipName: "ONE",
          folder: "IMPORTS",
          fullPath: "V:/IMPORTS/ONE",
          commandId: "ONE",
          online: true,
          loop: false,
          assignedChannel: "A",
          state: "playing"
        },
        {
          id: "2",
          clipName: "TWO",
          folder: "IMPORTS",
          fullPath: "V:/IMPORTS/TWO",
          commandId: "TWO",
          online: true,
          loop: false,
          assignedChannel: "A",
          state: "cued"
        }
      ]
    });

    controller.ejectChannel("A");
    expect(controller.snapshot().state.playlist.map((item) => item.state)).toEqual(["idle", "idle"]);
  });

  it("normalizes loaded IDs before duration requests and suppresses retries after 8017", () => {
    const { controller, amp } = createController({
      selectedFolder: "IMPORTS",
      selectedItemId: null,
      playlist: []
    });
    const controllerInternals = controller as unknown as {
      handleAmpMessage: (channel: ChannelId, code: string, payloadHex?: string) => void;
      players: Record<ChannelId, ReturnType<typeof defaultPlayerState>>;
    };

    controllerInternals.handleAmpMessage("A", AMP.ID_LOADED_RETURN, "000D5C494D504F5254535C54455354");

    expect(controller.snapshot().players.A).toMatchObject({
      currentClip: "TEST",
      loadedPath: "TEST"
    });
    expect(amp.sent.at(-1)).toMatchObject({
      channel: "A",
      label: "duration TEST",
      command: buildAmpStringCommand("TEST", AMP.ID_DURATION_REQUEST)
    });

    controllerInternals.handleAmpMessage("A", AMP.ID_DURATION_NOT_FOUND_RETURN);
    controllerInternals.handleAmpMessage("A", AMP.ID_LOADED_RETURN, "000454455354");

    expect(amp.sent.filter((entry) => entry.label === "duration TEST")).toHaveLength(1);
  });

  it("queues inventory duration requests and applies returned durations to inventory and playlist", () => {
    const { controller, amp } = createController({
      selectedFolder: "IMPORTS",
      selectedItemId: "1",
      playlist: [
        {
          id: "1",
          clipName: "ONE",
          folder: "IMPORTS",
          fullPath: "V:/IMPORTS/ONE",
          commandId: "ONE",
          online: true,
          loop: false,
          assignedChannel: null,
          state: "idle"
        }
      ]
    });
    const controllerInternals = controller as unknown as {
      handleAmpMessage: (channel: ChannelId, code: string, payloadHex?: string) => void;
    };

    (controller as unknown as { folderLoad: unknown }).folderLoad = {
      candidates: ["IMPORTS"],
      index: 0,
      requestedFolder: "IMPORTS",
      currentClipCount: 0,
      clips: []
    };
    controllerInternals.handleAmpMessage("A", AMP.ID_RETURN, "00034F4E45000354574F");
    controllerInternals.handleAmpMessage("A", AMP.NO_MORE_ID);

    expect(amp.sent.filter((entry) => entry.label.startsWith("duration ")).map((entry) => entry.label)).toEqual(["duration ONE"]);

    controllerInternals.handleAmpMessage("A", AMP.ID_DURATION_RETURN, "05000000");

    expect(controller.snapshot().inventory.clips[0]).toMatchObject({ name: "ONE", duration: "00:00:00:05" });
    expect(controller.snapshot().state.playlist[0]).toMatchObject({ clipName: "ONE", duration: "00:00:00:05" });
    expect(amp.sent.filter((entry) => entry.label.startsWith("duration ")).map((entry) => entry.label)).toEqual([
      "duration ONE",
      "duration TWO"
    ]);
  });

  it("marks the channel matching the current TSL source as on-air", () => {
    const { controller } = createController({
      selectedFolder: "IMPORTS",
      selectedItemId: null,
      playlist: []
    });
    const controllerInternals = controller as unknown as {
      applyTallySource: (sourceId: number | null) => void;
    };

    controllerInternals.applyTallySource(8);

    expect(controller.snapshot().players.A.onAir).toBe(false);
    expect(controller.snapshot().players.C.onAir).toBe(true);

    controllerInternals.applyTallySource(6);

    expect(controller.snapshot().players.A.onAir).toBe(true);
    expect(controller.snapshot().players.C.onAir).toBe(false);
  });

  it("allows list cue while a channel is on-air", () => {
    const { controller, amp } = createController({
      selectedFolder: "IMPORTS",
      selectedItemId: "1",
      playlist: [
        {
          id: "1",
          clipName: "ONE",
          folder: "IMPORTS",
          fullPath: "V:/IMPORTS/ONE",
          commandId: "ONE",
          online: true,
          loop: false,
          assignedChannel: "A",
          state: "idle"
        }
      ]
    });
    const controllerInternals = controller as unknown as {
      applyTallySource: (sourceId: number | null) => void;
    };

    controllerInternals.applyTallySource(6);
    controller.cueItem("1");

    expect(amp.sent.map((entry) => entry.label)).toContain("cue ONE");
    expect(controller.snapshot().state.playlist[0]).toMatchObject({ state: "cued" });
  });

  it("allows list play while a channel is on-air", () => {
    const { controller, amp } = createController({
      selectedFolder: "IMPORTS",
      selectedItemId: "1",
      playlist: [
        {
          id: "1",
          clipName: "ONE",
          folder: "IMPORTS",
          fullPath: "V:/IMPORTS/ONE",
          commandId: "ONE",
          online: true,
          loop: false,
          assignedChannel: "A",
          state: "idle"
        }
      ]
    });
    const controllerInternals = controller as unknown as {
      applyTallySource: (sourceId: number | null) => void;
      players: Record<ChannelId, ReturnType<typeof defaultPlayerState>>;
    };

    controllerInternals.applyTallySource(6);
    controllerInternals.players.A = {
      ...controllerInternals.players.A,
      currentClip: "ONE",
      loadedPath: "ONE"
    };

    controller.playItem("1");

    expect(amp.sent.filter((entry) => entry.context.scope !== "loop-cue").map((entry) => entry.label)).toEqual([
      "cue ONE",
      "play ONE",
      "duration ONE"
    ]);
    expect(controller.snapshot().state.playlist[0]).toMatchObject({ state: "playing" });
  });

  it("allows list play to cue and play a different idle line while on-air", () => {
    const { controller, amp } = createController({
      selectedFolder: "IMPORTS",
      selectedItemId: "2",
      playlist: [
        {
          id: "2",
          clipName: "TWO",
          folder: "IMPORTS",
          fullPath: "V:/IMPORTS/TWO",
          commandId: "TWO",
          online: true,
          loop: false,
          assignedChannel: "A",
          state: "idle"
        }
      ]
    });
    const controllerInternals = controller as unknown as {
      applyTallySource: (sourceId: number | null) => void;
      players: Record<ChannelId, ReturnType<typeof defaultPlayerState>>;
    };

    controllerInternals.applyTallySource(6);
    controllerInternals.players.A = {
      ...controllerInternals.players.A,
      currentClip: "ONE",
      loadedPath: "ONE"
    };

    controller.playItem("2");

    expect(amp.sent.filter((entry) => entry.context.scope !== "loop-cue").map((entry) => entry.label)).toEqual([
      "cue TWO",
      "play TWO",
      "duration TWO"
    ]);
    expect(controller.snapshot().state.playlist[0]).toMatchObject({ state: "playing" });
  });

  it("allows list cue and play when OnAir Guard is disabled", () => {
    const { controller, amp } = createController(
      {
        selectedFolder: "IMPORTS",
        selectedItemId: "1",
        playlist: [
          {
            id: "1",
            clipName: "ONE",
            folder: "IMPORTS",
            fullPath: "V:/IMPORTS/ONE",
            commandId: "ONE",
            online: true,
            loop: false,
            assignedChannel: "A",
            state: "idle"
          }
        ]
      },
      { settings: { onAirGuardEnabled: false } }
    );
    const controllerInternals = controller as unknown as {
      applyTallySource: (sourceId: number | null) => void;
    };

    controllerInternals.applyTallySource(6);
    controller.cueItem("1");
    controller.playItem("1");

    expect(amp.sent.map((entry) => entry.label)).toContain("cue ONE");
    expect(amp.sent.map((entry) => entry.label)).toContain("play ONE");
  });

  it("keeps manual channel controls available while the channel is on-air", () => {
    const { controller, amp } = createController({
      selectedFolder: "IMPORTS",
      selectedItemId: null,
      playlist: []
    });
    const controllerInternals = controller as unknown as {
      applyTallySource: (sourceId: number | null) => void;
      players: Record<ChannelId, PlayerState>;
      loops: LoopController;
    };

    controllerInternals.players.A = {
      ...defaultPlayerState("A"),
      loadedPath: "ONE",
      currentClip: "ONE",
      connection: "connected",
      state: "cued"
    };
    vi.spyOn(controllerInternals.loops, "isLoadedClipConfirmed").mockReturnValue(true);
    controllerInternals.applyTallySource(6);
    controller.playChannel("A");
    controller.pauseChannel("A");
    controller.setChannelLoop("A", true);
    controller.ejectChannel("A");

    expect(amp.sent.map((entry) => entry.label)).toEqual(["play A", "pause A", "loop A on", "eject A"]);
  });

  it("starts and stops the TSL listener from settings", () => {
    const tally = new FakeTally();
    const { controller } = createController(
      {
        selectedFolder: "IMPORTS",
        selectedItemId: null,
        playlist: []
      },
      { tally }
    );

    expect(tally.start).toHaveBeenCalledTimes(1);
    expect(controller.snapshot().tally.enabled).toBe(true);

    controller.saveSettings({ ...settings, tallyEnabled: false });

    expect(tally.stop).toHaveBeenCalledTimes(1);
    expect(controller.snapshot().tally).toMatchObject({
      enabled: false,
      listening: false,
      clientCount: 0
    });
  });

  it("tracks TSL client status and keeps only relevant incoming messages", () => {
    const tally = new FakeTally();
    const { controller } = createController(
      {
        selectedFolder: "IMPORTS",
        selectedItemId: null,
        playlist: []
      },
      { tally }
    );

    tally.emit("status", {
      listening: true,
      clientCount: 1,
      port: 8900,
      text: "TSL connected"
    });
    tally.emit("source", 32, "032:OTHER", "on-air", "sync-message");
    tally.emit("source", 6, "006:VTR-A", "on-air", "update");
    tally.emit("source", 7, "VTR-B", "off-air", "sync-message");

    expect(controller.snapshot().tally).toMatchObject({
      enabled: true,
      listening: true,
      clientCount: 1
    });
    expect(controller.snapshot().tally.recentMessages).toEqual([
      expect.objectContaining({
        channel: "B",
        sourceId: 7,
        state: "off-air",
        kind: "sync-message",
        text: "VTR-B"
      }),
      expect.objectContaining({
        channel: "A",
        sourceId: 6,
        state: "on-air",
        kind: "update",
        text: "006:VTR-A"
      })
    ]);
    expect(controller.snapshot().players.A.onAir).toBe(true);
  });

  it("clears live TSL messages without changing tally settings", () => {
    const tally = new FakeTally();
    const { controller } = createController(
      {
        selectedFolder: "IMPORTS",
        selectedItemId: null,
        playlist: []
      },
      { tally }
    );

    tally.emit("source", 6, "006:VTR-A", "on-air", "update");
    expect(controller.snapshot().tally.recentMessages).toHaveLength(1);

    controller.clearTallyMessages();

    expect(controller.snapshot().tally.recentMessages).toEqual([]);
    expect(controller.snapshot().settings.tallyEnabled).toBe(true);
  });

  it("logs parsed AMP messages only in debug logging mode", () => {
    const { amp, logger } = createController({
      selectedFolder: "IMPORTS",
      selectedItemId: null,
      playlist: []
    });

    amp.emit("message", "A", { code: AMP.ACK, kind: "ack", raw: "1001" });

    expect(logger.write).not.toHaveBeenCalledWith("INFO", expect.stringContaining("Parsed AMP"), expect.anything());

    const debug = createController(
      {
        selectedFolder: "IMPORTS",
        selectedItemId: null,
        playlist: []
      },
      { settings: { loggingLevel: "debug" } }
    );

    debug.amp.emit("message", "A", { code: AMP.ACK, kind: "ack", raw: "1001" });

    expect(debug.logger.write).toHaveBeenCalledWith("INFO", "Parsed AMP 1001 on A", expect.objectContaining({ raw: "1001" }), "amp");
  });
  it("ignores custom columns, story-title clip matches and legacy cached fields without issuing commands", () => {
    const mos = new FakeMos(),
      openGear = new FakeOpenGear();
    const story = (channel: string, clip: string) =>
      normalizeRundownStory({
        storyID: "s1",
        storySlug: "MATCH",
        storyNum: "1",
        mosExternalMetadata: { mosPayload: { octext_payloadStoryExtra: { cols: { col17: channel, col18: clip } } } }
      })!;
    mos.status.rundownStories = [story("A", "MATCH"), normalizeRundownStory({ storyID: "empty", storySlug: "No clip" })!];
    const { controller, amp } = createController({ selectedFolder: "IMPORTS", selectedItemId: null, playlist: [] }, { mos, openGear });
    controller.connect();
    openGear.inventory(["IMPORTS/MATCH"]);
    controller.selectNewsroomStory("s1");
    vi.advanceTimersByTime(16);
    const before = controller.snapshot().newsroom;
    amp.sent.length = 0;
    mos.status.rundownStories = [
      { ...story("D", "DIFFERENT"), mosVtrChannel: "C", mosClipName: "MATCH" } as never,
      mos.status.rundownStories[1]
    ];
    mos.emitStatus();
    vi.advanceTimersByTime(16);
    expect(controller.snapshot().newsroom).toBe(before);
    expect(before.items).toEqual([]);
    expect(amp.sent).toEqual([]);
    for (const name of ["syncNewsroomStoryChannel"]) expect(controller).not.toHaveProperty(name);
    mos.status.rundownStories = [{ ...mos.status.rundownStories[0], storyNum: "9", storySlug: "Renamed" }];
    mos.emitStatus();
    expect(controller.snapshot().newsroom.items).toEqual([]);
  });
  it("applies object cue preferences only after matching AMP loaded and ready feedback", () => {
    const mos = new FakeMos();
    const media = { objID: "o1", objSlug: "CLIP", objAir: "READY", objDur: 500 };
    mos.getObject = vi.fn(() => media) as never;
    mos.status.rundownStories = [
      normalizeRundownStory({
        storyID: "s1",
        storySlug: "Story",
        storyNum: "1",
        item: { itemID: "i1", objID: "o1", objSlug: "CLIP", mosID: "ABSMOS" }
      })!
    ];
    const { controller, amp } = createController({ selectedFolder: "IMPORTS", selectedItemId: null, playlist: [] }, { mos });
    const internals = controller as unknown as { inventory: { clips: Array<Record<string, unknown>> } };
    internals.inventory.clips = [
      { id: "CLIP", name: "CLIP", folder: "IMPORTS", fullPath: "V:/IMPORTS/CLIP", commandId: "CLIP", online: true }
    ];
    const target = controller.snapshot().newsroom.items[0];
    controller.assignNewsroomStoryChannel(target, "A");
    controller.setNewsroomStoryLoop(target, true);
    controller.cueNewsroomStory(target);
    expect(amp.sent.some((message) => message.command === AMP.LOOP_ON)).toBe(false);
    const context = amp.sent.findLast((message) => message.context.scope === "loop-cue")!.context;
    amp.emit("message", "A", { code: AMP.ID_LOADED_RETURN, payloadHex: "0004434c4950" }, context);
    amp.emit("message", "A", { code: "7f20", payloadHex: "008181810000000000000000000000" }, context);
    expect(amp.sent.some((message) => message.command === AMP.LOOP_ON)).toBe(true);
    expect(controller.snapshot().newsroom.items[0].loopFeedback?.loopPending).toBe(true);
  });
  it("cancels an obsolete object cue preference when its local channel is cleared", () => {
    const mos = new FakeMos();
    mos.getObject = vi.fn(() => ({ objID: "o1", objSlug: "CLIP", objAir: "READY", objDur: 500 })) as never;
    mos.status.rundownStories = [
      normalizeRundownStory({ storyID: "s1", item: { itemID: "i1", objID: "o1", objSlug: "CLIP", mosID: "ABSMOS" } })!
    ];
    const { controller, amp } = createController({ selectedFolder: "IMPORTS", selectedItemId: null, playlist: [] }, { mos });
    (controller as unknown as { inventory: { clips: Array<unknown> } }).inventory.clips = [
      { id: "CLIP", name: "CLIP", folder: "IMPORTS", fullPath: "V:/IMPORTS/CLIP", commandId: "CLIP", online: true }
    ];
    const target = controller.snapshot().newsroom.items[0];
    controller.assignNewsroomStoryChannel(target, "A");
    controller.setNewsroomStoryLoop(target, true);
    controller.cueNewsroomStory(target);
    const context = amp.sent.findLast((message) => message.context.scope === "loop-cue")!.context;
    controller.assignNewsroomStoryChannel(target, "A");
    amp.emit("message", "A", { code: AMP.ID_LOADED_RETURN, payloadHex: "0004434c4950" }, context);
    amp.emit("message", "A", { code: "7f20", payloadHex: "008181810000000000000000000000" }, context);
    expect(amp.sent.some((message) => message.command === AMP.LOOP_ON)).toBe(false);
    expect(controller.snapshot().newsroom.items[0]).toMatchObject({ assignedChannel: null, state: "idle" });
  });

  it("waits for MOS shutdown preparation before disconnecting MOS and reuses the close promise", async () => {
    const mos = new FakeMos();
    let finish: () => void = () => {};
    mos.prepareForShutdown.mockReturnValue(
      new Promise<void>((resolve) => {
        finish = resolve;
      })
    );
    const { controller, amp } = createController({ playlist: [], selectedItemId: null, selectedFolder: "" }, { mos });
    const disconnect = vi.spyOn(amp, "disconnect");
    const closing = controller.shutdown();
    expect(controller.shutdown()).toBe(closing);
    expect(disconnect).toHaveBeenCalledOnce();
    expect(mos.shutdown).not.toHaveBeenCalled();
    finish();
    await closing;
    expect(mos.prepareForShutdown).toHaveBeenCalledOnce();
    expect(mos.shutdown).toHaveBeenCalledOnce();
  });

  it("waits for final MOS disconnect updates once without touching Tria and blocks reconnect until finished", async () => {
    const mos = new FakeMos();
    let finish!: () => void;
    mos.prepareForDisconnect.mockReturnValue(new Promise<void>((resolve) => (finish = resolve)));
    const { controller, amp } = createController({ playlist: [], selectedItemId: null, selectedFolder: "" }, { mos });
    const disconnectAmp = vi.spyOn(amp, "disconnect");
    const request = controller.disconnectMos();
    expect(controller.disconnectMos()).toBe(request);
    controller.connectMos();
    expect(mos.connect).not.toHaveBeenCalled();
    expect(controller.snapshot().status.text).toContain("Updating Octopus Objects");
    expect(mos.disconnect).not.toHaveBeenCalled();
    finish();
    await request;
    expect(mos.prepareForDisconnect).toHaveBeenCalledOnce();
    expect(mos.disconnect).toHaveBeenCalledOnce();
    expect(disconnectAmp).not.toHaveBeenCalled();
    expect(amp.sent).toEqual([]);
    controller.connectMos();
    expect(mos.connect).toHaveBeenCalledOnce();
  });

  it("still disconnects MOS if final readiness preparation fails", async () => {
    const mos = new FakeMos();
    mos.prepareForDisconnect.mockRejectedValue(new Error("storage unavailable"));
    const { controller, logger } = createController({ playlist: [], selectedItemId: null, selectedFolder: "" }, { mos });
    await expect(controller.disconnectMos()).resolves.toBeDefined();
    expect(mos.disconnect).toHaveBeenCalledOnce();
    expect(logger.write).toHaveBeenCalledWith("WARN", "MOS disconnect readiness failed", expect.anything(), "mos");
  });

  it("still completes shutdown if MOS shutdown preparation fails", async () => {
    const mos = new FakeMos();
    mos.prepareForShutdown.mockRejectedValue(new Error("no socket"));
    const { controller, logger } = createController({ playlist: [], selectedItemId: null, selectedFolder: "" }, { mos });
    await expect(controller.shutdown()).resolves.toBeUndefined();
    expect(mos.shutdown).toHaveBeenCalledOnce();
    expect(logger.write).toHaveBeenCalledWith("WARN", "MOS shutdown readiness failed", expect.anything(), "mos");
  });
});
