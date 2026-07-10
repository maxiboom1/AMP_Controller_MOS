import { describe, expect, it } from "vitest";
import { MosFrameAccumulator } from "../src/main/mos/mosFraming.js";

describe("MOS framing", () => {
  it("emits one complete message", () => {
    const framing = new MosFrameAccumulator();

    expect(framing.push(Buffer.from("<mos><heartbeat/></mos>", "utf8"))).toEqual(["<mos><heartbeat/></mos>"]);
    expect(framing.pendingBytes).toBe(0);
  });

  it("keeps a split message buffered until complete", () => {
    const framing = new MosFrameAccumulator();

    expect(framing.push(Buffer.from("<mos><heartbeat/>", "utf8"))).toEqual([]);
    expect(framing.pendingBytes).toBeGreaterThan(0);
    expect(framing.push(Buffer.from("</mos>", "utf8"))).toEqual(["<mos><heartbeat/></mos>"]);
    expect(framing.pendingBytes).toBe(0);
  });

  it("emits multiple messages from one chunk", () => {
    const framing = new MosFrameAccumulator();

    expect(framing.push(Buffer.from("<mos><a/></mos><mos><b/></mos>", "utf8"))).toEqual(["<mos><a/></mos>", "<mos><b/></mos>"]);
  });

  it("leaves trailing incomplete data buffered", () => {
    const framing = new MosFrameAccumulator();

    expect(framing.push(Buffer.from("<mos><a/></mos><mos><b/>", "utf8"))).toEqual(["<mos><a/></mos>"]);
    expect(framing.pendingBytes).toBe(Buffer.byteLength("<mos><b/>", "utf8"));
  });
});
