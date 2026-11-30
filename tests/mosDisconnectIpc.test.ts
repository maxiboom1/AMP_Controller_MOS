import { beforeEach, describe, expect, it, vi } from "vitest";
import { installAppIpc, type AppIpcController } from "../src/main/ipcHandlers.js";

const { handlers, fromWebContents, notice } = vi.hoisted(() => ({
  handlers: new Map<string, (...args: any[]) => Promise<unknown>>(),
  fromWebContents: vi.fn(),
  notice: vi.fn(async (_parent: unknown, disconnect: () => Promise<void>) => disconnect())
}));

vi.mock("electron", () => ({
  ipcMain: { handle: (name: string, handler: (...args: any[]) => Promise<unknown>) => handlers.set(name, handler) },
  BrowserWindow: { fromWebContents }
}));
vi.mock("../src/main/shutdownNotice.js", () => ({ withShutdownNotice: notice }));

describe("MOS disconnect IPC", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    handlers.clear();
  });

  it("shares one notice and disconnect operation for repeated toggle requests, then allows another request", async () => {
    const parent = {};
    fromWebContents.mockReturnValue(parent);
    let finish!: () => void;
    const disconnectMos = vi.fn(() => new Promise<any>((resolve) => (finish = () => resolve({}))));
    installAppIpc({ disconnectMos } as unknown as AppIpcController);
    const invoke = handlers.get("app:disconnectMos")!;
    const first = invoke({ sender: {} });
    const second = invoke({ sender: {} });
    expect(notice).toHaveBeenCalledWith(parent, expect.any(Function), true);
    expect(notice).toHaveBeenCalledOnce();
    expect(disconnectMos).toHaveBeenCalledOnce();
    finish();
    expect(await first).toBeUndefined();
    expect(await second).toBeUndefined();

    const next = invoke({ sender: {} });
    expect(disconnectMos).toHaveBeenCalledTimes(2);
    finish();
    await next;
  });

  it("still disconnects if the requesting window is gone", async () => {
    fromWebContents.mockReturnValue(null);
    const disconnectMos = vi.fn().mockResolvedValue({});
    installAppIpc({ disconnectMos } as unknown as AppIpcController);
    await handlers.get("app:disconnectMos")!({ sender: {} });
    expect(disconnectMos).toHaveBeenCalledOnce();
    expect(notice).not.toHaveBeenCalled();
  });
});
