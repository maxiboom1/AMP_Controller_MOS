import { describe, expect, it, vi } from "vitest";
import { MosRouter } from "../src/main/mos/mosRouter.js";
import { defaultSettings } from "../src/main/storage.js";

describe("MOS router ACK policy", () => {
  it("ACKs rundown mutation messages with the correlated message ID", async () => {
    const send = vi.fn(() => true);
    const router = new MosRouter(
      { write: vi.fn(async () => undefined) },
      {
        settings: () => defaultSettings.mos,
        nextMessageID: () => 999,
        recordDebug: vi.fn()
      }
    );
    const result = await router.route(
      "<mos><mosID>OCTOPUS</mosID><ncsID>ABSMOS</ncsID><messageID>42</messageID><roStoryReplace><roID>r1</roID></roStoryReplace></mos>",
      { name: "rundownListener", role: "listener", send }
    );

    expect(result.ackSent).toBe(true);
    expect(send).toHaveBeenCalledOnce();
    expect(send.mock.calls[0][0]).toContain("<messageID>42</messageID>");
  });

  it("does not ACK responses, lists, or ACK messages", async () => {
    const send = vi.fn(() => true);
    const router = new MosRouter(
      { write: vi.fn(async () => undefined) },
      {
        settings: () => defaultSettings.mos,
        nextMessageID: () => 1,
        recordDebug: vi.fn()
      }
    );
    const endpoint = { name: "rundownClient" as const, role: "client" as const, send };

    await router.route("<mos><messageID>1</messageID><roList><roID>r1</roID></roList></mos>", endpoint);
    await router.route("<mos><messageID>2</messageID><roAck><roID>r1</roID></roAck></mos>", endpoint);

    expect(send).not.toHaveBeenCalled();
  });
});
