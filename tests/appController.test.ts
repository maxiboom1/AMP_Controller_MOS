import { EventEmitter } from "node:events";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AMP, buildAmpStringCommand } from "../src/main/amp/ampProtocol.js";
import { AppController } from "../src/main/appController.js";
import { defaultPlayerState } from "../src/main/playerState.js";
import type {
  AppSettings,
  ChannelId,
  MosItemState,
  MosActiveRundown,
  MosObjectRecord,
  MosRundownStory,
  MosStatus,
  PersistedState
} from "../src/shared/types.js";

vi.mock("electron", () => ({
  app: { getVersion: () => "test" },
  BrowserWindow: { getAllWindows: () => [] },
  ipcMain: { handle: vi.fn() }
}));

const settings: AppSettings = {
  triaIp: "192.168.10.42",
  port: 3811,
  workingFolder: "IMPORTS",
  showSkippedStories: false,
  idChangePollMs: 6000,
  inventoryFullRefreshMs: 30000,
  transportPollMs: 500,
  frameRate: 25,
  shortClipThresholdSeconds: 10,
  tallyEnabled: true,
  tallyPort: 8900,
  tallyChannelIds: { A: 6, B: 7, C: 8, D: 9 },
  onAirGuardEnabled: true,
  loggingLevel: "normal",
  ampLoggingLevel: "normal",
  mosLoggingLevel: "normal",
  mos: {
    enabled: true,
    mosID: "ABSMOS",
    ncsID: "OCTOPUS",
    octopusIp: "192.168.10.13",
    localHost: "192.168.10.154",
    mediaPort: 10640,
    rundownPort: 10641,
    reconnectMs: 5000,
    replyToHeartbeats: true
  },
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

const emptyState: PersistedState = { selectedFolder: "IMPORTS", selectedItemId: null, playlist: [] };

class FakeAmp extends EventEmitter {
  sent: Array<{ channel: ChannelId; command: string; label: string }> = [];

  send(channel: ChannelId, command: string, label = command.trim()): boolean {
    this.sent.push({ channel, command, label });
    return true;
  }

  isConnected(): boolean {
    return true;
  }

  connect(): void {}
  disconnect(): void {}
  queueSize(): number {
    return 0;
  }
}

class FakeOpenGear extends EventEmitter {
  connect = vi.fn();
  disconnect = vi.fn();
  requestInventory = vi.fn();
  requestRepeat = vi.fn();
  full(paths: string[]): void {
    this.emit("inventory", paths);
    this.emit("status", { state: "connected", ready: true, endpoint: "host:5254", lastInventoryAt: "now" });
  }
}

function emptyMosStatus(): MosStatus {
  const endpoint = { state: "disconnected" as const, lastMessage: "" };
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
    lastRundownError: "",
    objects: []
  };
}

class FakeMos {
  status = emptyMosStatus();
  published: Array<Record<string, unknown>> = [];
  activeRundownSet: MosActiveRundown[] | null = null;
  private listeners = new Set<() => void>();

  snapshot(): MosStatus {
    return { ...this.status, rundownStories: [...this.status.rundownStories], objects: [...this.status.objects] };
  }

