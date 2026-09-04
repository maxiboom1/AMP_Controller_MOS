import { EventEmitter } from "node:events";
import net from "node:net";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AmpClient } from "../src/main/amp/ampClient.js";
import { AMP, buildAmpStringCommand } from "../src/main/amp/ampProtocol.js";
import type { AppSettings } from "../src/shared/types.js";
import type { AppLogger } from "../src/main/logger.js";

vi.mock("node:net", () => ({ default: { createConnection: vi.fn() } }));
class Socket extends EventEmitter {
  write = vi.fn();
  setKeepAlive = vi.fn();
  destroy = vi.fn();
}
let sockets: Socket[];
let client: AmpClient;
beforeEach(() => {
  vi.useFakeTimers();
  sockets = [];
  vi.mocked(net.createConnection).mockImplementation(() => {
    const socket = new Socket();
    sockets.push(socket);
    return socket as unknown as net.Socket;
  });
  client = new AmpClient({ write: vi.fn(async () => {}) } as unknown as AppLogger);
  client.connect({ triaIp: "host", port: 3811 } as AppSettings);
});
afterEach(() => {
  client.disconnect();
  vi.useRealTimers();
});
describe("AMP request correlation", () => {
  it("waits for the greeting before sending commands and does not broadcast TX/RX state", () => {
    const status = vi.fn();
    client.on("status", status);
    sockets[0].emit("connect");
    client.send("A", AMP.PLAY);
    expect(sockets[0].write).toHaveBeenCalledTimes(1);
    sockets[0].emit("data", Buffer.from("1001"));
    expect(sockets[0].write.mock.calls.at(-1)?.[0]).toBe(AMP.PLAY);
    sockets[0].emit("data", Buffer.from("1001"));
    expect(status).toHaveBeenCalledOnce();
  });
  it("keeps active inventory generation while canceling queued scans, retaining transport and duration work", () => {
    const receive = vi.fn();
    client.on("message", receive);
    sockets[0].emit("connect");
    sockets[0].emit("data", Buffer.from("1001"));
    client.send("A", AMP.LIST_FIRST_ID, "first", { scope: "inventory", generation: 1 });
    client.send("A", AMP.LIST_NEXT_ID, "next", { scope: "inventory", generation: 1 });
    client.send("A", AMP.PLAY, "play");
    client.send("A", buildAmpStringCommand("test", AMP.ID_DURATION_REQUEST), "duration", { scope: "duration", generation: 2 });
    client.cancelInventory();
    sockets[0].emit("data", Buffer.from("8014"));
    expect(receive.mock.calls.at(-1)?.[2]).toMatchObject({ scope: "inventory", generation: 1 });
    expect(sockets[0].write.mock.calls.at(-1)?.[0]).toBe(AMP.PLAY);
    sockets[0].emit("data", Buffer.from("8014")); // retired duplicate must not release PLAY
    expect(sockets[0].write.mock.calls.at(-1)?.[0]).toBe(AMP.PLAY);
    sockets[0].emit("data", Buffer.from("1001"));
    expect(sockets[0].write.mock.calls.at(-1)?.[0]).toContain("a217");
    expect(sockets[0].write.mock.calls.some(([command]) => command === AMP.LIST_NEXT_ID)).toBe(false);
  });
  it("closes an unresponsive channel instead of misattributing late replies", () => {
    sockets[0].emit("connect");
    sockets[0].emit("data", Buffer.from("1001"));
    const timeout = vi.fn();
    client.on("timeout", timeout);
    client.send("A", AMP.LIST_FIRST_ID, "first", { scope: "inventory", generation: 5 });
    vi.advanceTimersByTime(1000);
    expect(timeout).toHaveBeenCalledWith("A", expect.objectContaining({ generation: 5 }));
    expect(sockets[0].destroy).toHaveBeenCalledWith(expect.any(Error));
  });
});
