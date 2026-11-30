import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { NewsroomRundownTable } from "../src/renderer/components/NewsroomRundownTable.js";
import type { AppSnapshot } from "../src/shared/types.js";

describe("read-only Newsroom view", () => {
  it("renders story numbers and titles with selection and no playback or routing controls", () => {
    const html = renderToStaticMarkup(
      createElement(NewsroomRundownTable, {
        snapshot: {
          mos: { selectedRundownSlug: "MOS-TEST", selectedRundownId: "12", loadingRundownId: "" },
          newsroom: { selectedStoryId: "s1", items: [{ storyID: "s1", storySlug: "Opening", item: "7", skipped: false }] }
        } as AppSnapshot
      })
    );
    expect(html).toContain("Read-only rundown");
    expect(html).toContain("MOS-TEST");
    expect(html).toContain("Opening");
    expect(html).toContain("<td>7</td>");
    expect(html).toContain('class="selected"');
    expect(html).not.toContain("<button");
    expect(html).not.toContain("Clip name");
    expect(html).not.toContain("Cue/Play");
    expect(html).not.toContain("Loop");
  });
});
