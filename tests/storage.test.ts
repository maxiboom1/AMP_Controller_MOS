import { afterEach, describe, expect, it, vi } from "vitest";
const store = vi.hoisted(() => ({
  values: {} as Record<string, unknown>,
  seed: {} as Record<string, unknown>,
  failArchive: false,
  set: vi.fn(),
  remove: vi.fn()
}));
vi.mock("electron-store", () => ({
  default: class {
    constructor(options: { defaults: Record<string, unknown> }) {
      store.values = structuredClone({ ...options.defaults, ...store.seed });
      store.set.mockImplementation((key: string, value: unknown) => {
        if (key === "retiredOctopusWorkflow" && store.failArchive) throw new Error("archive write failed");
        store.values[key] = value;
      });
      store.remove.mockImplementation((key: string) => {
        delete store.values[key];
      });
    }
    get(key: string): unknown {
      return store.values[key];
    }
    set(key: string, value: unknown): void {
      store.set(key, value);
    }
    has(key: string): boolean {
      return Object.prototype.hasOwnProperty.call(store.values, key);
    }
    delete(key: string): void {
      store.remove(key);
    }
  }
}));
import { AppStorage, defaultState, defaultSettings } from "../src/main/storage.js";

afterEach(() => {
  vi.clearAllMocks();
  store.seed = {};
  store.failArchive = false;
  vi.useRealTimers();
});
describe("settings migration and persistence", () => {
  it("reuses the 3.x catalog and per-item preferences without importing archived story routing", () => {
    const object = {
      objID: "ABSMOS-existing",
      objSlug: "CLIP",
      objType: "VIDEO",
      objTB: 50,
      objRev: 2,
      objDur: 500,
      objAir: "READY",
      status: "UPDATED",
      created: "2026-11-30T00:00:00Z",
      changed: "2026-11-30T00:00:00Z",
      createdBy: "octopus",
      changedBy: "octopus",
      deleted: false
    };
    const id = 'mos-object:["12","s1","i1","ABSMOS-existing"]';
    store.seed = {
      mosMediaState: { schemaVersion: 2, objects: { [object.objID]: object }, receipts: {} },
      mosItemState: { "12": { [id]: { loop: true, assignedChannel: "C" } } },
      retiredOctopusWorkflow: [{ newsroomOperatorState: { "12": { s1: { operatorChannel: "A", loop: true } } } }]
    };
    const storage = new AppStorage();
    expect(storage.getMosMediaState().objects[object.objID]).toEqual(object);
    expect(storage.getMosItemState()).toEqual({ "12": { [id]: { loop: true, assignedChannel: "C" } } });
    expect(store.values.retiredOctopusWorkflow).toEqual(store.seed.retiredOctopusWorkflow);
  });
  it("does not resurrect an old catalog when the authoritative stored media state is empty", () => {
    store.seed = {
      mosMediaState: { schemaVersion: 2, objects: {}, receipts: {} },
      mosObjectCatalog: { old: { objID: "old", objSlug: "OLD" } },
      retiredOctopusWorkflow: [{ newsroomOperatorState: { "12": { s1: { operatorChannel: "B" } } } }]
    };
    const storage = new AppStorage();
    expect(storage.getMosMediaState().objects).toEqual({});
    expect(storage.getMosItemState()).toEqual({});
  });
  it("leaves obsolete fields intact if their archive cannot be persisted", () => {
    store.seed = { settings: { ...defaultSettings, showEmptyStories: true }, newsroomOperatorState: { saved: "unchanged" } };
    store.failArchive = true;
    expect(() => new AppStorage()).toThrow("archive write failed");
    expect(store.values.settings).toHaveProperty("showEmptyStories", true);
    expect(store.values.newsroomOperatorState).toEqual({ saved: "unchanged" });
    expect(store.remove).not.toHaveBeenCalled();
  });
  it("archives retired Octopus fields before removal without changing DEV settings or manual playlists", () => {
    const legacy = { "12": { story: { loop: true, operatorChannel: "B" } } };
    const state = { ...defaultState, selectedItemId: "manual", playlist: [{ id: "manual", assignedChannel: "D" }] };
    const settings = {
      ...defaultSettings,
      showEmptyStories: true,
      mos: { ...defaultSettings.mos, mosID: "DEV", localHost: "192.168.10.25", mediaPort: 10530, rundownPort: 10531 }
    };
    store.seed = { settings, state, newsroomOperatorState: legacy, mosMediaState: { objects: ["preserve"] } };
    const storage = new AppStorage();
    expect(store.set.mock.calls[0][0]).toBe("retiredOctopusWorkflow");
    expect(store.values.retiredOctopusWorkflow).toEqual([
      expect.objectContaining({ settings: { showEmptyStories: true }, newsroomOperatorState: legacy })
    ]);
    expect(store.values).not.toHaveProperty("newsroomOperatorState");
    expect(storage.getSettings()).not.toHaveProperty("showEmptyStories");
    expect(storage.getSettings().mos).toEqual(settings.mos);
    expect(storage.getState()).toEqual(state);
    expect(store.values.mosMediaState).toEqual({ objects: ["preserve"] });
    const writes = store.set.mock.calls.length;
    store.seed = structuredClone(store.values);
    new AppStorage();
    expect(store.set.mock.calls.length).toBe(writes);
  });
  it("does not expose or retain legacy inventory timing values", () => {
    const storage = new AppStorage();
    Object.assign(store.values.settings as object, { idChangePollMs: 1, inventoryFullRefreshMs: 1 });
    const settings = storage.getSettings();
    expect(settings).not.toHaveProperty("idChangePollMs");
    expect(settings).not.toHaveProperty("inventoryFullRefreshMs");
    expect(storage.saveSettings(settings)).not.toHaveProperty("idChangePollMs");
  });
  it("coalesces arrow-navigation persistence, skips identical writes and flushes on shutdown", () => {
    vi.useFakeTimers();
    const storage = new AppStorage();
    storage.saveState({ ...defaultState, selectedItemId: "one" });
    vi.advanceTimersByTime(100);
    storage.saveState({ ...defaultState, selectedItemId: "two" });
    vi.advanceTimersByTime(100);
    expect(store.set).not.toHaveBeenCalled();
    storage.flush();
    expect(store.set).toHaveBeenCalledOnce();
    storage.saveState({ ...defaultState, selectedItemId: "two" });
    vi.advanceTimersByTime(200);
    expect(store.set).toHaveBeenCalledOnce();
    expect(storage.getState().selectedItemId).toBe("two");
  });
});
