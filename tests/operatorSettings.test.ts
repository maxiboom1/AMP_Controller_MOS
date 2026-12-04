import { describe, expect, it } from "vitest";
import {
  assignmentToken,
  DEFAULT_OPERATOR,
  operatorSettings,
  planAssignments,
  shortcutSettings,
  type AssignmentRow
} from "../src/shared/operator.js";
import { defaultSettings, sanitizeMosItemState } from "../src/main/storage.js";
import type { AutoAssignRequest } from "../src/shared/types.js";
const request: AutoAssignRequest = {
  mode: "manual",
  roID: "",
  token: "",
  channels: ["C", "A", "B"],
  fillEmptyOnly: false,
  skipCued: true,
  skipPlaying: true,
  excludeText: ""
};
const rows: AssignmentRow[] = Array.from({ length: 6 }, (_, i) => ({
  id: String(i),
  clipName: `clip-${i}`,
  assignedChannel: null,
  state: "idle"
}));
describe("Operator preferences and round-robin assignment", () => {
  it("starts at the selected row and preserves every row above it", () => {
    expect([...planAssignments(rows, { ...request, startFromSelected: true, selectedItemId: "2" })]).toEqual([
      ["2", "A"],
      ["3", "B"],
      ["4", "C"],
      ["5", "A"]
    ]);
    expect([...planAssignments(rows, { ...request, startFromSelected: true, selectedItemId: "2", excludeText: "clip-2" })]).toEqual([
      ["3", "A"],
      ["4", "B"],
      ["5", "C"]
    ]);
  });
  it("rejects missing/stale start rows and malformed start flags without falling back", () => {
    expect(() => planAssignments(rows, { ...request, startFromSelected: true, selectedItemId: null })).toThrow("Select a line");
    expect(() => planAssignments(rows, { ...request, startFromSelected: true, selectedItemId: "missing" })).toThrow("Select a line");
    expect(() => planAssignments(rows, { ...request, startFromSelected: "yes" as never })).toThrow("Invalid start");
  });
  it("does not take an existing O binding and supports disabling Auto off", () => {
    expect(shortcutSettings({ cue: "KeyO" }, defaultSettings.shortcuts)).toMatchObject({ cue: "KeyO", autoOff: "" });
    expect(shortcutSettings({ autoOff: "" }, defaultSettings.shortcuts).autoOff).toBe("");
  });
  it("defaults safely and validates delay/color independently", () => {
    expect(operatorSettings(undefined)).toEqual(DEFAULT_OPERATOR);
    expect(operatorSettings({ autoCueOnEnd: true, autoCueDelaySeconds: 300, playingItemColor: "var(--x)" })).toEqual({
      ...DEFAULT_OPERATOR,
      autoCueOnEnd: true,
      autoCueDelaySeconds: 120
    });
    expect(operatorSettings({ autoCueDelaySeconds: 0, playingItemColor: "#AB12ef" })).toMatchObject({
      autoCueDelaySeconds: 0,
      playingItemColor: "#AB12ef"
    });
  });
  it("cycles in channel order without toggling existing equal assignments", () => {
    expect([...planAssignments(rows, request).values()]).toEqual(["A", "B", "C", "A", "B", "C"]);
    expect(planAssignments([{ ...rows[0], assignedChannel: "A" }], request).size).toBe(0);
  });
  it("excluded/active rows preserve assignments and consume no slots", () => {
    const list = [
      { ...rows[0], clipName: "SKIP This" },
      { ...rows[1], state: "playing" as const, assignedChannel: "D" as const },
      { ...rows[2], state: "cued" as const },
      ...rows.slice(3)
    ];
    expect([...planAssignments(list, { ...request, excludeText: "skip" })]).toEqual([
      ["3", "A"],
      ["4", "B"],
      ["5", "C"]
    ]);
    expect([...planAssignments(list, { ...request, skipCued: false, skipPlaying: false })]).toEqual([
      ["0", "A"],
      ["1", "B"],
      ["2", "C"],
      ["3", "A"],
      ["4", "B"],
      ["5", "C"]
    ]);
  });
  it("supports fill-empty only and independent active protections", () => {
    const list = [
      { ...rows[0], assignedChannel: "D" as const },
      { ...rows[1], state: "cued" as const },
      { ...rows[2], state: "playing" as const }
    ];
    expect([...planAssignments(list, { ...request, fillEmptyOnly: true, skipCued: false })]).toEqual([["1", "A"]]);
    expect([...planAssignments(list, { ...request, skipPlaying: false })]).toEqual([
      ["0", "A"],
      ["2", "B"]
    ]);
  });
  it("rejects empty/invalid pools and tokens detect order, state and assignment changes", () => {
    expect(() => planAssignments(rows, { ...request, channels: [] })).toThrow();
    expect(() => planAssignments(rows, { ...request, channels: ["E"] as never })).toThrow();
    expect(assignmentToken(rows)).not.toBe(assignmentToken([...rows].reverse()));
    expect(assignmentToken(rows)).not.toBe(assignmentToken([{ ...rows[0], state: "playing" }, ...rows.slice(1)]));
  });
  it("keeps Auto holds even without loop or channel", () => {
    expect(sanitizeMosItemState({ ro: { 'mos-object:["ro","s","i","o"]': { autoCueHold: true } } })).toEqual({
      ro: { 'mos-object:["ro","s","i","o"]': { loop: false, assignedChannel: null, autoCueHold: true } }
    });
  });
  it("keeps existing shortcut customizations over new defaults and preserves disabled channel keys", () => {
    const result = shortcutSettings({ play: "F1", channelPlayC: "" }, defaultSettings.shortcuts);
    expect(result.play).toBe("F1");
    expect(result.channelPlayA).toBe("");
    expect(result.channelPlayB).toBe("F2");
    expect(result.channelPlayC).toBe("");
  });
});
