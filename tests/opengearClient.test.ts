import { EventEmitter } from "node:events";
import net from "node:net";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OpenGearClient } from "../src/main/opengear/client.js";
import { encodeMessage } from "../src/main/opengear/protocol.js";
import type { AppLogger } from "../src/main/logger.js";
import { CHANNELS } from "../src/shared/channels.js";

vi.mock("node:net", () => ({ default: { createConnection: vi.fn() } }));
class Socket extends EventEmitter {
  connecting = false;
  write = vi.fn();
  setKeepAlive = vi.fn();
  destroy = vi.fn();
}
const logger = { isDebug: false, write: vi.fn(async () => {}) };
let sockets: Socket[];
let client: OpenGearClient;
const settle = async () => {
  for (let i = 0; i < 12; i++) await Promise.resolve();
};
const inventory = (value: unknown = []) => encodeMessage("value", { oid: "explorer.raw_clip_list", element: false, value });
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-09-04T00:00:00Z"));
  sockets = [];
  logger.isDebug = false;
  logger.write.mockClear();
  vi.mocked(net.createConnection).mockImplementation(() => {
    const socket = new Socket();
    sockets.push(socket);
    return socket as unknown as net.Socket;
  });
  client = new OpenGearClient(logger as unknown as AppLogger);
});
afterEach(() => {
  client.disconnect();
  vi.useRealTimers();
});

