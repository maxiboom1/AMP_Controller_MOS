import { EventEmitter } from "node:events";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AMP, buildAmpStringCommand } from "../src/main/amp/ampProtocol.js";
import { AppController } from "../src/main/appController.js";
import { defaultPlayerState } from "../src/main/playerState.js";
import type {
  AppSettings,
  AppUpdate,
  ChannelId,
  MosStatus,
  NewsroomOperatorState,
  OpenGearStatus,
  PersistedState
} from "../src/shared/types.js";
import type { AmpCommandContext } from "../src/main/amp/ampClient.js";

const updates = vi.hoisted(() => [] as AppUpdate[]);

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
  showEmptyStories: false,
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
  private roAckListeners = new Set<(ack: { messageID: string; roID: string | null }) => void>();
  replaceRequests: Array<{ storyID: string; channel: ChannelId; messageID: string }> = [];
  replaceShouldSend = true;
  private messageID = 100;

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

  onRoAck(listener: (ack: { messageID: string; roID: string | null }) => void): () => void {
    this.roAckListeners.add(listener);
    return () => this.roAckListeners.delete(listener);
  }

  emitStatus(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }

  emitRoAck(messageID: string): void {
    for (const listener of this.roAckListeners) {
      listener({ messageID, roID: this.status.selectedRundownId });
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
  replaceStoryChannel = vi.fn((story: { storyID: string }, channel: ChannelId) => {
    const messageID = String(this.messageID++);
    this.replaceRequests.push({ storyID: story.storyID, channel, messageID });
    return { sent: this.replaceShouldSend, messageID: this.replaceShouldSend ? messageID : "", roID: this.status.selectedRundownId };
  });
  updateSettings = vi.fn();
  shutdown = vi.fn();
}

function createController(
  state: PersistedState,
  options: {
    settings?: Partial<AppSettings>;
    tally?: FakeTally;
    mos?: FakeMos;
    openGear?: FakeOpenGear;
    stored?: { state: PersistedState; newsroomOperatorState: NewsroomOperatorState };
  } = {}
): {
  controller: AppController;
  amp: FakeAmp;
  logger: { setLevel: ReturnType<typeof vi.fn>; write: ReturnType<typeof vi.fn> };
  tally?: FakeTally;
  mos?: FakeMos;
  stored: { state: PersistedState; newsroomOperatorState: NewsroomOperatorState };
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
  const stored = options.stored ?? { state, newsroomOperatorState: {} };
  const storage = {
    getSettings: () => currentSettings,
    saveSettings: (next: AppSettings) => next,
    getState: () => stored.state,
    saveState: (next: PersistedState) => {
      stored.state = next;
      return next;
    },
    getNewsroomOperatorState: () => stored.newsroomOperatorState,
    saveNewsroomOperatorState: (next: NewsroomOperatorState) => {
      stored.newsroomOperatorState = next;
      return next;
    }
  };
  const logger = {
    setLevel: vi.fn(),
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

  it("synchronizes active Manual/Newsroom loop displays without overwriting preferences or unrelated rows", () => {
    const openGear = new FakeOpenGear(),
      mos = new FakeMos();
    mos.status.rundownStories = [
      { storyID: "s1", storySlug: "Test", storyNum: "1", skipped: false, mosClipName: "TEST", mosVtrChannel: "A", raw: {} }
    ];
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
    controller.setNewsroomStoryLoop("s1", true);
    reply(amp, AMP.ACK, undefined, amp.sent.at(-1)!.context);
    openGear.emit("repeat", { channel: "A", clipPath: "IMPORTS/TEST", repeat: 0 });
    expect(controller.snapshot().state.playlist[0]).toMatchObject({ loop: true, loopFeedback: { repeatMode: 0 } });
    expect(controller.snapshot().newsroom.items[0]).toMatchObject({ loop: true, loopFeedback: { repeatMode: 0 } });
    expect(stored.state.playlist[0].loop).toBe(true);
    expect(stored.state.playlist[0].loopFeedback).toBeUndefined();
    expect(stored.newsroomOperatorState["12"].s1.loop).toBe(true);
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

  it("preserves stories, preferences and selection through rename/import/delete and only patches affected stories", () => {
    const openGear = new FakeOpenGear();
    const mos = new FakeMos();
    mos.status.rundownStories = ["one", "two"].map((name) => ({ storyID: name, storySlug: name, mosClipName: name, raw: {} }));
    const { controller } = createController(state, { openGear, mos });
    controller.connect();
    openGear.inventory(["IMPORTS\\one", "IMPORTS\\two"]);
    controller.selectNewsroomStory("one");
    controller.setNewsroomStoryLoop("one", true);
    vi.advanceTimersByTime(16);
    updates.length = 0;
    openGear.inventory(["IMPORTS\\renamed", "IMPORTS\\two", "IMPORTS\\new"]);
    vi.advanceTimersByTime(16);
    expect(updates.flatMap((update) => update.newsroom?.items?.upsert ?? []).map((item) => item.storyID)).toEqual(["one"]);
    expect(controller.snapshot().newsroom).toMatchObject({
      selectedStoryId: "one",
      items: [
        { storyID: "one", clipName: "one", loop: true, online: false },
        { storyID: "two", online: true }
      ]
    });
    openGear.inventory([]);
    vi.advanceTimersByTime(16);
    expect(controller.snapshot().inventory).toMatchObject({ clips: [], stale: false });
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

  it("derives newsroom rows from Octopus VTR fields and Tria inventory", () => {
    const mos = new FakeMos();
    mos.status.rundownStories = [
      {
        storyID: "s1",
        storySlug: "Story",
        storyNum: "7",
        mosVtrChannel: "A",
        mosClipName: "PATIAH noMUSIC new-",
        raw: {}
      },
      {
        storyID: "s2",
        storySlug: "Missing",
        storyNum: "8",
        mosVtrChannel: "B",
        mosClipName: "MISSING",
        raw: {}
      }
    ];
    const { controller } = createController({ selectedFolder: "IMPORTS", selectedItemId: null, playlist: [] }, { mos });
    const internals = controller as unknown as { inventory: { clips: Array<Record<string, unknown>> } };
    internals.inventory.clips = [
      {
        id: "IMPORTS/PATIAH noMUSIC new-",
        name: "PATIAH noMUSIC new-",
        folder: "IMPORTS",
        fullPath: "IMPORTS/PATIAH noMUSIC new-",
        commandId: "PATIAH noMUSIC new-",
        online: true
      }
    ];

    expect(controller.snapshot().newsroom.items).toMatchObject([
      {
        storyID: "s1",
        item: "7",
        clipName: "PATIAH noMUSIC new-",
        online: true,
        assignedChannel: "A",
        channelSynced: true
      },
      {
        storyID: "s2",
        item: "8",
        clipName: "MISSING",
        online: false,
        assignedChannel: "B"
      }
    ]);
  });

  it("filters empty newsroom stories unless the setting is enabled", () => {
    const mos = new FakeMos();
    mos.status.rundownStories = [
      { storyID: "s1", storySlug: "With VTR", storyNum: "1", mosVtrChannel: "A", mosClipName: "CLIP_ONE", raw: {} },
      { storyID: "s2", storySlug: "Empty", storyNum: "2", mosVtrChannel: "B", raw: {} }
    ];
    const defaultController = createController({ selectedFolder: "IMPORTS", selectedItemId: null, playlist: [] }, { mos }).controller;
    const showingController = createController(
      { selectedFolder: "IMPORTS", selectedItemId: null, playlist: [] },
      { mos, settings: { showEmptyStories: true } }
    ).controller;

    expect(defaultController.snapshot().newsroom.items.map((item) => item.storyID)).toEqual(["s1"]);
    expect(showingController.snapshot().newsroom.items.map((item) => item.storyID)).toEqual(["s1", "s2"]);
  });

  it("hides skipped stories by default and shows them as operable rows when enabled", () => {
    const mos = new FakeMos();
    mos.status.rundownStories = [
      {
        storyID: "skip",
        storySlug: "Opening Jingle",
        storyNum: "2",
        skipped: true,
        mosVtrChannel: "A",
        mosClipName: "CLIP_ONE",
        raw: { storySlug: "Opening Jingle [SKIP]" }
      }
    ];
    const hidden = createController({ selectedFolder: "IMPORTS", selectedItemId: null, playlist: [] }, { mos }).controller;
    const { controller: shown, amp } = createController(
      { selectedFolder: "IMPORTS", selectedItemId: null, playlist: [] },
      { mos, settings: { showSkippedStories: true } }
    );
    const internals = shown as unknown as { inventory: { clips: Array<Record<string, unknown>> } };
    internals.inventory.clips = [
      {
        id: "clip",
        name: "CLIP_ONE",
        folder: "IMPORTS",
        fullPath: "IMPORTS/CLIP_ONE",
        commandId: "CLIP_ONE",
        online: true
      }
    ];

    expect(hidden.snapshot().newsroom.items).toEqual([]);
    expect(shown.snapshot().newsroom.items).toMatchObject([{ storyID: "skip", storySlug: "Opening Jingle", skipped: true }]);

    shown.playNewsroomStory("skip");
    expect(
      amp.sent
        .filter((entry) => entry.context.scope !== "loop-cue")
        .map((entry) => entry.label)
        .slice(0, 2)
    ).toEqual(["cue CLIP_ONE", "play CLIP_ONE"]);
  });

  it("keeps the skipped and empty story filters independent", () => {
    const mos = new FakeMos();
    mos.status.rundownStories = [{ storyID: "skip-empty", storySlug: "Skipped empty", storyNum: "1", skipped: true, raw: {} }];
    const skippedOnly = createController(
      { selectedFolder: "IMPORTS", selectedItemId: null, playlist: [] },
      { mos, settings: { showSkippedStories: true } }
    ).controller;
    const both = createController(
      { selectedFolder: "IMPORTS", selectedItemId: null, playlist: [] },
      { mos, settings: { showSkippedStories: true, showEmptyStories: true } }
    ).controller;

    expect(skippedOnly.snapshot().newsroom.items).toEqual([]);
    expect(both.snapshot().newsroom.items).toMatchObject([{ storyID: "skip-empty", skipped: true }]);
  });

  it("preserves loop and channel overrides by rundown across switches and restarts", () => {
    const story = {
      storyID: "shared",
      storySlug: "Story",
      storyNum: "1",
      skipped: false,
      mosVtrChannel: "A",
      mosClipName: "CLIP_ONE",
      raw: {}
    };
    const mos = new FakeMos();
    mos.status.selectedRundownId = "A";
    mos.status.selectedRundownSlug = "Rundown A";
    mos.status.rundownStories = [story];
    const first = createController({ selectedFolder: "IMPORTS", selectedItemId: null, playlist: [] }, { mos });

    first.controller.assignNewsroomStoryChannel("shared", "B");
    first.controller.setNewsroomStoryLoop("shared", true);
    expect(first.stored.newsroomOperatorState).toEqual({
      A: { shared: { loop: true, operatorChannel: "B" } }
    });

    mos.status.selectedRundownId = "B";
    mos.status.selectedRundownSlug = "Rundown B";
    mos.status.rundownStories = [{ ...story, mosVtrChannel: "C" }];
    mos.emitStatus();
    expect(first.controller.snapshot().newsroom.items[0]).toMatchObject({
      storyID: "shared",
      loop: false,
      assignedChannel: "C",
      operatorChannel: null
    });

    mos.status.selectedRundownId = "A";
    mos.status.selectedRundownSlug = "Rundown A";
    mos.status.rundownStories = [story];
    mos.emitStatus();
    expect(first.controller.snapshot().newsroom.items[0]).toMatchObject({
      storyID: "shared",
      loop: true,
      assignedChannel: "B",
      newsroomChannel: "A",
      operatorChannel: "B"
    });

    const restartedMos = new FakeMos();
    restartedMos.status.selectedRundownId = "A";
    restartedMos.status.selectedRundownSlug = "Rundown A";
    restartedMos.status.rundownStories = [story];
    const restarted = createController(first.stored.state, { mos: restartedMos, stored: first.stored }).controller;
    expect(restarted.snapshot().newsroom.items[0]).toMatchObject({
      loop: true,
      assignedChannel: "B",
      operatorChannel: "B"
    });
  });

  it("prunes persisted story preferences after an authoritative story removal", () => {
    const mos = new FakeMos();
    mos.status.selectedRundownId = "A";
    mos.status.rundownStories = [
      {
        storyID: "removed",
        storySlug: "Removed",
        storyNum: "1",
        skipped: false,
        mosVtrChannel: "A",
        mosClipName: "CLIP_ONE",
        raw: {}
      }
    ];
    const result = createController({ selectedFolder: "IMPORTS", selectedItemId: null, playlist: [] }, { mos });
    result.controller.setNewsroomStoryLoop("removed", true);
    expect(result.stored.newsroomOperatorState.A).toHaveProperty("removed");

    mos.status.rundownStories = [];
    mos.emitStatus();
    expect(result.stored.newsroomOperatorState).not.toHaveProperty("A");
  });

  it("removes only offline Octopus rundowns on operator request", () => {
    const mos = new FakeMos();
    mos.status.availableRundowns = [
      { roID: "online", roSlug: "Online", receivedAt: "2026-07-11T10:00:00.000Z", online: true },
      { roID: "offline", roSlug: "Offline", receivedAt: "2026-07-11T10:00:00.000Z", online: false }
    ];
    const stored: { state: PersistedState; newsroomOperatorState: NewsroomOperatorState } = {
      state: { selectedFolder: "IMPORTS", selectedItemId: null, playlist: [] },
      newsroomOperatorState: { offline: { story: { loop: true, operatorChannel: "A" as const } } }
    };
    const { controller } = createController(stored.state, { mos, stored });

    controller.removeOfflineMosRundown("online");
    expect(mos.status.availableRundowns.map((rundown) => rundown.roID)).toEqual(["online", "offline"]);
    expect(stored.newsroomOperatorState).toHaveProperty("offline");
    expect(controller.snapshot().status).toMatchObject({ level: "warn" });

    controller.removeOfflineMosRundown("offline");
    expect(mos.status.availableRundowns.map((rundown) => rundown.roID)).toEqual(["online"]);
    expect(stored.newsroomOperatorState).not.toHaveProperty("offline");
    expect(controller.snapshot().status).toMatchObject({ level: "info" });
  });

  it("ignores invalid Octopus channel mappings", () => {
    const mos = new FakeMos();
    mos.status.rundownStories = [
      { storyID: "s1", storySlug: "Invalid", storyNum: "1", mosVtrChannel: "w", mosClipName: "CLIP_ONE", raw: {} }
    ];
    const { controller } = createController({ selectedFolder: "IMPORTS", selectedItemId: null, playlist: [] }, { mos });

    expect(controller.snapshot().newsroom.items[0]).toMatchObject({
      assignedChannel: null,
      newsroomChannel: null,
      operatorChannel: null,
      channelSynced: true
    });
  });

  it("clears an idle newsroom mapping when Octopus sends an invalid channel", () => {
    const mos = new FakeMos();
    mos.status.rundownStories = [
      { storyID: "s1", storySlug: "Invalid later", storyNum: "1", mosVtrChannel: "A", mosClipName: "CLIP_ONE", raw: {} }
    ];
    const { controller } = createController({ selectedFolder: "IMPORTS", selectedItemId: null, playlist: [] }, { mos });

    expect(controller.snapshot().newsroom.items[0]).toMatchObject({ assignedChannel: "A", newsroomChannel: "A" });

    mos.status.rundownStories = [{ ...mos.status.rundownStories[0], mosVtrChannel: "w" }];
    mos.emitStatus();

    expect(controller.snapshot().newsroom.items[0]).toMatchObject({
      assignedChannel: null,
      newsroomChannel: null,
      operatorChannel: null,
      channelSynced: true
    });
  });

  it("cues and plays an online newsroom story", () => {
    const mos = new FakeMos();
    mos.status.rundownStories = [
      {
        storyID: "s1",
        storySlug: "Story",
        storyNum: "1",
        mosVtrChannel: "A",
        mosClipName: "CLIP_ONE",
        raw: {}
      }
    ];
    const { controller, amp } = createController({ selectedFolder: "IMPORTS", selectedItemId: null, playlist: [] }, { mos });
    const internals = controller as unknown as { inventory: { clips: Array<Record<string, unknown>> } };
    internals.inventory.clips = [
      {
        id: "IMPORTS/CLIP_ONE",
        name: "CLIP_ONE",
        folder: "IMPORTS",
        fullPath: "IMPORTS/CLIP_ONE",
        commandId: "CLIP_ONE",
        online: true
      }
    ];

    controller.playNewsroomStory("s1");

    expect(
      amp.sent
        .filter((entry) => entry.context.scope !== "loop-cue")
        .map((entry) => entry.label)
        .slice(0, 2)
    ).toEqual(["cue CLIP_ONE", "play CLIP_ONE"]);
    expect(controller.snapshot().newsroom.items[0]).toMatchObject({ state: "playing" });
  });

  it.each([" Logo to Green_V2", "Logo to Green_V2 "])(
    "uses the exact Tria inventory ID when a newsroom clip has boundary spaces (%j)",
    (exactCommandId) => {
      const mos = new FakeMos();
      mos.status.rundownStories = [
        {
          storyID: "s1",
          storySlug: "Story",
          storyNum: "1",
          mosVtrChannel: "A",
          mosClipName: "Logo to Green_V2",
          raw: {}
        }
      ];
      const { controller, amp } = createController({ selectedFolder: "IMPORTS", selectedItemId: null, playlist: [] }, { mos });
      const internals = controller as unknown as { inventory: { clips: Array<Record<string, unknown>> } };
      internals.inventory.clips = [
        {
          id: `IMPORTS/${exactCommandId}`,
          name: exactCommandId,
          folder: "IMPORTS",
          fullPath: `IMPORTS/${exactCommandId}`,
          commandId: exactCommandId,
          online: true
        }
      ];

      expect(controller.snapshot().newsroom.items[0]).toMatchObject({
        clipName: "Logo to Green_V2",
        commandId: exactCommandId,
        online: true
      });

      controller.playNewsroomStory("s1");

      expect(amp.sent[0]).toMatchObject({
        channel: "A",
        label: `cue ${exactCommandId}`,
        command: buildAmpStringCommand(exactCommandId, AMP.LOAD_CLIP)
      });
      expect(amp.sent.find((entry) => entry.label === `duration ${exactCommandId}`)).toMatchObject({
        channel: "A",
        label: `duration ${exactCommandId}`,
        command: buildAmpStringCommand(exactCommandId, AMP.ID_DURATION_REQUEST)
      });
    }
  );

  it("inhibits newsroom cue when the Octopus clip is offline", () => {
    const mos = new FakeMos();
    mos.status.rundownStories = [
      {
        storyID: "s1",
        storySlug: "Story",
        storyNum: "1",
        mosVtrChannel: "A",
        mosClipName: "MISSING",
        raw: {}
      }
    ];
    const { controller, amp } = createController({ selectedFolder: "IMPORTS", selectedItemId: null, playlist: [] }, { mos });

    controller.cueNewsroomStory("s1");

    expect(amp.sent).toEqual([]);
    expect(controller.snapshot().status).toMatchObject({ level: "warn" });
  });

  it("keeps operator channel overrides active after Octopus changes idle mapping", () => {
    const mos = new FakeMos();
    mos.status.rundownStories = [
      {
        storyID: "s1",
        storySlug: "Story",
        storyNum: "1",
        mosVtrChannel: "A",
        mosClipName: "CLIP_ONE",
        raw: {}
      }
    ];
    const { controller } = createController({ selectedFolder: "IMPORTS", selectedItemId: null, playlist: [] }, { mos });

    controller.assignNewsroomStoryChannel("s1", "B");
    expect(controller.snapshot().newsroom.items[0]).toMatchObject({
      assignedChannel: "B",
      newsroomChannel: "A",
      operatorChannel: "B",
      channelSynced: false
    });

    mos.status.rundownStories = [{ ...mos.status.rundownStories[0], mosVtrChannel: "C" }];
    mos.emitStatus();

    expect(controller.snapshot().newsroom.items[0]).toMatchObject({
      assignedChannel: "B",
      newsroomChannel: "C",
      operatorChannel: "B",
      channelSynced: false
    });
  });

  it("defers Octopus channel changes while a newsroom story is cued", () => {
    const mos = new FakeMos();
    mos.status.rundownStories = [
      {
        storyID: "s1",
        storySlug: "Story",
        storyNum: "1",
        mosVtrChannel: "A",
        mosClipName: "CLIP_ONE",
        raw: {}
      }
    ];
    const { controller } = createController({ selectedFolder: "IMPORTS", selectedItemId: null, playlist: [] }, { mos });
    const internals = controller as unknown as { inventory: { clips: Array<Record<string, unknown>> } };
    internals.inventory.clips = [
      {
        id: "IMPORTS/CLIP_ONE",
        name: "CLIP_ONE",
        folder: "IMPORTS",
        fullPath: "IMPORTS/CLIP_ONE",
        commandId: "CLIP_ONE",
        online: true
      }
    ];

    controller.cueNewsroomStory("s1");
    mos.status.rundownStories = [{ ...mos.status.rundownStories[0], mosVtrChannel: "B" }];
    mos.emitStatus();

    expect(controller.snapshot().newsroom.items[0]).toMatchObject({
      assignedChannel: "A",
      newsroomChannel: "B",
      pendingNewsroomChannel: "B",
      channelSynced: false,
      state: "cued"
    });

    controller.ejectChannel("A");

    expect(controller.snapshot().newsroom.items[0]).toMatchObject({
      assignedChannel: "B",
      newsroomChannel: "B",
      channelSynced: true,
      state: "idle"
    });
    expect(controller.snapshot().newsroom.items[0]).not.toHaveProperty("pendingNewsroomChannel");
  });

  it("keeps operator override after idle when Octopus changes an active story", () => {
    const mos = new FakeMos();
    mos.status.rundownStories = [
      {
        storyID: "s1",
        storySlug: "Story",
        storyNum: "1",
        mosVtrChannel: "A",
        mosClipName: "CLIP_ONE",
        raw: {}
      }
    ];
    const { controller } = createController({ selectedFolder: "IMPORTS", selectedItemId: null, playlist: [] }, { mos });
    const internals = controller as unknown as { inventory: { clips: Array<Record<string, unknown>> } };
    internals.inventory.clips = [
      {
        id: "IMPORTS/CLIP_ONE",
        name: "CLIP_ONE",
        folder: "IMPORTS",
        fullPath: "IMPORTS/CLIP_ONE",
        commandId: "CLIP_ONE",
        online: true
      }
    ];

    controller.assignNewsroomStoryChannel("s1", "B");
    controller.cueNewsroomStory("s1");
    mos.status.rundownStories = [{ ...mos.status.rundownStories[0], mosVtrChannel: "C" }];
    mos.emitStatus();
    controller.ejectChannel("B");

    expect(controller.snapshot().newsroom.items[0]).toMatchObject({
      assignedChannel: "B",
      newsroomChannel: "C",
      operatorChannel: "B",
      channelSynced: false,
      state: "idle"
    });

    controller.syncNewsroomStoryChannel("s1");

    expect(controller.snapshot().newsroom.items[0]).toMatchObject({
      assignedChannel: "C",
      newsroomChannel: "C",
      operatorChannel: null,
      channelSynced: true,
      state: "idle"
    });
  });

  it("updates story fields from Octopus while preserving operator channel override", () => {
    const mos = new FakeMos();
    mos.status.rundownStories = [
      {
        storyID: "s1",
        storySlug: "Old story",
        storyNum: "1",
        mosVtrChannel: "A",
        mosClipName: "OLD_CLIP",
        raw: {}
      }
    ];
    const { controller } = createController({ selectedFolder: "IMPORTS", selectedItemId: null, playlist: [] }, { mos });
    const internals = controller as unknown as { inventory: { clips: Array<Record<string, unknown>> } };
    internals.inventory.clips = [
      {
        id: "IMPORTS/NEW_CLIP",
        name: "NEW_CLIP",
        folder: "IMPORTS",
        fullPath: "IMPORTS/NEW_CLIP",
        commandId: "NEW_CLIP",
        online: true
      }
    ];

    controller.assignNewsroomStoryChannel("s1", "B");
    mos.status.rundownStories = [
      {
        storyID: "s1",
        storySlug: "New story",
        storyNum: "9",
        mosVtrChannel: "C",
        mosClipName: "NEW_CLIP",
        raw: {}
      }
    ];
    mos.emitStatus();

    expect(controller.snapshot().newsroom.items[0]).toMatchObject({
      storySlug: "New story",
      item: "9",
      clipName: "NEW_CLIP",
      online: true,
      assignedChannel: "B",
      newsroomChannel: "C",
      operatorChannel: "B",
      channelSynced: false
    });
  });

  it("restores an idle newsroom channel override to the latest Octopus mapping", () => {
    const mos = new FakeMos();
    mos.status.rundownStories = [
      {
        storyID: "s1",
        storySlug: "Story",
        storyNum: "1",
        mosVtrChannel: "B",
        mosClipName: "CLIP_ONE",
        raw: { storyID: "s1", storySlug: "Story" }
      }
    ];
    const { controller } = createController({ selectedFolder: "IMPORTS", selectedItemId: null, playlist: [] }, { mos });

    controller.assignNewsroomStoryChannel("s1", "C");
    controller.syncNewsroomStoryChannel("s1");

    expect(mos.replaceRequests).toEqual([]);
    expect(controller.snapshot().newsroom.items[0]).toMatchObject({
      assignedChannel: "B",
      newsroomChannel: "B",
      operatorChannel: null,
      channelSyncState: "idle",
      channelSynced: true
    });
  });

  it("restores override to a newer Octopus mapping saved during manual override", () => {
    const mos = new FakeMos();
    mos.status.rundownStories = [
      {
        storyID: "s1",
        storySlug: "Story",
        storyNum: "1",
        mosVtrChannel: "B",
        mosClipName: "CLIP_ONE",
        raw: {}
      }
    ];
    const { controller } = createController({ selectedFolder: "IMPORTS", selectedItemId: null, playlist: [] }, { mos });

    controller.assignNewsroomStoryChannel("s1", "C");
    mos.status.rundownStories = [{ ...mos.status.rundownStories[0], mosVtrChannel: "A" }];
    mos.emitStatus();
    controller.syncNewsroomStoryChannel("s1");

    expect(controller.snapshot().newsroom.items[0]).toMatchObject({
      assignedChannel: "A",
      newsroomChannel: "A",
      operatorChannel: null,
      channelSynced: true
    });
  });

  it("blocks channel sync while a newsroom story is cued", () => {
    const mos = new FakeMos();
    mos.status.rundownStories = [
      { storyID: "s1", storySlug: "Story", storyNum: "1", mosVtrChannel: "A", mosClipName: "CLIP_ONE", raw: {} }
    ];
    const { controller } = createController({ selectedFolder: "IMPORTS", selectedItemId: null, playlist: [] }, { mos });
    const internals = controller as unknown as { inventory: { clips: Array<Record<string, unknown>> } };
    internals.inventory.clips = [
      { id: "IMPORTS/CLIP_ONE", name: "CLIP_ONE", folder: "IMPORTS", fullPath: "IMPORTS/CLIP_ONE", commandId: "CLIP_ONE", online: true }
    ];

    controller.assignNewsroomStoryChannel("s1", "B");
    controller.cueNewsroomStory("s1");
    controller.syncNewsroomStoryChannel("s1");

    expect(mos.replaceRequests).toEqual([]);
    expect(controller.snapshot().status).toMatchObject({ level: "warn" });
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
    };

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

    expect(debug.logger.write).toHaveBeenCalledWith("INFO", "Parsed AMP 1001 on A", expect.objectContaining({ raw: "1001" }));
  });
});