  onStatus(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  emitStatus(): void {
    for (const listener of this.listeners) listener();
  }

  activeRundowns(): MosActiveRundown[] {
    return (
      this.activeRundownSet ?? [
        {
          roID: this.status.selectedRundownId,
          roSlug: this.status.selectedRundownSlug,
          stories: this.status.rundownStories
        }
      ]
    );
  }

  onDurationNeeded = vi.fn(() => () => undefined);
  updateInventorySnapshot = vi.fn();

  connect = vi.fn();
  disconnect = vi.fn();
  requestRundowns = vi.fn(() => true);
  loadRundown = vi.fn(() => true);
  removeOfflineRundown = vi.fn(() => true);
  updateSettings = vi.fn();
  shutdown = vi.fn();
  reconcileInventory = vi.fn();
  getObject = vi.fn((objID: string) => this.status.objects.find((object) => object.objID === objID) ?? null);
  publishItemStatus = vi.fn((value: Record<string, unknown>) => {
    this.published.push(value);
    return true;
  });
}

function object(objID: string, objSlug: string, ready = true): MosObjectRecord {
  const at = "2026-08-07T00:00:00.000Z";
  return {
    objID,
    objSlug,
    objType: "VIDEO",
    objTB: 50,
    objRev: 1,
    objDur: ready ? 500 : 0,
    objAir: ready ? "READY" : "NOTREADY",
    status: "NEW",
    createdBy: "octopus",
    created: at,
    changedBy: "octopus",
    changed: at,
    deleted: false
  };
}

function story(storyID: string, itemID: string, objID: string, objSlug: string, skipped = false): MosRundownStory {
  return {
    storyID,
    storySlug: `Story ${storyID}`,
    storyNum: storyID,
    skipped,
    items: [{ itemID, itemSlug: objSlug, objID, objSlug, mosID: "ABSMOS", raw: {} }],
    raw: {}
  };
}

function createController(
  options: {
    mos?: FakeMos;
    initialState?: PersistedState;
    itemState?: MosItemState;
    settings?: Partial<AppSettings>;
    openGear?: FakeOpenGear;
  } = {}
) {
  const mos = options.mos ?? new FakeMos();
  const amp = new FakeAmp();
  const stored = { state: options.initialState ?? emptyState, itemState: options.itemState ?? {} };
  const currentSettings = { ...settings, ...options.settings, mos: { ...settings.mos, ...options.settings?.mos } };
  const storage = {
    getSettings: () => currentSettings,
    saveSettings: (next: AppSettings) => next,
    getState: () => stored.state,
    saveState: (next: PersistedState) => (stored.state = next),
    getMosItemState: () => stored.itemState,
    saveMosItemState: (next: MosItemState) => (stored.itemState = next)
  };
  const logger = { setLevels: vi.fn(), write: vi.fn(async () => undefined), openFolder: vi.fn(async () => "") };
  const controller = new AppController(storage as never, amp as never, logger as never, undefined, mos as never, options.openGear as never);
  return { controller, amp, mos, stored };
}

function installInventory(controller: AppController, ...clipNames: string[]): void {
  const internals = controller as unknown as { inventory: { clips: Array<Record<string, unknown>> } };
  internals.inventory.clips = clipNames.map((clipName) => ({
    id: clipName,
    name: clipName,
    folder: "IMPORTS",
    fullPath: clipName,
    commandId: clipName,
    online: true,
    duration: "00:00:10:00"
  }));
}

describe("AppController object-only newsroom", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  it("flattens multiple ABSMOS items and discards stories without object items", () => {
    const mos = new FakeMos();
    mos.status.objects = [object("o1", "CLIP_1"), object("o2", "CLIP_2")];
    mos.status.rundownStories = [
      {
        storyID: "s1",
        storySlug: "Two clips",
        storyNum: "1",
        skipped: false,
        items: [
          { itemID: "i1", itemSlug: "One", objID: "o1", objSlug: "CLIP_1", mosID: "ABSMOS", raw: {} },
          { itemID: "i2", itemSlug: "Two", objID: "o2", objSlug: "CLIP_2", mosID: "ABSMOS", raw: {} }
        ],
        raw: {}
      },
      { storyID: "empty", storySlug: "No ABSMOS", storyNum: "2", skipped: false, items: [], raw: {} }
    ];
    const { controller } = createController({ mos });

    expect(controller.snapshot().newsroom.items.map((item) => [item.storyID, item.itemID, item.objID])).toEqual([
      ["s1", "i1", "o1"],
      ["s1", "i2", "o2"]
    ]);
    expect(controller.snapshot().newsroom.items.every((item) => item.validationWarning?.includes("one object per story"))).toBe(true);
  });

  it("keeps skipped-object filtering independent", () => {
    const mos = new FakeMos();
    mos.status.objects = [object("o1", "CLIP_1")];
    mos.status.rundownStories = [story("s1", "i1", "o1", "CLIP_1", true)];

    expect(createController({ mos }).controller.snapshot().newsroom.items).toEqual([]);
    expect(createController({ mos, settings: { showSkippedStories: true } }).controller.snapshot().newsroom.items).toHaveLength(1);
  });

  it("ignores incoming itemChannel and persists controller assignments", () => {
    const mos = new FakeMos();
    mos.status.objects = [object("o1", "CLIP_1")];
    const input = story("s1", "i1", "o1", "CLIP_1");
    input.items[0].raw = { itemChannel: "D" };
    mos.status.rundownStories = [input];
    const { controller, stored } = createController({ mos });
    const row = controller.snapshot().newsroom.items[0];

    expect(row.assignedChannel).toBeNull();
    controller.assignNewsroomStoryChannel(row.runtimeID, "B");
    expect(controller.snapshot().newsroom.items[0].assignedChannel).toBe("B");
    expect(stored.itemState["12"][row.runtimeID]).toEqual({ loop: false, assignedChannel: "B" });
  });

  it("keeps duplicated uses of one objID independent", () => {
    const mos = new FakeMos();
    mos.status.objects = [object("shared", "CLIP")];
    mos.status.rundownStories = [story("s1", "i1", "shared", "CLIP"), story("s2", "i2", "shared", "CLIP")];
    const { controller } = createController({ mos });
    const [first, second] = controller.snapshot().newsroom.items;

    controller.assignNewsroomStoryChannel(first.runtimeID, "A");
    controller.assignNewsroomStoryChannel(second.runtimeID, "B");
    controller.setNewsroomStoryLoop(first.runtimeID, true);

    expect(controller.snapshot().newsroom.items).toMatchObject([
      { runtimeID: first.runtimeID, assignedChannel: "A", loop: true },
      { runtimeID: second.runtimeID, assignedChannel: "B", loop: false }
    ]);
  });

  it("cues only the item that owns an operation when duplicate objects share a channel", () => {
    const mos = new FakeMos();
    mos.status.objects = [object("shared", "CLIP")];
    mos.status.rundownStories = [story("s1", "i1", "shared", "CLIP"), story("s2", "i2", "shared", "CLIP")];
    const { controller, amp } = createController({ mos });
    installInventory(controller, "CLIP");
    const [first, second] = controller.snapshot().newsroom.items;
    controller.assignNewsroomStoryChannel(first.runtimeID, "A");
    controller.assignNewsroomStoryChannel(second.runtimeID, "A");
    mos.published = [];

    controller.cueNewsroomStory(first.runtimeID);

    expect(amp.sent[0]).toMatchObject({ channel: "A", command: buildAmpStringCommand("CLIP", AMP.LOAD_CLIP) });
    expect(controller.snapshot().newsroom.items).toMatchObject([
      { itemID: "i1", state: "cued" },
      { itemID: "i2", state: "idle" }
    ]);
    expect(mos.published).toContainEqual(expect.objectContaining({ itemID: "i1", status: "CUE" }));
    expect(mos.published).not.toContainEqual(expect.objectContaining({ itemID: "i2", status: "CUE" }));
  });

  it("publishes STOP then stable readiness only for the channel owner on playback exit", () => {
    const mos = new FakeMos();
    mos.status.objects = [object("shared", "CLIP")];
    mos.status.rundownStories = [story("s1", "i1", "shared", "CLIP"), story("s2", "i2", "shared", "CLIP")];
    const { controller } = createController({ mos });
    installInventory(controller, "CLIP");
    const [first, second] = controller.snapshot().newsroom.items;
    controller.assignNewsroomStoryChannel(first.runtimeID, "A");
    controller.assignNewsroomStoryChannel(second.runtimeID, "A");
    controller.cueNewsroomStory(first.runtimeID);
    mos.published = [];

    const internals = controller as unknown as {
      players: Record<ChannelId, ReturnType<typeof defaultPlayerState>>;
      syncNewsroomChannelState: (channel: ChannelId, state: "idle" | "cued" | "playing") => void;
    };
    internals.players.A = { ...internals.players.A, loadedPath: "CLIP", state: "idle" };
    internals.syncNewsroomChannelState("A", "idle");

    expect(mos.published.map((entry) => [entry.itemID, entry.status])).toEqual([
      ["i1", "STOP"],
      ["i1", "READY"]
    ]);
  });

  it("does not report READY until the catalog has readiness and duration", () => {
    const mos = new FakeMos();
    mos.status.objects = [object("o1", "MISSING", false)];
    mos.status.rundownStories = [story("s1", "i1", "o1", "MISSING")];
    const { controller } = createController({ mos });

    controller.snapshot();
    expect(mos.published).toContainEqual(expect.objectContaining({ itemID: "i1", status: "NOT READY" }));
  });

  it("publishes readiness for every active rundown while keeping one selected rundown in the UI", () => {
    const mos = new FakeMos();
    mos.status.objects = [object("o1", "CLIP_1"), object("o2", "CLIP_2", false)];
    mos.status.rundownStories = [story("selected-story", "selected-item", "o1", "CLIP_1")];
    mos.activeRundownSet = [
      { roID: "12", roSlug: "Selected", stories: mos.status.rundownStories },
      { roID: "13", roSlug: "Background", stories: [story("background-story", "background-item", "o2", "CLIP_2")] }
    ];
    const { controller } = createController({ mos });

    expect(controller.snapshot().newsroom.items).toHaveLength(1);
    expect(controller.snapshot().newsroom.items[0].storyID).toBe("selected-story");
    expect(mos.published).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ roID: "12", itemID: "selected-item", status: "READY" }),
        expect.objectContaining({ roID: "13", itemID: "background-item", status: "NOT READY" })
      ])
    );
  });
});

