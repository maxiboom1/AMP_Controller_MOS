import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { NewsroomRundownTable } from "../src/renderer/components/NewsroomRundownTable.js";
import type { AppSnapshot } from "../src/shared/types.js";
describe("object-backed Newsroom", () => {
  it("renders object readiness and separate runtime rows with playback and local A-D controls", () => {
    const row = {
      runtimeID: "r1",
      storyID: "s1",
      itemID: "i1",
      objID: "o1",
      storySlug: "Opening",
      item: "7",
      skipped: false,
      clipName: "CLIP",
      commandId: "CLIP",
      online: true,
      loop: false,
      assignedChannel: "A",
      state: "idle"
    };
    const snapshot = {
      mos: {
        selectedRundownSlug: "MOS-TEST",
        selectedRundownId: "12",
        loadingRundownId: "",
        objects: [{ objID: "o1", objAir: "READY", objDur: 500 }]
      },
      newsroom: { selectedStoryId: "r1", items: [row, { ...row, runtimeID: "r2", storyID: "s2", itemID: "i2", assignedChannel: null }] }
    } as unknown as AppSnapshot;
    const html = renderToStaticMarkup(createElement(NewsroomRundownTable, { snapshot }));
    expect(html).toContain('data-item-id="r1"');
    expect(html).toContain('data-item-id="r2"');
    expect(html).toContain("READY");
    expect(html).toContain(">Cue</button>");
    expect(html).toContain(">Play</button>");
    expect(html).toContain('title="Assign B"');
    expect(html).toContain('title="Clear assignment"');
    expect(html).not.toContain("Sync");
    expect(html).not.toContain("Read-only");
  });
});
