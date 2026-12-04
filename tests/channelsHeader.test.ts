import { Children, isValidElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ChannelsHeader } from "../src/renderer/components/ChannelsHeader.js";

function selectIn(element: ReactElement<any>): ReactElement<any> | undefined {
  if (element.type === "select") return element;
  for (const child of Children.toArray(element.props.children)) {
    if (isValidElement(child)) {
      const select = selectIn(child);
      if (select) return select;
    }
  }
}
afterEach(() => vi.unstubAllGlobals());
describe("Channels header mode control", () => {
  it("changes mode locally without transport or persistence calls", () => {
    const transport = vi.fn();
    vi.stubGlobal("window", { tria: { playChannel: transport, cueItem: transport, saveState: transport } });
    const onModeChange = vi.fn();
    const element = ChannelsHeader({ mode: "manual", onModeChange });
    const select = selectIn(element)!;
    select.props.onChange({ target: { value: "newsroom" } });
    expect(onModeChange).toHaveBeenCalledWith("newsroom");
    expect(transport).not.toHaveBeenCalled();
    expect(renderToStaticMarkup(element)).toContain('aria-label="Rundown mode"');
  });
  it("retains the Newsroom inventory refresh in the Channels header", () => {
    const html = renderToStaticMarkup(ChannelsHeader({ mode: "newsroom", onModeChange: vi.fn() }));
    expect(html).toContain('title="Refresh Tria inventory"');
    expect(html).toContain('value="newsroom" selected=""');
    expect(renderToStaticMarkup(ChannelsHeader({ mode: "manual", onModeChange: vi.fn() }))).not.toContain('title="Refresh Tria inventory"');
  });
});
