import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ChannelsHeader } from "../src/renderer/components/ChannelsHeader.js";
import { ModeSelector } from "../src/renderer/components/ModeSelector.js";
describe("workspace mode control", () => {
  it("keeps the Channels heading free of mode and refresh controls", () => {
    const html = renderToStaticMarkup(createElement(ChannelsHeader));
    expect(html).toContain("Available channels");
    expect(html).not.toContain("<select");
    expect(html).not.toContain("<button");
  });
  it("renders the selected mode in the reusable sidebar selector", () => {
    const html = renderToStaticMarkup(createElement(ModeSelector, { mode: "newsroom", onModeChange: vi.fn() }));
    expect(html).toContain('aria-label="Rundown mode"');
    expect(html).toContain('value="newsroom" selected=""');
  });
});
