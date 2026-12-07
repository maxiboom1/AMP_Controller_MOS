import { beforeEach, describe, expect, it, vi } from "vitest";
import { contextBridge, ipcMain, ipcRenderer } from "electron";
import { installAppIpc, type AppIpcController } from "../src/main/ipcHandlers.js";
import type { AppApi, AppSnapshot, SeekResult } from "../src/shared/types.js";
import "../src/preload/preload.js";

vi.mock("electron", () => ({
  BrowserWindow: { fromWebContents: vi.fn(() => null) },
  contextBridge: { exposeInMainWorld: vi.fn() },
  ipcMain: { handle: vi.fn() },
  ipcRenderer: { invoke: vi.fn() }
}));

const api = vi.mocked(contextBridge.exposeInMainWorld).mock.calls[0][1] as AppApi;
beforeEach(() => {
  vi.mocked(ipcMain.handle).mockClear();
  vi.mocked(ipcRenderer.invoke).mockReset();
  vi.mocked(ipcRenderer.invoke).mockImplementation(async (channel, ...args) => {
    const handler = vi.mocked(ipcMain.handle).mock.calls.find(([name]) => name === channel)?.[1];
    if (!handler) throw new Error(`Missing handler ${channel}`);
    return handler({ sender: {} } as Electron.IpcMainInvokeEvent, ...args);
  });
});

describe("seek result through the real IPC wrapper and preload", () => {
  it.each(["A", "B", "C", "D"] as const)("delivers the asynchronous %s confirmation without discarding it", async (channel) => {
    let finish!: (result: SeekResult) => void;
    const seekChannel = vi.fn(
      () =>
        new Promise<SeekResult>((resolve) => {
          finish = resolve;
        })
    );
    installAppIpc({ seekChannel } as unknown as AppIpcController);
    const pending = api.seekChannel(channel, 50, " exact ");
    expect(seekChannel).toHaveBeenCalledExactlyOnceWith(channel, 50, " exact ");
    const result: SeekResult = { ok: true, channel, loadedPath: " exact ", frame: 50, revision: 12 };
    finish(result);
    expect(await pending).toEqual(result);
  });
  it("delivers a rejected seek outcome without treating it as success", async () => {
    const failure: SeekResult = { ok: false, message: "Stopped-position confirmation timed out" };
    installAppIpc({ seekChannel: vi.fn(async () => failure) } as unknown as AppIpcController);
    expect(await api.seekChannel("B", 50, " exact ")).toEqual(failure);
  });
  it("propagates an IPC/controller exception to the renderer's rejection handler", async () => {
    installAppIpc({
      seekChannel: vi.fn(async () => {
        throw new Error("Disconnected");
      })
    } as unknown as AppIpcController);
    await expect(api.seekChannel("C", 50, " exact ")).rejects.toThrow("Disconnected");
  });
  it("keeps ordinary command replies empty and preserves existing read replies", async () => {
    const snapshot = { revision: 7 } as AppSnapshot;
    installAppIpc({
      playChannel: vi.fn(() => snapshot),
      getSnapshot: () => snapshot,
      openLogsFolder: async () => "logs"
    } as unknown as AppIpcController);
    expect(await api.playChannel("A")).toBeUndefined();
    expect(await api.getSnapshot()).toEqual(snapshot);
    expect(await api.openLogsFolder()).toBe("logs");
  });
});
