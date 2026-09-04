import { afterEach, describe, expect, it, vi } from "vitest";
const store = vi.hoisted(() => ({ values: {} as Record<string, unknown>, set: vi.fn() }));
vi.mock("electron-store", () => ({
  default: class {
    constructor(options: { defaults: Record<string, unknown> }) {
      store.values = structuredClone(options.defaults);
      store.set.mockImplementation((key: string, value: unknown) => {
        store.values[key] = value;
      });
    }
    get(key: string): unknown {
      return store.values[key];
    }
    set(key: string, value: unknown): void {
      store.set(key, value);
    }
  }
}));
import { AppStorage, defaultState } from "../src/main/storage.js";

afterEach(() => {
  vi.clearAllMocks();
  vi.useRealTimers();
});
describe("settings migration and persistence", () => {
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
