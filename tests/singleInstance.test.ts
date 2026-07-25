import { describe, expect, it, vi } from "vitest";
import { focusExistingWindow, type FocusableWindow } from "../src/main/singleInstance.js";

function createWindow(overrides: Partial<FocusableWindow> = {}): FocusableWindow {
  return {
    isDestroyed: vi.fn(() => false),
    isMinimized: vi.fn(() => false),
    restore: vi.fn(),
    show: vi.fn(),
    focus: vi.fn(),
    ...overrides
  };
}

describe("focusExistingWindow", () => {
  it("restores, shows, and focuses a minimized window", () => {
    const window = createWindow({ isMinimized: vi.fn(() => true) });

    expect(focusExistingWindow(window)).toBe(true);
    expect(window.restore).toHaveBeenCalledOnce();
    expect(window.show).toHaveBeenCalledOnce();
    expect(window.focus).toHaveBeenCalledOnce();
  });

  it("shows and focuses a window that is not minimized", () => {
    const window = createWindow();

    expect(focusExistingWindow(window)).toBe(true);
    expect(window.restore).not.toHaveBeenCalled();
    expect(window.show).toHaveBeenCalledOnce();
    expect(window.focus).toHaveBeenCalledOnce();
  });

  it("does not interact with a missing or destroyed window", () => {
    const destroyedWindow = createWindow({ isDestroyed: vi.fn(() => true) });

    expect(focusExistingWindow(null)).toBe(false);
    expect(focusExistingWindow(destroyedWindow)).toBe(false);
    expect(destroyedWindow.restore).not.toHaveBeenCalled();
    expect(destroyedWindow.show).not.toHaveBeenCalled();
    expect(destroyedWindow.focus).not.toHaveBeenCalled();
  });
});
