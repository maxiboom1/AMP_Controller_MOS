import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { NewsroomRow, NewsroomRundownTable } from "../src/renderer/components/NewsroomRundownTable.js";
import type { AppSnapshot, NewsroomRundownItem } from "../src/shared/types.js";
import { defaultSettings } from "../src/main/storage.js";
describe("object-backed Newsroom", () => {
  it("adds Auto while retaining state-only transport and assigned-channel presentation", () => {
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
      settings: defaultSettings,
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
    expect([...html.matchAll(/<th><span>(.*?)<\/span>/g)].map((match) => match[1])).toEqual([
      "Item",
      "Story",
      "Clip name",
      "Loop",
      "Auto off",
      "Cue/Play",
      "Ch"
    ]);
    expect(html).toContain('<span class="channel-chip" title="Channel A">A</span>');
    expect(html).toContain('<span class="channel-chip" title="No channel">-</span>');
    expect(html).not.toContain(">Cue</button>");
    expect(html).not.toContain(">Play</button>");
    expect(html).not.toContain("Assign B");
    expect(html).not.toContain("Clear assignment");
    expect(html).not.toContain("READY");
    expect(html).not.toContain('title="Refresh Tria inventory"');
    expect(html).not.toContain('class="section-title"');
    expect(html).toContain('aria-label="MOS-TEST"');
    expect(html).not.toContain("Sync");
    expect(html).not.toContain("Read-only");
  });

  it.each(["idle", "cued", "playing"] as const)("shows only the current %s transport state", (state) => {
    const item = {
      runtimeID: "r1",
      storyID: "s1",
      itemID: "i1",
      objID: "o1",
      storySlug: "Opening",
      clipName: "CLIP",
      commandId: "CLIP",
      online: true,
      loop: false,
      assignedChannel: "B",
      state
    } as NewsroomRundownItem;
    const html = renderToStaticMarkup(createElement(NewsroomRow, { item, selected: true }));
    if (state === "idle") expect(html).not.toContain("state-pill");
    else expect(html).toContain(`<span class="state-pill ${state}">${state.toUpperCase()}</span>`);
    expect(html).toContain('<span class="channel-chip" title="Channel B">B</span>');
    expect(html).not.toContain("newsroom-playback");
    expect(html).not.toContain("newsroom-channels");
  });
});
