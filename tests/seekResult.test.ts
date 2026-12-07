import { describe, expect, it } from "vitest";
import { isSeekResult } from "../src/shared/seekResult.js";

const confirmation = { ok: true, channel: "B", loadedPath: " exact ", frame: 50, revision: 12 };
describe("runtime seek reply validation", () => {
  it("accepts confirmed and failed outcomes while preserving exact clip names", () => {
    expect(isSeekResult(confirmation)).toBe(true);
    expect(isSeekResult({ ok: false, message: "OGP disconnected" })).toBe(true);
  });
  it.each([
    undefined,
    null,
    {},
    { ok: true },
    { ok: "true" },
    { ok: false },
    { ok: false, message: "" },
    { ...confirmation, channel: "E" },
    { ...confirmation, loadedPath: "" },
    { ...confirmation, frame: -1 },
    { ...confirmation, frame: 1.5 },
    { ...confirmation, frame: NaN },
    { ...confirmation, revision: undefined },
    { ...confirmation, revision: -1 },
    { ...confirmation, revision: Infinity }
  ])("rejects missing or malformed replies: %j", (reply) => {
    expect(isSeekResult(reply)).toBe(false);
  });
});
