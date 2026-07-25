import { contextBridge, ipcRenderer } from "electron";
import type { AppApi, AppSettings, AppSnapshot, ChannelId, NewsroomItemTarget, PersistedState } from "../shared/types.js";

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
  selectNewsroomStory: (target: NewsroomItemTarget) => ipcRenderer.invoke("app:selectNewsroomStory", target),
  cueNewsroomStory: (target: NewsroomItemTarget) => ipcRenderer.invoke("app:cueNewsroomStory", target),
  playNewsroomStory: (target: NewsroomItemTarget) => ipcRenderer.invoke("app:playNewsroomStory", target),
  setNewsroomStoryLoop: (target: NewsroomItemTarget, enabled: boolean) => ipcRenderer.invoke("app:setNewsroomStoryLoop", target, enabled),
  assignNewsroomStoryChannel: (target: NewsroomItemTarget, channel: ChannelId) =>
    ipcRenderer.invoke("app:assignNewsroomStoryChannel", target, channel),
  syncNewsroomStoryChannel: (target: NewsroomItemTarget) => ipcRenderer.invoke("app:syncNewsroomStoryChannel", target),
  refreshInventory: () => ipcRenderer.invoke("app:refreshInventory"),
  setInventoryFolder: (folder: string) => ipcRenderer.invoke("app:setInventoryFolder", folder),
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
  onSnapshot: (callback: (snapshot: AppSnapshot) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, snapshot: AppSnapshot) => callback(snapshot);
    ipcRenderer.on("app:snapshot", listener);
    return () => ipcRenderer.off("app:snapshot", listener);
  },
  onMenuAction: (callback: (action: "settings") => void) => {
    const listener = (_event: Electron.IpcRendererEvent, action: "settings") => callback(action);
    ipcRenderer.on("menu:action", listener);
    return () => ipcRenderer.off("menu:action", listener);
  }
};

contextBridge.exposeInMainWorld("tria", api);
