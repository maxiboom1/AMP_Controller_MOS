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
  it("keeps column synchronization retired while exposing object-target playback", () => {
    installAppIpc({} as never);
    const api = vi.mocked(contextBridge.exposeInMainWorld).mock.calls[0][1];
    const channels = vi.mocked(ipcMain.handle).mock.calls.map((call) => call[0]);
    for (const name of ["syncNewsroomStoryChannel"]) {
      expect(api).not.toHaveProperty(name);
      expect(channels).not.toContain(`app:${name}`);
    }
    expect(api).toHaveProperty("cueNewsroomStory");
    expect(api).toHaveProperty("assignNewsroomStoryChannel");
    expect(api).toHaveProperty("cueItem");
    expect(api).toHaveProperty("playChannel");
    expect(channels).toContain("app:selectNewsroomStory");
  });
});