describe("openGear lifecycle", () => {
  it("positions A–D independently with the real shared-descriptor table shape and per-clip units", async () => {
    client.connect("host");
    sockets[0].emit("connect");
    const durations = [100, 100, 1032, 200],
      units = [2, 1, 2, 2],
      nativeLengths = [200, 100, 2065, 400]; // C's real odd-length case: 00:00:41:07 at 25 fps.
    const rows = CHANNELS.map((channel, index) => ({
      clip_name: `IMPORTS\\ ${channel} exact `,
      ...(index === 0 ? { _d_speed: { readonly: false, value: 100 } } : { speed: 100 }),
      _d_position: { readonly: false, value: 10, constraint: { max: nativeLengths[index] } }
    }));
    sockets[0].emit("data", encodeMessage("device", { params: { "_d_mira.channel": { value: rows } } }));
    await settle();
    const completed: string[] = [];
    const pending = CHANNELS.map((channel, index) => {
      expect(client.canSeek(channel, ` ${channel} exact `, durations[index])).toBe(true);
      return client.seek(channel, ` ${channel} exact `, 50, durations[index]).then(() => completed.push(channel));
    });
    for (const [index, channel] of [...CHANNELS.entries()].reverse()) {
      expect(client.seekPending(channel)).toBe(true);
      sockets[0].emit(
        "data",
        encodeMessage("value", {
          oid: "mira.channel",
          element: true,
          index,
          value: { clip_name: ` ${channel} exact `, speed: 0, position: 10 }
        })
      );
      await settle();
      expect(completed).not.toContain(channel);
      sockets[0].emit(
        "data",
        encodeMessage("value", {
          oid: "mira.channel",
          element: true,
          index,
          value: { clip_name: ` ${channel} exact `, speed: 0, position: 50 * units[index] }
        })
      );
      await settle();
      expect(client.seekPending(channel)).toBe(false);
    }
    await Promise.all(pending);
    expect(completed).toEqual(["D", "C", "B", "A"]);
    const writes = sockets[0].write.mock.calls.map((call) => call[0].toString()).filter((wire) => wire.includes('"type":"value"'));
    expect(writes).toHaveLength(8);
    CHANNELS.forEach((channel, index) => {
      expect(writes.some((wire) => wire.includes(`"oid":"mira.channel.${index}.speed"`) && wire.includes('"value":0'))).toBe(true);
      expect(
        writes.some((wire) => wire.includes(`"oid":"mira.channel.${index}.position"`) && wire.includes(`"value":${50 * units[index]}`))
      ).toBe(true);
    });
    client.disconnect();
    CHANNELS.forEach((channel, index) => expect(client.canSeek(channel, ` ${channel} exact `, durations[index])).toBe(false));
  });
  it("refreshes clip-bound seek metadata after cue without reconnecting or writing transport", async () => {
    client.connect("host");
    sockets[0].emit("connect");
    const row = (clip: string, max: number) => ({
      _d_clip_name: { value: clip },
      _d_speed: { value: 0, readonly: false },
      _d_position: { value: 0, readonly: false, constraint: { max } }
    });
    sockets[0].emit("data", encodeMessage("device", { params: { "_d_mira.channel": { value: [row("old", 200)] } } }));
    await settle();
    expect(client.canSeek("A", "old", 100)).toBe(true);
    sockets[0].emit("data", encodeMessage("param", { oid: "mira.channel.0.position", readonly: false, constraint: { max: 400 } }));
    sockets[0].emit("data", encodeMessage("value", { oid: "mira.channel.0.clip_name", value: "new" }));
    await settle();
    expect(client.canSeek("A", "new", 200)).toBe(false);
    expect(
      sockets[0].write.mock.calls.some(
        (c) => c[0].toString().includes('"type":"param-request"') && c[0].toString().includes('"oid":"mira.channel"')
      )
    ).toBe(true);
    sockets[0].emit("data", encodeMessage("param", { oid: "mira.channel", value: [row("new", 400)] }));
    await settle();
    expect(client.canSeek("A", "new", 200)).toBe(true);
    expect(client.canSeek("A", "old", 100)).toBe(false);
    expect(sockets[0].write.mock.calls.some((c) => c[0].toString().includes('"type":"value"'))).toBe(false);
  });
  it("writes bidirectional OGP value messages, and waits for fresh stopped-position feedback", async () => {
    client.connect("host");
    sockets[0].emit("connect");
    const row = {
      _d_clip_name: { value: " exact " },
      _d_speed: { value: 100, readonly: false },
      _d_position: { value: 10, readonly: false, constraint: { min: 0, max: 200 } }
    };
    sockets[0].emit("data", encodeMessage("device", { params: { "_d_mira.channel": { value: [row] } } }));
    await settle();
    expect(client.canSeek("A", " exact ", 100)).toBe(true);
    const done = client.seek("A", " exact ", 50, 100);
    expect(client.seekPending("A")).toBe(true);
    const wires = () => sockets[0].write.mock.calls.map((call) => call[0].toString());
    expect(wires().some((w) => w.includes('"oid":"mira.channel"') && w.includes('"element":true') && w.includes('"index":0'))).toBe(true);
    expect(wires().some((w) => w.includes('"type":"value"') && w.includes('"oid":"mira.channel.0.speed"') && w.includes('"value":0'))).toBe(
      true
    );
    sockets[0].emit(
      "data",
      encodeMessage("value", { oid: "mira.channel", element: true, index: 0, value: { clip_name: " exact ", speed: 0, position: 10 } })
    );
    await settle();
    expect(wires().some((w) => w.includes('"oid":"mira.channel.0.position"') && w.includes('"value":100'))).toBe(true);
    sockets[0].emit(
      "data",
      encodeMessage("value", { oid: "mira.channel", element: true, index: 0, value: { clip_name: " exact ", speed: 0, position: 100 } })
    );
    await settle();
    await done;
    expect(client.seekPending("A")).toBe(false);
  });
  it("requests a full list on partial initialization/update and detects silent connections", async () => {
    client.connect("host");
    sockets[0].emit("connect");
    sockets[0].emit("data", encodeMessage("value", { oid: "explorer.raw_clip_list", element: 0, value: {} }));
    await settle();
    expect(client.getStatus().ready).toBe(false);
    expect(sockets[0].write.mock.calls.at(-1)?.[0].toString()).toContain("value-request");
    sockets[0].emit("data", inventory());
    await settle();
    await vi.advanceTimersByTimeAsync(15000);
    expect(client.getStatus().state).toBe("error");
  });
  it("waits for a valid list, verifies at 30 seconds, and reconnects on missing responses", async () => {
    const received = vi.fn();
    client.on("inventory", received);
    client.connect("192.168.10.42");
    sockets[0].emit("connect");
    expect(client.getStatus().ready).toBe(false);
    expect(sockets[0].write.mock.calls[0][0].toString()).toContain('"detail":"full"');
    sockets[0].emit("data", inventory([{ clip_path: "IMPORTS\\one" }]));
    await settle();
    expect(client.getStatus().ready).toBe(true);
    expect(received).toHaveBeenCalledWith(["IMPORTS\\one"]);
    for (let i = 0; i < 6; i++) {
      sockets[0].emit("data", encodeMessage("keepalive", {}));
      await vi.advanceTimersByTimeAsync(5000);
    }
    expect(sockets[0].write.mock.calls.at(-1)![0].toString()).toContain("value-request");
    await vi.advanceTimersByTimeAsync(5000);
    expect(client.getStatus().ready).toBe(false);
    await vi.advanceTimersByTimeAsync(5000);
    expect(sockets).toHaveLength(2);
  });
  it("does not retry after explicit disconnect and rejects old socket data", async () => {
    const receive = vi.fn();
    client.on("inventory", receive);
    client.connect("host");
    const old = sockets[0];
    client.disconnect();
    old.emit("data", inventory());
    await vi.advanceTimersByTimeAsync(60000);
    expect(sockets).toHaveLength(1);
    expect(receive).not.toHaveBeenCalled();
  });
  it("times out initialization and records only event names in normal mode", async () => {
    client.connect("host");
    await vi.advanceTimersByTimeAsync(5000);
    expect(client.getStatus().state).toBe("error");
    expect(logger.write.mock.calls.every((args: unknown[]) => args[2] === undefined)).toBe(true);
  });
  it("logs raw frames only in debug, including ignored transport traffic", async () => {
    client.connect("host");
    sockets[0].emit("connect");
    const raw = encodeMessage("value", { oid: "mira.channel.1.current_time", value: "00:00:01:00" });
    sockets[0].emit("data", raw);
    await settle();
    expect(logger.write.mock.calls.some((args: unknown[]) => args[0] === "RX")).toBe(false);
    logger.isDebug = true;
    sockets[0].emit("data", raw);
    await settle();
    expect(logger.write).toHaveBeenCalledWith("RX", "opengear.received", expect.objectContaining({ wireBase64: raw.toString("base64") }));
  });
});
