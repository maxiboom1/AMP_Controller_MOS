import { contextBridge, ipcRenderer } from "electron";
import type { AppApi, AppSettings, AppUpdate, ChannelId, PersistedState } from "../shared/types.js";

const api: AppApi = {
  getSnapshot: () => ipcRenderer.invoke("app:getSnapshot"),
  saveSettings: (settings: AppSettings) => ipcRenderer.invoke("app:saveSettings", settings),
  connect: () => ipcRenderer.invoke("app:connect"),
  disconnect: () => ipcRenderer.invoke("app:disconnect"),
  connectMos: () => ipcRenderer.invoke("app:connectMos"),
  disconnectMos: () => ipcRenderer.invoke("app:disconnectMos"),
  requestMosRundowns: () => ipcRenderer.invoke("app:requestMosRundowns"),
  loadMosRundown: (roID: string) => ipcRenderer.invoke("app:loadMosRundown", roID),
  removeOfflineMosRundown: (roID: string) => ipcRenderer.invoke("app:removeOfflineMosRundown", roID),
  selectNewsroomStory: (storyID: string) => ipcRenderer.invoke("app:selectNewsroomStory", storyID),
  cueNewsroomStory: (storyID: string) => ipcRenderer.invoke("app:cueNewsroomStory", storyID),
  playNewsroomStory: (storyID: string) => ipcRenderer.invoke("app:playNewsroomStory", storyID),
  setNewsroomStoryLoop: (storyID: string, enabled: boolean) => ipcRenderer.invoke("app:setNewsroomStoryLoop", storyID, enabled),
  assignNewsroomStoryChannel: (storyID: string, channel: ChannelId) =>
    ipcRenderer.invoke("app:assignNewsroomStoryChannel", storyID, channel),
  syncNewsroomStoryChannel: (storyID: string) => ipcRenderer.invoke("app:syncNewsroomStoryChannel", storyID),
  refreshInventory: () => ipcRenderer.invoke("app:refreshInventory"),
  setInventoryFolder: (folder: string) => ipcRenderer.invoke("app:setInventoryFolder", folder),
  selectPlaylistItem: (itemId: string) => ipcRenderer.invoke("app:selectPlaylistItem", itemId),
  saveState: (state: PersistedState) => ipcRenderer.invoke("app:saveState", state),
  cueItem: (itemId: string) => ipcRenderer.invoke("app:cueItem", itemId),
  playItem: (itemId: string) => ipcRenderer.invoke("app:playItem", itemId),
  playChannel: (channel: ChannelId) => ipcRenderer.invoke("app:playChannel", channel),
  pauseChannel: (channel: ChannelId) => ipcRenderer.invoke("app:pauseChannel", channel),
  ejectChannel: (channel: ChannelId) => ipcRenderer.invoke("app:ejectChannel", channel),
  setLoop: (itemId: string, enabled: boolean) => ipcRenderer.invoke("app:setLoop", itemId, enabled),
  setChannelLoop: (channel: ChannelId, enabled: boolean) => ipcRenderer.invoke("app:setChannelLoop", channel, enabled),
  notify: (text: string) => ipcRenderer.invoke("app:notify", text),
  clearTallyMessages: () => ipcRenderer.invoke("app:clearTallyMessages"),
  openLogsFolder: () => ipcRenderer.invoke("app:openLogsFolder"),
  onUpdate: (callback: (snapshot: AppUpdate) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, snapshot: AppUpdate) => callback(snapshot);
    ipcRenderer.on("app:update", listener);
    return () => ipcRenderer.off("app:update", listener);
  },
  onMenuAction: (callback: (action: "settings") => void) => {
    const listener = (_event: Electron.IpcRendererEvent, action: "settings") => callback(action);
    ipcRenderer.on("menu:action", listener);
    return () => ipcRenderer.off("menu:action", listener);
  }
};

contextBridge.exposeInMainWorld("tria", api);
