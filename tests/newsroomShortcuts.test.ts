import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useChannelPlayShortcuts, useNewsroomShortcuts, usePlaylistShortcuts } from "../src/renderer/hooks/usePlaylistShortcuts.js";
import { defaultSettings } from "../src/main/storage.js";
import type { AppSnapshot } from "../src/shared/types.js";

vi.mock("react", () => ({
  useCallback: (fn: unknown) => fn,
  useRef: (current: unknown) => ({ current }),
  useEffect: (fn: () => unknown) => fn()
}));
vi.mock("electron-store", () => ({ default: class {} }));
beforeEach(() => {
  vi.stubGlobal(
    "HTMLElement",
    class {
      closest() {
        return null;
      }
    }
  );
  vi.stubGlobal("document", { querySelector: vi.fn(() => null) });
});
afterEach(() => vi.unstubAllGlobals());

describe("keyboard mode boundary", () => {
  it.each(["manual", "newsroom"] as const)("toggles the selected %s Auto off preference in both directions without transport", (mode) => {
    const listeners: Array<(e: unknown) => void> = [];
    const setAutoCueHold = vi.fn();
    vi.stubGlobal("window", {
      tria: { setAutoCueHold },
      addEventListener: (_name: string, fn: (e: unknown) => void) => listeners.push(fn)
    });
    for (const hold of [false, true]) {
      const snapshot = {
        settings: defaultSettings,
        state: { selectedItemId: "manual", playlist: [{ id: "manual", autoCueHold: hold }] },
        newsroom: { selectedStoryId: "mos", items: [{ runtimeID: "mos", autoCueHold: hold }] }
      } as AppSnapshot;
      if (mode === "manual") usePlaylistShortcuts(snapshot, vi.fn(), vi.fn());
      else useNewsroomShortcuts(snapshot);
      listeners.at(-1)!({ code: "KeyO", target: null, preventDefault: vi.fn() });
    }
    expect(setAutoCueHold.mock.calls).toEqual([
      [mode, mode === "manual" ? "manual" : "mos", true],
      [mode, mode === "manual" ? "manual" : "mos", false]
    ]);
    vi.mocked(document.querySelector).mockReturnValue({} as never);
    listeners.at(-1)!({ code: "KeyO", target: null });
    expect(setAutoCueHold).toHaveBeenCalledTimes(2);
  });
  it("routes channel Play independently of selection and suppresses modal/edit/repeat dispatch", () => {
    let listener: (event: unknown) => void = () => {};
    const playChannel = vi.fn();
    vi.stubGlobal("window", {
      tria: { playChannel },
      addEventListener: (_name: string, fn: typeof listener) => {
        listener = fn;
      }
    });
    useChannelPlayShortcuts({ settings: defaultSettings } as AppSnapshot);
    for (const code of ["F1", "F2", "F3", "F4"]) listener({ code, target: null, preventDefault: vi.fn() });
    expect(playChannel.mock.calls.map((args) => args[0])).toEqual(["A", "B", "C", "D"]);
    listener({ code: "F1", target: null, repeat: true });
    vi.mocked(document.querySelector).mockReturnValue({} as never);
    listener({ code: "F1", target: null });
    expect(playChannel).toHaveBeenCalledTimes(4);
  });
  it.each(["INPUT", "TEXTAREA", "SELECT"])("ignores transport shortcuts while %s has focus", (tagName) => {
    let listener: (event: unknown) => void = () => {};
    const command = vi.fn();
    vi.stubGlobal("window", {
      tria: { cueNewsroomStory: command, playNewsroomStory: command, selectNewsroomStory: command, assignNewsroomStoryChannel: command },
      addEventListener: (_name: string, fn: typeof listener) => {
        listener = fn;
      }
    });
    useNewsroomShortcuts({ settings: defaultSettings, newsroom: { selectedStoryId: "r1", items: [{ runtimeID: "r1" }] } } as AppSnapshot);
    const target = Object.assign(new HTMLElement(), { tagName });
    for (const code of ["Enter", "Space", "Digit2", "ArrowDown"]) listener({ code, target, preventDefault: vi.fn() });
    expect(command).not.toHaveBeenCalled();
  });
  it("targets the selected MOS item for cue, play, loop, assignment and navigation", () => {
    let listener: (event: unknown) => void = () => {};
    const api = {
      selectNewsroomStory: vi.fn(),
      cueNewsroomStory: vi.fn(),
      playNewsroomStory: vi.fn(),
      setNewsroomStoryLoop: vi.fn(),
      assignNewsroomStoryChannel: vi.fn()
    };
    vi.stubGlobal("window", {
      tria: api,
      addEventListener: (_name: string, fn: typeof listener) => {
        listener = fn;
      }
    });
    const one = { runtimeID: "r1", storyID: "same", itemID: "i1", objID: "o1", loop: false },
      two = { ...one, runtimeID: "r2", itemID: "i2" };
    useNewsroomShortcuts({ settings: defaultSettings, newsroom: { selectedStoryId: "r1", items: [one, two] } } as AppSnapshot);
    for (const code of ["Enter", "Space", "KeyL", "Digit2", "ArrowDown"]) listener({ code, target: null, preventDefault: vi.fn() });
    expect(api.cueNewsroomStory).toHaveBeenCalledWith(one);
    expect(api.playNewsroomStory).toHaveBeenCalledWith(one);
    expect(api.setNewsroomStoryLoop).toHaveBeenCalledWith(one, true);
    expect(api.assignNewsroomStoryChannel).toHaveBeenCalledWith(one, "B");
    expect(api.selectNewsroomStory).toHaveBeenCalledWith(expect.objectContaining({ runtimeID: "r2", itemID: "i2" }));
  });

  it("retains manual operator A-D assignment shortcuts", () => {
    let listener: (event: unknown) => void = () => {};
    vi.stubGlobal("window", {
      addEventListener: (_name: string, fn: typeof listener) => {
        listener = fn;
      }
    });
    const update = vi.fn();
    const item = { id: "manual", clipName: "CLIP", assignedChannel: null, state: "idle" };
    usePlaylistShortcuts(
      { settings: defaultSettings, state: { selectedItemId: "manual", playlist: [item] } } as AppSnapshot,
      vi.fn(),
      update
    );
    listener({ code: "Digit2", target: null, preventDefault: vi.fn() });
    expect(update).toHaveBeenCalledWith([expect.objectContaining({ assignedChannel: "B" })], "manual");
  });
});
