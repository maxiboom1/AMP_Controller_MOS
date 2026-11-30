import { beforeEach, describe, expect, it, vi } from "vitest";
import { BrowserWindow } from "electron";
import { withShutdownNotice } from "../src/main/shutdownNotice.js";

const { notice, construct } = vi.hoisted(() => {
  const notice = {
    loadURL: vi.fn(),
    show: vi.fn(),
    isDestroyed: vi.fn(),
    destroy: vi.fn()
  };
  return { notice, construct: vi.fn(() => notice) };
});

vi.mock("electron", () => ({
  BrowserWindow: class {
    constructor(options: unknown) {
      return construct(options);
    }
  }
}));

describe("shutdown notice", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    notice.loadURL.mockResolvedValue(undefined);
    notice.isDestroyed.mockReturnValue(false);
  });

  it("shows the operator message before shutdown and remains until it finishes", async () => {
    const parent = {} as BrowserWindow;
    let finish!: () => void;
    const shutdown = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));
    const closing = withShutdownNotice(parent, shutdown);
    await vi.waitFor(() => expect(shutdown).toHaveBeenCalledOnce());

    expect(construct).toHaveBeenCalledWith(expect.objectContaining({ parent, modal: true }));
    expect(decodeURIComponent(notice.loadURL.mock.calls[0][0])).toContain("Updating Octopus Objects before shutdown. Please wait");
    expect(notice.show.mock.invocationCallOrder[0]).toBeLessThan(shutdown.mock.invocationCallOrder[0]);
    expect(notice.destroy).not.toHaveBeenCalled();

    finish();
    await closing;
    expect(notice.destroy).toHaveBeenCalledOnce();
  });

  it("still sends final updates and closes if the notice cannot load", async () => {
    notice.loadURL.mockRejectedValue(new Error("renderer unavailable"));
    const shutdown = vi.fn().mockResolvedValue(undefined);
    await withShutdownNotice({} as BrowserWindow, shutdown);
    expect(shutdown).toHaveBeenCalledOnce();
    expect(notice.show).not.toHaveBeenCalled();
    expect(notice.destroy).toHaveBeenCalledOnce();
  });

  it("uses a disconnect-specific notice for the MOS toggle", async () => {
    await withShutdownNotice({} as BrowserWindow, async () => undefined, true);
    expect(construct).toHaveBeenCalledWith(expect.objectContaining({ title: "Disconnecting MOS" }));
    expect(decodeURIComponent(notice.loadURL.mock.calls[0][0])).toContain("Updating Octopus Objects before MOS disconnect. Please wait");
    expect(notice.destroy).toHaveBeenCalledOnce();
  });

  it("removes the notice if shutdown fails", async () => {
    await expect(withShutdownNotice({} as BrowserWindow, () => Promise.reject(new Error("shutdown failed")))).rejects.toThrow(
      "shutdown failed"
    );
    expect(notice.destroy).toHaveBeenCalledOnce();
  });
});
