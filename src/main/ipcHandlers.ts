import { ipcMain } from "electron";
import type { AppSnapshot } from "../shared/types.js";

export interface AppIpcController {
  getSnapshot: () => AppSnapshot;
  snapshot: () => AppSnapshot;
  saveSettings: (settings: unknown) => AppSnapshot;
  connect: () => AppSnapshot;
  disconnect: () => AppSnapshot;
  connectMos: () => AppSnapshot;
  disconnectMos: () => AppSnapshot;
  requestMosRundowns: () => AppSnapshot;
  loadMosRundown: (roID: unknown) => AppSnapshot;
  removeOfflineMosRundown: (roID: unknown) => AppSnapshot;
  selectNewsroomStory: (storyID: unknown) => AppSnapshot;
  cueNewsroomStory: (storyID: unknown) => AppSnapshot;
  playNewsroomStory: (storyID: unknown) => AppSnapshot;
  setNewsroomStoryLoop: (storyID: unknown, enabled: unknown) => AppSnapshot;
  assignNewsroomStoryChannel: (storyID: unknown, channel: unknown) => AppSnapshot;
  syncNewsroomStoryChannel: (storyID: unknown) => AppSnapshot;
  refreshInventory: () => AppSnapshot;
  setInventoryFolder: (folder: unknown) => AppSnapshot;
  selectPlaylistItem: (itemId: unknown) => AppSnapshot;
  saveState: (state: unknown) => AppSnapshot;
  cueItem: (itemId: unknown) => AppSnapshot;
  playItem: (itemId: unknown) => AppSnapshot;
  playChannel: (channel: unknown) => AppSnapshot;
  pauseChannel: (channel: unknown) => AppSnapshot;
  ejectChannel: (channel: unknown) => AppSnapshot;
  setLoop: (itemId: unknown, enabled: unknown) => AppSnapshot;
  setChannelLoop: (channel: unknown, enabled: unknown) => AppSnapshot;
  notify: (text: unknown) => AppSnapshot;
  clearTallyMessages: () => AppSnapshot;
  openLogsFolder: () => Promise<string>;
}

export function installAppIpc(controller: AppIpcController): void {
  const handle = (channel: string, listener: Parameters<typeof ipcMain.handle>[1]): void => {
    ipcMain.handle(channel, async (...args) => {
      const result = await listener(...args);
      return channel === "app:getSnapshot" || channel === "app:openLogsFolder" ? result : undefined;
    });
  };
  handle("app:selectPlaylistItem", (_event, itemId: unknown) => controller.selectPlaylistItem(itemId));
  handle("app:getSnapshot", () => controller.getSnapshot());
  handle("app:saveSettings", async (_event, settings: unknown) => controller.saveSettings(settings));
  handle("app:connect", async () => controller.connect());
  handle("app:disconnect", async () => controller.disconnect());
  handle("app:connectMos", async () => controller.connectMos());
  handle("app:disconnectMos", async () => controller.disconnectMos());
  handle("app:requestMosRundowns", async () => controller.requestMosRundowns());
  handle("app:loadMosRundown", async (_event, roID: unknown) => controller.loadMosRundown(roID));
  handle("app:removeOfflineMosRundown", async (_event, roID: unknown) => controller.removeOfflineMosRundown(roID));
  handle("app:selectNewsroomStory", async (_event, storyID: unknown) => controller.selectNewsroomStory(storyID));
  handle("app:cueNewsroomStory", async (_event, storyID: unknown) => controller.cueNewsroomStory(storyID));
  handle("app:playNewsroomStory", async (_event, storyID: unknown) => controller.playNewsroomStory(storyID));
  handle("app:setNewsroomStoryLoop", async (_event, storyID: unknown, enabled: unknown) =>
    controller.setNewsroomStoryLoop(storyID, enabled)
  );
  handle("app:assignNewsroomStoryChannel", async (_event, storyID: unknown, channel: unknown) =>
    controller.assignNewsroomStoryChannel(storyID, channel)
  );
  handle("app:syncNewsroomStoryChannel", async (_event, storyID: unknown) => controller.syncNewsroomStoryChannel(storyID));
  handle("app:refreshInventory", async () => controller.refreshInventory());
  handle("app:setInventoryFolder", async (_event, folder: unknown) => controller.setInventoryFolder(folder));
  handle("app:saveState", async (_event, state: unknown) => controller.saveState(state));
  handle("app:cueItem", async (_event, itemId: unknown) => controller.cueItem(itemId));
  handle("app:playItem", async (_event, itemId: unknown) => controller.playItem(itemId));
  handle("app:playChannel", async (_event, channel: unknown) => controller.playChannel(channel));
  handle("app:pauseChannel", async (_event, channel: unknown) => controller.pauseChannel(channel));
  handle("app:ejectChannel", async (_event, channel: unknown) => controller.ejectChannel(channel));
  handle("app:setLoop", async (_event, itemId: unknown, enabled: unknown) => controller.setLoop(itemId, enabled));
  handle("app:setChannelLoop", async (_event, channel: unknown, enabled: unknown) => controller.setChannelLoop(channel, enabled));
  handle("app:notify", async (_event, text: unknown) => controller.notify(text));
  handle("app:clearTallyMessages", async () => controller.clearTallyMessages());
  handle("app:openLogsFolder", async () => controller.openLogsFolder());
}
