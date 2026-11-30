import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useNewsroomShortcuts, usePlaylistShortcuts } from "../src/renderer/hooks/usePlaylistShortcuts.js";
import { defaultSettings } from "../src/main/storage.js";
import type { AppSnapshot } from "../src/shared/types.js";

vi.mock("react", () => ({
  useCallback: (fn: unknown) => fn,
  useRef: (current: unknown) => ({ current }),
  useEffect: (fn: () => unknown) => fn()
}));
vi.mock("electron-store", () => ({ default: class {} }));
beforeEach(() => vi.stubGlobal("HTMLElement", class {}));
afterEach(() => vi.unstubAllGlobals());

describe("keyboard mode boundary", () => {
  it("allows Newsroom navigation while play, cue, loop and assignment keys do nothing", () => {
    let listener: (event: unknown) => void = () => {};
    const select = vi.fn();
    vi.stubGlobal("window", {
      tria: { selectNewsroomStory: select },
      addEventListener: (_name: string, fn: typeof listener) => {
        listener = fn;
      }
    });
    useNewsroomShortcuts({
      settings: defaultSettings,
      newsroom: { selectedStoryId: "one", items: [{ storyID: "one" }, { storyID: "two" }] }
    } as AppSnapshot);
    for (const code of ["Enter", "Space", "KeyL", "Digit1", "Digit2", "Digit3", "Digit4"]) {
      const event = { code, target: null, preventDefault: vi.fn() };
      listener(event);
      expect(event.preventDefault).not.toHaveBeenCalled();
    }
    expect(select).not.toHaveBeenCalled();
    listener({ code: "ArrowDown", target: null, preventDefault: vi.fn() });
    expect(select).toHaveBeenCalledWith("two");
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
