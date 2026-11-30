import { gzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { decodeMessage, encodeMessage, inventoryPaths, OpenGearFramer } from "../src/main/opengear/protocol.js";
import { channelRepeats } from "../src/main/opengear/repeat.js";
import { clipsFromPaths, reconcileInventory } from "../src/main/opengear/inventory.js";

describe("openGear wire and inventory", () => {
  it("reassembles compressed frames mixed with fragmented ordinary netstrings", async () => {
    const header = Buffer.from(JSON.stringify({ slot: 0, type: "value", zip: "gzip" }));
    const payload = {
      oid: "explorer.raw_clip_list",
      element: false,
      value: [{ _d_clip_path: { value: "IMPORTS\\ one " } }, { clip_path: "IMPORTS\\two" }]
    };
    const binary = gzipSync(JSON.stringify(payload));
    const mixed = Buffer.concat([Buffer.from(`${header.length},${binary.length}:`), header, binary, Buffer.from(",")]);
    const plain = encodeMessage("keepalive", {});
    const bytes = Buffer.concat([mixed, plain]);
    const framer = new OpenGearFramer();
    const frames: Buffer[] = [];
    for (let i = 0; i < bytes.length; i += 7) frames.push(...framer.push(bytes.subarray(i, i + 7)));
    expect(frames).toHaveLength(2);
    expect(inventoryPaths((await decodeMessage(frames[0]))!)).toEqual(["IMPORTS\\ one ", "IMPORTS\\two"]);
    expect((await decodeMessage(frames[1]))?.type).toBe("keepalive");
  });
  it("reads the full descriptor, distinguishes partial arrays and validates empty inventories", () => {
    expect(inventoryPaths({ type: "device", payload: { params: { "_d_explorer.raw_clip_list": { value: [] } } } })).toEqual([]);
    expect(inventoryPaths({ type: "value", payload: { oid: "explorer.raw_clip_list", element: true, index: 1, value: {} } })).toBe(
      "partial"
    );
    expect(() => inventoryPaths({ type: "value", payload: { oid: "explorer.raw_clip_list", value: [{}] } })).toThrow();
    expect(inventoryPaths({ type: "value", payload: { oid: "mira.channel.1.current_time", value: "00:00:01:00" } })).toBeNull();
  });
  it("rejects corrupt framing and bounded-length violations", async () => {
    for (const text of ["abc:x,", "100000000:x,", "2:{}!"]) expect(() => new OpenGearFramer().push(Buffer.from(text))).toThrow();
    await expect(decodeMessage(Buffer.from("1:x,"))).rejects.toThrow();
  });
  it("preserves exact IDs, excludes other folders, deduplicates, and reuses unchanged rows", () => {
    const clips = clipsFromPaths(
      ["ROOTCLIP", "IMPORTS\\ one ", "IMPORTS\\two", "OTHER\\no", "IMPORTS\\sub\\no", "IMPORTS\\two"],
      "IMPORTS"
    );
    const first = reconcileInventory([], clips);
    expect(first).toHaveLength(2);
    expect(first[0].commandId).toBe(" one ");
    first[0] = { ...first[0], duration: "00:00:10:00" };
    expect(reconcileInventory(first, clips.reverse())).toBe(first);
    const changed = reconcileInventory(first, clipsFromPaths(["IMPORTS\\ one ", "IMPORTS\\renamed"], "IMPORTS"));
    expect(changed[0]).toBe(first[0]);
    expect(changed.map((clip) => clip.name)).toEqual([" one ", "renamed"]);
    expect(reconcileInventory(changed, [])).toEqual([]);
  });
});

describe("OGP repeat feedback", () => {
  it("reads full device rows and partial channel updates without treating clocks as loop changes", () => {
    expect(
      channelRepeats({
        type: "device",
        payload: { params: { "_d_mira.channel": { value: [{ _d_repeat: { value: 2 }, _d_clip_name: { value: "TEST\\ one " } }] } } }
      })
    ).toEqual([{ channel: "A", repeat: 2, clipPath: "TEST\\ one " }]);
    expect(channelRepeats({ type: "value", payload: { oid: "mira.channel.3.repeat", value: 0 } })).toEqual([{ channel: "D", repeat: 0 }]);
    expect(channelRepeats({ type: "value", payload: { oid: "mira.channel.0.current_time", value: 5 } })).toEqual([]);
    expect(channelRepeats({ type: "value", payload: { oid: "mira.channel.99.repeat", value: 1 } })).toEqual([]);
    expect(channelRepeats({ type: "value", payload: { oid: "mira.channel.0.repeat", value: 9 } })).toEqual([]);
  });
  it("matches a drive-qualified folder without trimming clip identifiers", () => {
    expect(clipsFromPaths(["V:/TEST/ one ", "OTHER/no"], "TEST").map((c) => c.commandId)).toEqual([" one "]);
    expect(clipsFromPaths(["TEST/ one "], "V:/TEST").map((c) => c.fullPath)).toEqual(["V:/TEST/ one "]);
  });
});
