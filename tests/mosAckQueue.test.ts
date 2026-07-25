import { afterEach, describe, expect, it, vi } from "vitest";
import { MosAckQueue } from "../src/main/mos/mosAckQueue.js";

describe("MOS ACK queue", () => {
  afterEach(() => vi.useRealTimers());

  it("correlates ACKs and sends queued messages in order", () => {
    const sent: string[] = [];
    const queue = new MosAckQueue((xml) => {
      sent.push(xml);
      return true;
    });
    queue.setWritable(true);
    queue.enqueue({ messageID: "1", messageType: "mosObj", rawXml: "one" });
    queue.enqueue({ messageID: "2", messageType: "mosObj", rawXml: "two" });

    expect(sent).toEqual(["one"]);
    expect(queue.acknowledge("wrong")).toBe(false);
    expect(queue.acknowledge("1")).toBe(true);
    expect(sent).toEqual(["one", "two"]);
  });

  it("retries a bounded number of times and recovers after reconnect", () => {
    vi.useFakeTimers();
    const send = vi.fn(() => true);
    const failure = vi.fn();
    const queue = new MosAckQueue(send, 100, 3, failure);
    queue.setWritable(true);
    queue.enqueue({ messageID: "7", messageType: "roElementStat", rawXml: "status" });
    queue.setWritable(false);
    vi.advanceTimersByTime(500);
    expect(send).toHaveBeenCalledTimes(1);

    queue.setWritable(true);
    vi.advanceTimersByTime(300);
    expect(send).toHaveBeenCalledTimes(3);
    expect(failure).toHaveBeenCalledOnce();
    expect(queue.snapshot()).toEqual({ pending: 0, inFlight: null });
  });

  it("suppresses identical queued states", () => {
    const queue = new MosAckQueue(() => true);
    expect(queue.enqueue({ messageID: "1", messageType: "mosObj", rawXml: "same", dedupeKey: "object-a" })).toBe(true);
    expect(queue.enqueue({ messageID: "2", messageType: "mosObj", rawXml: "same", dedupeKey: "object-a" })).toBe(false);
  });
});