describe("AppController manual playlist", () => {
  it("queues cue before play and preserves exact Tria command IDs", () => {
    const initialState: PersistedState = {
      selectedFolder: "IMPORTS",
      selectedItemId: "1",
      playlist: [
        {
          id: "1",
          clipName: "TEST",
          folder: "IMPORTS",
          fullPath: " TEST ",
          commandId: " TEST ",
          online: true,
          loop: false,
          assignedChannel: "A",
          state: "idle"
        }
      ]
    };
    const { controller, amp } = createController({ initialState });

    controller.playItem("1");
    expect(amp.sent.slice(0, 2)).toMatchObject([
      { label: "cue  TEST ", command: buildAmpStringCommand(" TEST ", AMP.LOAD_CLIP) },
      { label: "play TEST", command: AMP.PLAY }
    ]);
  });
});

describe("3.x OGP inventory integration", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  it("prefers full OGP paths, preserves exact command IDs, and supplies the MOS baseline", () => {
    const openGear = new FakeOpenGear();
    const { controller, amp, mos } = createController({ openGear });
    controller.connect();
    openGear.full(["IMPORTS\\ one ", "OTHER\\hidden"]);
    expect(controller.snapshot().inventory).toMatchObject({ source: "opengear", stale: false, loading: false });
    expect(controller.snapshot().inventory.clips.map((c) => c.commandId)).toEqual([" one "]);
    expect(amp.sent.some((c) => c.command === AMP.LIST_FIRST_FOLDER)).toBe(false);
    expect(amp.sent.some((c) => c.command === buildAmpStringCommand(" one ", AMP.ID_DURATION_REQUEST))).toBe(true);
    expect(mos.updateInventorySnapshot).toHaveBeenLastCalledWith(
      expect.objectContaining({ complete: true, clips: expect.arrayContaining([expect.objectContaining({ commandId: " one " })]) })
    );
    controller.refreshInventory();
    expect(openGear.requestInventory).toHaveBeenCalledOnce();
    controller.shutdown();
  });

  it("waits for OGP initialization, falls back, then ignores late AMP replies after OGP recovers", () => {
    const openGear = new FakeOpenGear();
    const { controller, amp } = createController({ openGear });
    controller.connect();
    vi.advanceTimersByTime(4999);
    expect(amp.sent.some((c) => c.command === AMP.LIST_FIRST_FOLDER)).toBe(false);
    vi.advanceTimersByTime(1);
    expect(amp.sent.some((c) => c.command === AMP.LIST_FIRST_FOLDER)).toBe(true);
    amp.emit("message", "A", { code: AMP.FOLDER_LIST_COMPLETE });
    openGear.full(["IMPORTS\\VALID"]);
    const before = controller.snapshot().inventory.clips;
    amp.emit("message", "A", { code: AMP.ACK });
    amp.emit("message", "A", { code: AMP.NO_MORE_ID });
    amp.emit("message", "A", { code: AMP.IDS_CHANGED_LIST_RETURN, payloadHex: "00" });
    expect(controller.snapshot().inventory.clips).toBe(before);
    expect(controller.snapshot().inventory.source).toBe("opengear");
    controller.shutdown();
  });

  it("keeps stale OGP clips when the fallback reports empty, accepts a validated OGP deletion", () => {
    const openGear = new FakeOpenGear();
    const { controller, amp, mos } = createController({ openGear });
    controller.connect();
    openGear.full(["IMPORTS\\VALID"]);
    openGear.emit("status", { state: "error", ready: false, endpoint: "host:5254", lastInventoryAt: "before" });
    amp.emit("message", "A", { code: AMP.FOLDER_LIST_COMPLETE });
    amp.emit("message", "A", { code: AMP.ACK });
    amp.emit("message", "A", { code: AMP.NO_MORE_ID });
    expect(controller.snapshot().inventory.clips).toHaveLength(1);
    expect(controller.snapshot().inventory.stale).toBe(true);
    expect(mos.updateInventorySnapshot).toHaveBeenLastCalledWith(expect.objectContaining({ complete: false }));
    openGear.full([]);
    expect(controller.snapshot().inventory.clips).toEqual([]);
    expect(mos.updateInventorySnapshot).toHaveBeenLastCalledWith(expect.objectContaining({ complete: true, clips: [] }));
    controller.shutdown();
  });

  it("does not accept late OGP data after disconnect or leave an AMP fallback running", () => {
    const openGear = new FakeOpenGear();
    const { controller, amp, mos } = createController({ openGear });
    controller.connect();
    openGear.full(["IMPORTS\\VALID"]);
    controller.disconnect();
    const count = amp.sent.length;
    openGear.full(["IMPORTS\\OBSOLETE"]);
    vi.advanceTimersByTime(60000);
    expect(amp.sent).toHaveLength(count);
    expect(controller.snapshot().inventory.clips[0].name).toBe("VALID");
    expect(controller.snapshot().inventory.stale).toBe(true);
    expect(mos.updateInventorySnapshot).toHaveBeenLastCalledWith(expect.objectContaining({ complete: false }));
  });

  it("times out incomplete AMP fallback without clearing cached clips", () => {
    const openGear = new FakeOpenGear();
    const { controller, mos } = createController({ openGear });
    controller.connect();
    openGear.full(["IMPORTS\\VALID"]);
    openGear.emit("status", { state: "error", ready: false });
    vi.advanceTimersByTime(15000);
    expect(controller.snapshot().inventory).toMatchObject({ loading: false, stale: true });
    expect(controller.snapshot().inventory.clips).toHaveLength(1);
    expect(mos.updateInventorySnapshot).toHaveBeenLastCalledWith(expect.objectContaining({ complete: false }));
    controller.shutdown();
  });

  it("connects without ejecting or issuing playback commands", () => {
    const openGear = new FakeOpenGear();
    const { controller, amp } = createController({ openGear });
    controller.connect();
    amp.emit("status", Object.fromEntries(["A", "B", "C", "D"].map((channel) => [channel, { state: "connected", lastMessage: "ok" }])));
    expect(amp.sent.some((c) => [AMP.EJECT, AMP.PLAY, AMP.PAUSE].includes(c.command as never))).toBe(false);
    controller.shutdown();
  });

  it("uses channel repeat feedback only for the matching loaded clip", () => {
    const openGear = new FakeOpenGear();
    const { controller, amp } = createController({ openGear });
    controller.connect();
    openGear.full(["IMPORTS\\VALID"]);
    amp.emit("message", "A", { code: AMP.ID_LOADED_RETURN, payloadHex: "000556414c4944" });
    openGear.emit("repeat", { channel: "A", clipPath: "IMPORTS\\OTHER", repeat: 1 });
    expect(controller.snapshot().players.A.loop).toBe(false);
    openGear.emit("repeat", { channel: "A", clipPath: "IMPORTS\\VALID", repeat: 1 });
    expect(controller.snapshot().players.A).toMatchObject({ loop: true, reportedLoop: true, loopSource: "reported" });
    openGear.emit("repeat", { channel: "A", repeat: 0 });
    expect(controller.snapshot().players.A.loop).toBe(false);
    controller.shutdown();
  });

  it("filters a new working folder from the full OGP baseline without AMP enumeration", () => {
    const openGear = new FakeOpenGear();
    const { controller, amp } = createController({ openGear });
    controller.connect();
    openGear.full(["IMPORTS\\ONE", "TEST\\TWO"]);
    controller.saveSettings({ ...controller.snapshot().settings, workingFolder: "TEST" });
    expect(controller.snapshot().inventory.clips.map((c) => c.name)).toEqual(["TWO"]);
    expect(amp.sent.some((c) => c.command === AMP.LIST_FIRST_FOLDER)).toBe(false);
    controller.shutdown();
  });
  it("can complete a positive AMP fallback before OGP recovers", () => {
    const openGear = new FakeOpenGear();
    const { controller, amp, mos } = createController({ openGear });
    controller.connect();
    vi.advanceTimersByTime(5000);
    amp.emit("message", "A", { code: AMP.FOLDER_LIST_COMPLETE });
    amp.emit("message", "A", { code: AMP.ACK });
    amp.emit("message", "A", { code: AMP.ID_RETURN, payloadHex: "0003414d50" });
    amp.emit("message", "A", { code: AMP.NO_MORE_ID });
    expect(controller.snapshot().inventory).toMatchObject({ source: "amp", stale: false, loading: false });
    expect(controller.snapshot().inventory.clips.map((c) => c.name)).toEqual(["AMP"]);
    expect(mos.updateInventorySnapshot).toHaveBeenLastCalledWith(expect.objectContaining({ complete: true }));
    controller.shutdown();
    expect(openGear.disconnect).toHaveBeenCalled();
  });

  it("retains the cached OGP baseline across an explicit reconnect with empty AMP fallback", () => {
    const openGear = new FakeOpenGear();
    const { controller, amp } = createController({ openGear });
    controller.connect();
    openGear.full(["IMPORTS\\VALID"]);
    controller.disconnect();
    controller.connect();
    vi.advanceTimersByTime(5000);
    amp.emit("message", "A", { code: AMP.FOLDER_LIST_COMPLETE });
    amp.emit("message", "A", { code: AMP.ACK });
    amp.emit("message", "A", { code: AMP.NO_MORE_ID });
    expect(controller.snapshot().inventory).toMatchObject({ stale: true, loading: false });
    expect(controller.snapshot().inventory.clips.map((c) => c.name)).toEqual(["VALID"]);
    controller.shutdown();
  });

  it("does not attribute an old folder's duration reply to the new OGP folder", () => {
    const openGear = new FakeOpenGear();
    const { controller, amp } = createController({ openGear });
    controller.connect();
    openGear.full(["IMPORTS\\SAME", "TEST\\SAME"]);
    controller.saveSettings({ ...controller.snapshot().settings, workingFolder: "TEST" });
    amp.emit("message", "A", { code: AMP.ID_DURATION_RETURN, payloadHex: "00100000" });
    expect(controller.snapshot().inventory.clips[0].duration).toBeUndefined();
    amp.emit("message", "A", { code: AMP.ID_DURATION_RETURN, payloadHex: "00200000" });
    expect(controller.snapshot().inventory.clips[0].duration).toBe("00:00:20:00");
    controller.shutdown();
  });
});
