import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { defaultPlayerState } from "../src/main/playerState.js";
import { PlayerPanel } from "../src/renderer/components/PlayerPanel.js";
import { ClipPosition } from "../src/renderer/components/ClipPosition.js";
import { ChannelStatusIndicator } from "../src/renderer/components/ChannelStatusIndicator.js";

const player = {
  ...defaultPlayerState("A"),
  connection: "connected" as const,
  currentClip: "EXACT CLIP",
  loadedPath: " EXACT CLIP ",
  state: "cued" as const,
  timecode: "00:00:20:00",
  remaining: "00:00:20:00",
  clipDuration: "00:00:40:00"
};
describe("channel presentation", () => {
  it.each(["playing", "cued", "idle"] as const)("shows a read-only %s badge after the letter", (state) => {
    const html = renderToStaticMarkup(createElement(PlayerPanel, { player: { ...player, state }, channel: "A", frameRate: 25 }));
    expect(html).toContain(`channel-status-indicator ${state}`);
    expect(html.indexOf("player-channel")).toBeLessThan(html.indexOf("channel-status-indicator"));
    expect(html).toContain(`Channel A: ${state.toUpperCase()}`);
  });
  it("marks disconnected transport as last known", () => {
    const html = renderToStaticMarkup(
      createElement(ChannelStatusIndicator, { player: { ...player, connection: "disconnected", state: "playing" } })
    );
    expect(html).toContain("last-known");
    expect(html).toContain("last known PLAYING; disconnected");
    expect(html).not.toContain("<button");
  });
  it("keeps empty channel name and both TC placeholders visible", () => {
    const html = renderToStaticMarkup(createElement(PlayerPanel, { player: defaultPlayerState("B"), channel: "B", frameRate: 25 }));
    expect(html).toContain("No clip");
    expect(html.match(/--:--:--:--/g)).toHaveLength(2);
    expect(html).toContain('aria-label="Channel B clip position"');
    expect(html).toContain('aria-valuetext="Position unavailable"');
    expect(html).not.toContain("aria-valuenow");
    expect(html).not.toContain("Vtr2");
  });
  it("displays confirmed position, original transport controls and on-air information", () => {
    const html = renderToStaticMarkup(createElement(PlayerPanel, { player: { ...player, onAir: true }, channel: "A", frameRate: 25 }));
    expect(html).toContain('aria-valuenow="50"');
    expect(html).toContain('aria-label="Channel A is on-air"');
    expect(html).toContain('title="Play A"');
    expect(html).toContain('title="Pause"');
    expect(html).toContain('title="Eject"');
    expect(html).toContain('aria-label="Loop channel A"');
    expect(html).not.toContain("Vtr1");
  });
  it("makes disconnected or unconfirmed positions unavailable", () => {
    for (const current of [
      { ...player, clipDuration: null },
      { ...player, connection: "disconnected" as const }
    ]) {
      const html = renderToStaticMarkup(createElement(PlayerPanel, { player: current, channel: "A", frameRate: 25 }));
      expect(html).not.toContain("aria-valuenow");
    }
  });
  it("renders position as display content without an interactive input/button", () => {
    const html = renderToStaticMarkup(createElement(ClipPosition, { channel: "A", percentage: 0 }));
    expect(html).toContain('role="progressbar"');
    expect(html).toContain('aria-valuenow="0"');
    expect(html).not.toMatch(/<input|<button|tabindex|role="slider"/);
  });
  it.each(["playing", "cued", "idle"] as const)("highlights only the appropriate transport in %s", (state) => {
    const html = renderToStaticMarkup(
      createElement(PlayerPanel, { player: { ...player, state, seekAvailable: true }, channel: "A", frameRate: 25 })
    );
    const buttons = html.match(/<button[^>]+>/g) ?? [];
    const active = buttons.filter((button) => button.includes("transport-active"));
    expect(active).toHaveLength(state === "idle" ? 0 : 1);
    if (state !== "idle") expect(active[0]).toContain(state === "playing" ? 'title="Play A"' : 'title="Pause"');
    expect(buttons.find((button) => button.includes('aria-label="Rewind to Start A"'))).not.toContain("disabled");
  });
  it("disables rewind and active highlights without a usable connected clip", () => {
    for (const change of [{ connection: "disconnected" as const }, { seekPending: true }, { seekAvailable: false }]) {
      const html = renderToStaticMarkup(
        createElement(PlayerPanel, { player: { ...player, seekAvailable: true, ...change }, channel: "A", frameRate: 25 })
      );
      expect(html.match(/<button[^>]+>/g)?.find((button) => button.includes('aria-label="Rewind to Start A"'))).toContain("disabled");
      if (change.connection) expect(html).not.toContain("transport-active");
    }
  });
});
