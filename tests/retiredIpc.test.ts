import { describe, expect, it, vi } from "vitest";
import { contextBridge, ipcMain } from "electron";
import { installAppIpc } from "../src/main/ipcHandlers.js";
import "../src/preload/preload.js";

vi.mock("electron", () => ({
  contextBridge: { exposeInMainWorld: vi.fn() },
  ipcMain: { handle: vi.fn() },
  ipcRenderer: { invoke: vi.fn() }
}));

describe("retired Octopus routing IPC", () => {
  it("exposes and registers no legacy playback, override or sync operations", () => {
    installAppIpc({} as never);
    const api = vi.mocked(contextBridge.exposeInMainWorld).mock.calls[0][1];
    const channels = vi.mocked(ipcMain.handle).mock.calls.map((call) => call[0]);
    for (const name of [
      "cueNewsroomStory",
      "playNewsroomStory",
      "setNewsroomStoryLoop",
      "assignNewsroomStoryChannel",
      "syncNewsroomStoryChannel"
    ]) {
      expect(api).not.toHaveProperty(name);
      expect(channels).not.toContain(`app:${name}`);
    }
    expect(api).toHaveProperty("cueItem");
    expect(api).toHaveProperty("playChannel");
    expect(channels).toContain("app:selectNewsroomStory");
  });
});
