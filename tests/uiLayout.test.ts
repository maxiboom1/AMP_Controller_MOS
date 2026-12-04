import { describe, expect, it } from "vitest";
import {
  emptyColumnWidths,
  fitTableColumns,
  minimumTableWidth,
  resizeColumnPair,
  TABLE_COLUMNS,
  type TableMode
} from "../src/shared/uiLayout.js";

describe("contained table resizing", () => {
  it.each(["manual", "newsroom"] as TableMode[])("fits oversized saved %s widths without moving the trailing edge", (mode) => {
    const preferences = { manual: { clip: 1600 }, newsroom: { item: 48, story: 311, clip: 626, loop: 86, state: 68, channel: 112 } };
    for (const space of [minimumTableWidth(mode), 480, 695, 1249]) {
      const fitted = fitTableColumns(mode, preferences, space);
      expect(Object.values(fitted).reduce((a, b) => a + b, 0)).toBeCloseTo(space, 8);
      for (const column of TABLE_COLUMNS[mode]) expect(fitted[column.id]).toBeGreaterThanOrEqual(column.min - 0.000001);
    }
  });
  it("clamps Cue/Play expansion against CH minimum and keeps their shared trailing edge fixed", () => {
    const current = fitTableColumns("newsroom", { ...emptyColumnWidths(), newsroom: { state: 100, channel: 112 } }, 800);
    const next = resizeColumnPair("newsroom", current, "state", 2000);
    expect(next.channel).toBeCloseTo(36);
    expect(next.state + next.channel).toBeCloseTo(current.state + current.channel);
    expect(Object.values(next).reduce((a, b) => a + b, 0)).toBeCloseTo(800);
    expect(resizeColumnPair("newsroom", current, "channel", 900)).toEqual(current);
  });
  it("resizes text columns as a bounded pair without changing any other columns", () => {
    const current = fitTableColumns("newsroom", emptyColumnWidths(), 900);
    const next = resizeColumnPair("newsroom", current, "story", current.story + 40);
    expect(next.story).toBeCloseTo(current.story + 40);
    expect(next.clip).toBeCloseTo(current.clip - 40);
    expect(next.channel).toBe(current.channel);
    expect(next.state).toBe(current.state);
  });
});
