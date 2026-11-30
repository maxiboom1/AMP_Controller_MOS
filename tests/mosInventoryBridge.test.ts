import { describe, expect, it } from "vitest";
import { MosInventoryBridge } from "../src/main/mos/inventoryBridge.js";
import type { AppSnapshot } from "../src/shared/types.js";

describe("MOS authoritative inventory bridge", () => {
  it("retains the last catalog baseline through stale reads and the known empty AMP fallback", () => {
    const bridge = new MosInventoryBridge();
    const inventory = {
      selectedFolder: "TEST",
      source: "opengear",
      stale: false,
      loading: false,
      clips: [{ commandId: " CLIP ", online: true, duration: "00:00:10:00" }]
    } as AppSnapshot["inventory"];
    expect(bridge.snapshot(inventory, "server", true, 25).complete).toBe(true);
    expect(bridge.snapshot({ ...inventory, stale: true }, "server", true, 25).complete).toBe(false);
    expect(bridge.snapshot({ ...inventory, loading: true }, "server", true, 25).complete).toBe(false);
    expect(bridge.snapshot(inventory, "server", false, 25).complete).toBe(false);
    expect(bridge.snapshot({ ...inventory, source: "amp", clips: [] }, "server", true, 25).complete).toBe(false);
    expect(bridge.snapshot({ ...inventory, source: "amp", clips: [] }, "other-server", true, 25).complete).toBe(true);
    expect(bridge.snapshot({ ...inventory, clips: [] }, "server", true, 25).complete).toBe(true);
    expect(bridge.snapshot({ ...inventory, source: "amp", clips: [] }, "server", true, 25).complete).toBe(true);
  });
});
