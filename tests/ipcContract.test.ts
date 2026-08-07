import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const expectedChannels = [
  "app:getSnapshot",
  "app:saveSettings",
  "app:connect",
  "app:disconnect",
  "app:connectMos",
  "app:disconnectMos",
  "app:requestMosRundowns",
  "app:loadMosRundown",
  "app:removeOfflineMosRundown",
  "app:selectNewsroomStory",
  "app:cueNewsroomStory",
  "app:playNewsroomStory",
  "app:setNewsroomStoryLoop",
  "app:assignNewsroomStoryChannel",
  "app:refreshInventory",
  "app:setInventoryFolder",
  "app:saveState",
  "app:cueItem",
  "app:playItem",
  "app:playChannel",
  "app:pauseChannel",
  "app:ejectChannel",
  "app:setLoop",
  "app:setChannelLoop",
  "app:notify",
  "app:clearTallyMessages",
  "app:openLogsFolder"
];

describe("IPC contract", () => {
  it("keeps main/preload channel names stable", () => {
    const here = dirname(fileURLToPath(import.meta.url));
    const preload = readFileSync(join(here, "../src/preload/preload.ts"), "utf8");
    const main = readFileSync(join(here, "../src/main/appController.ts"), "utf8");
    const ipc = readFileSync(join(here, "../src/main/ipcHandlers.ts"), "utf8");
    const source = `${preload}\n${main}\n${ipc}`;

    for (const channel of expectedChannels) {
      expect(source).toContain(channel);
    }
  });

  it("does not expose legacy sync or outbound on-air/story status paths", () => {
    const here = dirname(fileURLToPath(import.meta.url));
    const preload = readFileSync(join(here, "../src/preload/preload.ts"), "utf8");
    const ipc = readFileSync(join(here, "../src/main/ipcHandlers.ts"), "utf8");
    const mosXml = readFileSync(join(here, "../src/main/mos/mosXml.ts"), "utf8");
    const renderer = readFileSync(join(here, "../src/renderer/components/NewsroomRundownTable.tsx"), "utf8");
    const styles = readFileSync(join(here, "../src/renderer/styles.css"), "utf8");
    const source = `${preload}\n${ipc}\n${mosXml}\n${renderer}\n${styles}`;

    expect(source).not.toContain("syncNewsroomStoryChannel");
    expect(source).not.toContain("buildRoStoryReplace");
    expect(source).not.toContain("buildRoReadyToAir");
    expect(source).not.toContain("buildRoItemStat");
    expect(source).not.toContain('"@_element": "STORY"');
    expect(source).not.toContain("unsynced");
    expect(source).not.toContain("channel-sync");
    expect(source).not.toContain("newsroomChannel");
  });
});
