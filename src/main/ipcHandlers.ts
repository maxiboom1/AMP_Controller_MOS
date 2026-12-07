import { BrowserWindow, ipcMain } from "electron";
import type { AppSnapshot, SeekResult } from "../shared/types.js";
import { withShutdownNotice } from "./shutdownNotice.js";

export interface AppIpcController {
  setListContext: (context: unknown) => void;
  autoAssign: (request: unknown) => AppSnapshot;
  setAutoCueHold: (mode: unknown, id: unknown, enabled: unknown) => AppSnapshot;
  setGang: (channel: unknown, enabled: unknown) => AppSnapshot;
  seekChannel: (channel: unknown, frame: unknown, loadedPath: unknown) => Promise<SeekResult>;
  getSnapshot: () => AppSnapshot;
  snapshot: () => AppSnapshot;
  saveSettings: (settings: unknown) => AppSnapshot;
  connect: () => AppSnapshot;
  disconnect: () => AppSnapshot;
  connectMos: () => AppSnapshot;
  disconnectMos: () => Promise<AppSnapshot>;
  requestMosRundowns: () => AppSnapshot;
  loadMosRundown: (roID: unknown) => AppSnapshot;
  removeOfflineMosRundown: (roID: unknown) => AppSnapshot;
  selectNewsroomStory: (storyID: unknown) => AppSnapshot;
  cueNewsroomStory: (target: unknown) => AppSnapshot;
  playNewsroomStory: (target: unknown) => AppSnapshot;
  setNewsroomStoryLoop: (target: unknown, enabled: unknown) => AppSnapshot;
  assignNewsroomStoryChannel: (target: unknown, channel: unknown) => AppSnapshot;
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
  let mosDisconnect: Promise<void> | null = null;
  const handle = (channel: string, listener: Parameters<typeof ipcMain.handle>[1]): void => {
    ipcMain.handle(channel, async (...args) => {
      const result = await listener(...args);
      return channel === "app:getSnapshot" || channel === "app:openLogsFolder" || channel === "app:seekChannel" ? result : undefined;
    });
  };
  handle("app:setListContext", (_event, context: unknown) => controller.setListContext(context));
  handle("app:autoAssign", (_event, request: unknown) => controller.autoAssign(request));
  handle("app:setAutoCueHold", (_event, mode: unknown, id: unknown, enabled: unknown) => controller.setAutoCueHold(mode, id, enabled));
  handle("app:setGang", (_event, channel: unknown, enabled: unknown) => controller.setGang(channel, enabled));
  handle("app:seekChannel", (_event, channel: unknown, frame: unknown, path: unknown) => controller.seekChannel(channel, frame, path));
  handle("app:selectPlaylistItem", (_event, itemId: unknown) => controller.selectPlaylistItem(itemId));
  handle("app:getSnapshot", () => controller.getSnapshot());
  handle("app:saveSettings", async (_event, settings: unknown) => controller.saveSettings(settings));
  handle("app:connect", async () => controller.connect());
  handle("app:disconnect", async () => controller.disconnect());
  handle("app:connectMos", async () => controller.connectMos());
  handle("app:disconnectMos", (event) => {
    if (mosDisconnect) return mosDisconnect;
    const parent = BrowserWindow.fromWebContents(event.sender);
    const disconnect = async (): Promise<void> => {
      await controller.disconnectMos();
    };
    mosDisconnect = (parent ? withShutdownNotice(parent, disconnect, true) : disconnect()).finally(() => {
      mosDisconnect = null;
    });
    return mosDisconnect;
  });
  handle("app:requestMosRundowns", async () => controller.requestMosRundowns());
  handle("app:loadMosRundown", async (_event, roID: unknown) => controller.loadMosRundown(roID));
  handle("app:removeOfflineMosRundown", async (_event, roID: unknown) => controller.removeOfflineMosRundown(roID));
  handle("app:selectNewsroomStory", async (_event, storyID: unknown) => controller.selectNewsroomStory(storyID));
  handle("app:cueNewsroomStory", (_event, target: unknown) => controller.cueNewsroomStory(target));
  handle("app:playNewsroomStory", (_event, target: unknown) => controller.playNewsroomStory(target));
  handle("app:setNewsroomStoryLoop", (_event, target: unknown, enabled: unknown) => controller.setNewsroomStoryLoop(target, enabled));
  handle("app:assignNewsroomStoryChannel", (_event, target: unknown, channel: unknown) =>
    controller.assignNewsroomStoryChannel(target, channel)
  );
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
