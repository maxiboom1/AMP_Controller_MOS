import { EventEmitter } from "node:events";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AMP, buildAmpStringCommand } from "../src/main/amp/ampProtocol.js";
import { AppController } from "../src/main/appController.js";
import { defaultPlayerState } from "../src/main/playerState.js";
import { MosService } from "../src/main/mos/mosService.js";
import { getMosMessageBody, parseMosXml } from "../src/main/mos/mosXml.js";
import { assignmentToken } from "../src/shared/operator.js";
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

  cancelLoop(): void {}
  cancelInventory(): void {}
  cancelDuration(): void {}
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
    mos?: FakeMos | MosService;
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
  it("starts Newsroom assignment at the selected MOS use", () => {
    const mos = new FakeMos();
    mos.status.objects = [object("o1", "ONE"), object("o2", "TWO")];
    mos.status.rundownStories = [story("s1", "i1", "o1", "ONE"), story("s2", "i2", "o2", "TWO")];
    const { controller, amp } = createController({ mos });
    installInventory(controller, "ONE", "TWO");
    controller.setListContext({ mode: "newsroom", roID: "12" });
    const [first, second] = controller.snapshot().newsroom.items;
    controller.assignNewsroomStoryChannel(first.runtimeID, "A");
    controller.selectNewsroomStory(second.runtimeID);
    controller.autoAssign({
      mode: "newsroom",
      roID: "12",
      token: assignmentToken(controller.snapshot().newsroom.items.map((i) => ({ ...i, id: i.runtimeID }))),
      channels: ["D"],
      fillEmptyOnly: false,
      skipCued: true,
      skipPlaying: true,
      excludeText: "",
      startFromSelected: true,
      selectedItemId: second.runtimeID
    });
    expect(controller.snapshot().newsroom.items.map((i) => i.assignedChannel)).toEqual(["A", "D"]);
    expect(amp.sent).toHaveLength(0);
  });
  it("persists an unassigned Auto hold, advances accepted Play, and bulk-releases without hardware commands", () => {
    const mos = new FakeMos();
    mos.status.objects = [object("o1", "ONE"), object("o2", "TWO")];
    mos.status.rundownStories = [story("s1", "i1", "o1", "ONE"), story("s2", "i2", "o2", "TWO")];
    const { controller, amp, stored } = createController({ mos });
    installInventory(controller, "ONE", "TWO");
    controller.setListContext({ mode: "newsroom", roID: "12" });
    const [first, second] = controller.snapshot().newsroom.items;
    controller.setAutoCueHold("newsroom", first.runtimeID, true);
    expect(stored.itemState["12"][first.runtimeID]).toMatchObject({ autoCueHold: true, assignedChannel: null, loop: false });
    controller.assignNewsroomStoryChannel(first.runtimeID, "A");
    controller.playNewsroomStory(first.runtimeID);
    expect(controller.snapshot().newsroom.selectedStoryId).toBe(second.runtimeID);
    const rows = controller.snapshot().newsroom.items.map((i) => ({ ...i, id: i.runtimeID }));
    amp.sent = [];
    controller.autoAssign({
      mode: "newsroom",
      roID: "12",
      token: assignmentToken(rows),
      channels: ["B"],
      fillEmptyOnly: false,
      skipCued: false,
      skipPlaying: false,
      excludeText: ""
    });
    expect(amp.sent).toHaveLength(0);
    expect(controller.snapshot().players.A.loadedPath).toBe("ONE");
    expect(controller.snapshot().newsroom.items[0]).toMatchObject({ state: "idle", assignedChannel: "B", autoCueHold: true });
    expect(() => controller.autoAssign({ mode: "newsroom", roID: "other" })).toThrow("List changed");
  });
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
    (internals as never as { newsroom: { syncChannelState: (channel: string, state: string) => void } }).newsroom.syncChannelState(
      "A",
      "idle"
    );

    expect(mos.published.map((entry) => [entry.itemID, entry.status])).toEqual([
      ["i1", "STOP"],
      ["i1", "READY"]
    ]);
  });

  it("releases MOS ownership when Manual cues the same clip on the same channel", () => {
    const mos = new FakeMos();
    mos.status.objects = [object("o1", "CLIP")];
    mos.status.rundownStories = [story("s1", "i1", "o1", "CLIP")];
    const { controller } = createController({ mos });
    installInventory(controller, "CLIP");
    const target = controller.snapshot().newsroom.items[0];
    controller.assignNewsroomStoryChannel(target, "A");
    controller.playNewsroomStory(target);
    controller.saveState({
      ...emptyState,
      playlist: [
        {
          id: "manual",
          clipName: "CLIP",
          commandId: "CLIP",
          folder: "IMPORTS",
          fullPath: "CLIP",
          online: true,
          assignedChannel: "A",
          loop: false,
          state: "idle"
        }
      ]
    });
    mos.published = [];

    controller.cueItem("manual");
    controller.playChannel("A");

    expect(controller.snapshot().newsroom.items[0].state).toBe("idle");
    expect(mos.published).toContainEqual(expect.objectContaining({ itemID: "i1", status: "STOP" }));
    expect(mos.published).not.toContainEqual(expect.objectContaining({ itemID: "i1", status: "PLAY" }));
  });

  it("does not claim an uncued MOS item from a matching channel clip", () => {
    const mos = new FakeMos();
    mos.status.objects = [object("o1", "CLIP")];
    mos.status.rundownStories = [story("s1", "i1", "o1", "CLIP")];
    const { controller } = createController({ mos });
    installInventory(controller, "CLIP");
    controller.assignNewsroomStoryChannel(controller.snapshot().newsroom.items[0], "A");
    const internals = controller as unknown as { players: Record<ChannelId, ReturnType<typeof defaultPlayerState>> };
    internals.players.A = { ...internals.players.A, loadedPath: "CLIP", currentClip: "CLIP", state: "cued" };
    mos.published = [];

    controller.playChannel("A");

    expect(controller.snapshot().newsroom.items[0].state).toBe("idle");
    expect(mos.published).not.toContainEqual(expect.objectContaining({ status: "PLAY" }));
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
  it("keeps ownership and STOP feedback for a playing object when another rundown is selected", () => {
    const mos = new FakeMos();
    mos.status.objects = [object("o1", "CLIP"), object("o2", "OTHER")];
    const first = story("s1", "i1", "o1", "CLIP"),
      second = story("s2", "i2", "o2", "OTHER");
    mos.activeRundownSet = [
      { roID: "12", roSlug: "One", stories: [first] },
      { roID: "13", roSlug: "Two", stories: [second] }
    ];
    mos.status.rundownStories = [first];
    const { controller } = createController({ mos });
    installInventory(controller, "CLIP", "OTHER");
    const target = controller.snapshot().newsroom.items[0];
    controller.assignNewsroomStoryChannel(target, "A");
    controller.playNewsroomStory(target);
    mos.status.selectedRundownId = "13";
    mos.status.rundownStories = [second];
    mos.emitStatus();
    mos.published = [];
    const runtime = (controller as never as { newsroom: { syncChannelState: (ch: string, state: string) => void } }).newsroom;
    runtime.syncChannelState("A", "idle");
    expect(mos.published).toContainEqual(expect.objectContaining({ roID: "12", itemID: "i1", status: "STOP" }));
    expect(mos.published).not.toContainEqual(expect.objectContaining({ itemID: "i2", status: "STOP" }));
  });

  describe("synchronous MOS status callbacks", () => {
    const controllers: AppController[] = [];
    afterEach(async () => {
      await Promise.all(controllers.splice(0).map((controller) => controller.shutdown()));
    });

    function fixture(loadedPath = "", reuseObject = false, recover = false) {
      const objects = recover ? [] : [object("o1", "CLIP_1"), object("o2", "CLIP_2")];
      const mos = new MosService(settings, { write: vi.fn(async () => undefined) } as never, {
        load: () => ({ schemaVersion: 2, objects: Object.fromEntries(objects.map((object) => [object.objID, object])), receipts: {} }),
        save: (state) => state
      });
      const recoveringController = recover ? createController({ mos }) : null;
      if (recoveringController) {
        installInventory(recoveringController.controller, "CLIP_1", "CLIP_2");
        mos.reconcileInventory(
          ["CLIP_1", "CLIP_2"].map((name) => ({
            id: name,
            name,
            folder: "IMPORTS",
            fullPath: name,
            commandId: name,
            online: true,
            duration: "00:00:10:00"
          })),
          25
        );
      }
      const receive = mos as unknown as { applyRundownPayload: (type: string, parsed: unknown) => void };
      receive.applyRundownPayload(
        "roList",
        parseMosXml(`<mos><roList><roID>12</roID><roSlug>Test</roSlug>
        <story><storyID>s1</storyID><item><itemID>i1</itemID><mosID>ABSMOS</mosID><objID>o1</objID><objSlug>CLIP_1</objSlug></item></story>
        <story><storyID>s2</storyID><item><itemID>i2</itemID><mosID>ABSMOS</mosID><objID>${reuseObject ? "o1" : "o2"}</objID><objSlug>${reuseObject ? "CLIP_1" : "CLIP_2"}</objSlug></item></story>
      </roList></mos>`)
      );
      const { controller, amp } = recoveringController ?? createController({ mos });
      controllers.push(controller);
      installInventory(controller, "CLIP_1", "CLIP_2");
      const players = (controller as unknown as { players: Record<ChannelId, ReturnType<typeof defaultPlayerState>> }).players;
      players.A = { ...players.A, loadedPath, currentClip: loadedPath };
      const rows = controller.snapshot().newsroom.items;
      rows.forEach((row) => controller.assignNewsroomStoryChannel(row, "A"));
      const cursor = () => Math.max(0, ...mos.snapshot().debugLog.map((entry) => Number(entry.messageID) || 0));
      const updates = (after: number) =>
        mos
          .snapshot()
          .debugLog.filter((entry) => entry.direction === "TX" && entry.messageType === "roElementStat" && Number(entry.messageID) > after)
          .sort((a, b) => Number(a.messageID) - Number(b.messageID))
          .map((entry) => getMosMessageBody(parseMosXml(entry.rawXml), "roElementStat"));
      return { controller, amp, mos, players, rows, cursor, updates };
    }

    it("uses recovered original objects for first CUE and PLAY without a READY rollback", () => {
      const f = fixture("OTHER", false, true);
      expect(f.mos.getObject("o1")).toMatchObject({ objID: "o1", objAir: "READY", status: "UPDATED" });
      const start = f.cursor();
      f.controller.cueNewsroomStory(f.rows[0]);
      f.controller.playNewsroomStory(f.rows[0]);
      expect(f.updates(start)).toMatchObject([
        { objID: "o1", storyID: "s1", status: "CUE" },
        { objID: "o1", storyID: "s1", status: "PLAY" }
      ]);
      expect(f.controller.snapshot().newsroom.items[0].state).toBe("playing");
      expect(f.players.A).toMatchObject({ loadedPath: "CLIP_1", state: "playing" });
    });

    it.each(["", "OTHER"])("keeps the first cue stable from previous loaded path %j and on retry", (loadedPath) => {
      const f = fixture(loadedPath);
      const start = f.cursor();
      f.controller.cueNewsroomStory(f.rows[0]);
      expect(f.updates(start)).toMatchObject([{ storyID: "s1", status: "CUE" }]);
      expect(f.controller.snapshot().newsroom.items[0].state).toBe("cued");
      expect(f.players.A).toMatchObject({ loadedPath: "CLIP_1", state: "cued" });
      f.controller.cueNewsroomStory(f.rows[0]);
      expect(f.updates(start)).toMatchObject([{ storyID: "s1", status: "CUE" }]);
      expect(f.amp.sent.filter((entry) => entry.label === "cue CLIP_1")).toHaveLength(2);
    });

    it("publishes CUE then PLAY when playing an idle item without reverting to READY", () => {
      const f = fixture("OTHER");
      const start = f.cursor();
      f.controller.playNewsroomStory(f.rows[0]);
      expect(f.updates(start)).toMatchObject([
        { storyID: "s1", status: "CUE" },
        { storyID: "s1", status: "PLAY" }
      ]);
      expect(f.controller.snapshot().newsroom.items[0].state).toBe("playing");
    });

    it("publishes only PLAY when starting an already cued item", () => {
      const f = fixture();
      f.controller.cueNewsroomStory(f.rows[0]);
      const start = f.cursor();
      f.controller.playNewsroomStory(f.rows[0]);
      expect(f.updates(start)).toMatchObject([{ storyID: "s1", status: "PLAY" }]);
      expect(f.players.A.state).toBe("playing");
    });

    it.each([false, true])("commits the new owner before publishing the previous owner's STOP (reused object: %s)", (reuseObject) => {
      const f = fixture("", reuseObject);
      f.controller.playNewsroomStory(f.rows[0]);
      const start = f.cursor();
      f.controller.cueNewsroomStory(f.rows[1]);
      const messages = f.updates(start);
      expect(messages.filter((entry) => entry?.storyID === "s1")).toMatchObject([{ status: "STOP" }, { status: "READY" }]);
      expect(messages.filter((entry) => entry?.storyID === "s2")).toMatchObject([{ status: "CUE" }]);
      expect(f.controller.snapshot().newsroom.items.map((row) => row.state)).toEqual(["idle", "cued"]);
    });

    it("does not claim ownership or publish CUE when AMP rejects the load", () => {
      const f = fixture("OTHER");
      const start = f.cursor();
      vi.spyOn(f.amp, "send").mockReturnValue(false);
      f.controller.cueNewsroomStory(f.rows[0]);
      expect(f.updates(start)).toEqual([]);
      expect(f.controller.snapshot().newsroom.items[0].state).toBe("idle");
      expect(f.players.A.loadedPath).toBe("OTHER");
    });
  });
});
