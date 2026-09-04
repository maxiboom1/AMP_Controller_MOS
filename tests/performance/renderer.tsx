// Development-only fixture: actual application components, simulated revisioned IPC.
import { createRoot } from "react-dom/client";
import { App } from "../../src/renderer/App.js";
import { applyUpdate, diffSnapshot, shareEqual } from "../../src/shared/appUpdates.js";
import { clipsFromPaths, reconcileInventory } from "../../src/main/opengear/inventory.js";
import { defaultPlayerState } from "../../src/main/playerState.js";
import type { AppApi, AppSnapshot, AppUpdate, ChannelId } from "../../src/shared/types.js";
import "../../src/renderer/styles.css";

const count = Number(new URLSearchParams(location.search).get("clips")) || 150;
const channels: ChannelId[] = ["A", "B", "C", "D"];
const paths = Array.from({ length: count }, (_, i) => `IMPORTS\\CLIP_${String(i).padStart(4, "0")}`);
const clips = clipsFromPaths(paths, "IMPORTS").map((clip) => ({ ...clip, duration: "00:01:00:00" }));
const endpoint = { state: "connected", lastMessage: "Connected" };
let current = {
  revision: 0,
  appVersion: "2.1.2",
  connectionRequested: true,
  settings: {
    triaIp: "fixture",
    port: 3811,
    workingFolder: "IMPORTS",
    frameRate: 25,
    shortClipThresholdSeconds: 10,
    transportPollMs: 500,
    showEmptyStories: false,
    showSkippedStories: false,
    onAirGuardEnabled: true,
    tallyEnabled: false,
    tallyPort: 8900,
    tallyChannelIds: { A: 6, B: 7, C: 8, D: 9 },
    loggingLevel: "normal",
    shortcuts: { play: "Space", cue: "Enter", loop: "KeyL", assignA: "Digit1", assignB: "Digit2", assignC: "Digit3", assignD: "Digit4" },
    mos: {
      enabled: true,
      mosID: "ABSMOS",
      ncsID: "OCTOPUS",
      octopusIp: "fixture",
      localHost: "localhost",
      mediaPort: 10640,
      rundownPort: 10641,
      reconnectMs: 5000,
      replyToHeartbeats: true
    }
  },
  inventory: { clips, folders: [], selectedFolder: "IMPORTS", loading: false, source: "opengear", stale: false },
  state: {
    selectedFolder: "IMPORTS",
    selectedItemId: clips[0].id,
    playlist: clips.map((clip, i) => ({
      id: clip.id,
      clipName: clip.name,
      commandId: clip.name,
      folder: clip.folder,
      fullPath: clip.fullPath,
      duration: clip.duration,
      online: true,
      loop: false,
      state: "idle",
      assignedChannel: channels[i % 4]
    }))
  },
  newsroom: {
    selectedStoryId: "story-0",
    items: clips.map((clip, i) => ({
      storyID: `story-${i}`,
      storySlug: `Story ${i}`,
      item: String(i),
      clipName: clip.name,
      commandId: clip.name,
      online: true,
      loop: false,
      state: "idle",
      assignedChannel: channels[i % 4],
      newsroomChannel: channels[i % 4],
      operatorChannel: null,
      channelSynced: true,
      channelSyncState: "idle"
    }))
  },
  players: Object.fromEntries(
    channels.map((channel, i) => [
      channel,
      {
        ...defaultPlayerState(channel),
        connection: "connected",
        currentClip: clips[i].name,
        loadedPath: clips[i].name,
        state: "playing",
        timecode: "00:00:00:00",
        remaining: "00:01:00:00"
      }
    ])
  ),
  openGear: { state: "connected", ready: true, endpoint: "fixture:5254", lastInventoryAt: new Date().toISOString() },
  tally: { enabled: false, listening: false, clientCount: 0, port: 8900, lastMessage: "", recentMessages: [] },
  mos: {
    mediaClient: endpoint,
    mediaListener: endpoint,
    rundownClient: endpoint,
    rundownListener: endpoint,
    lastReceivedType: "roList",
    lastRundownReceivedType: "roList",
    lastRundownReceivedAt: new Date().toISOString(),
    lastAck: "",
    lastError: "",
    debugLog: [],
    availableRundowns: [{ roID: "one", roSlug: "Performance rundown", online: true }],
    selectedRundownId: "one",
    selectedRundownSlug: "Performance rundown",
    rundownStories: [],
    loadingRundownId: "",
    lastRundownError: ""
  },
  status: { level: "info", text: "Development fixture", at: new Date().toISOString() }
} as AppSnapshot;
const callbacks = new Set<(update: AppUpdate) => void>();
const profile = {
  rows: {} as Record<string, number>,
  longTasks: [] as number[],
  inventoryPatches: 0,
  changedInventories: false,
  inventoryEnabled: false
};
Object.assign(window, {
  __profile: profile,
  __rowRender: (name: string) => {
    profile.rows[name] = (profile.rows[name] ?? 0) + 1;
  }
});
new PerformanceObserver((list) => {
  profile.longTasks.push(...list.getEntries().map((entry) => entry.duration));
}).observe({ type: "longtask", buffered: false });
function send(update: Omit<AppUpdate, "revision">): void {
  const message = { ...update, revision: current.revision + 1 };
  current = applyUpdate(current, message);
  queueMicrotask(() => callbacks.forEach((callback) => callback(structuredClone(message))));
}
window.tria = new Proxy(
  {
    getSnapshot: async () => structuredClone(current),
    onUpdate: (callback: (update: AppUpdate) => void) => {
      callbacks.add(callback);
      return () => callbacks.delete(callback);
    },
    onMenuAction: () => () => {},
    selectPlaylistItem: async (selectedItemId: string) => send({ sections: {}, state: { selectedItemId } }),
    selectNewsroomStory: async (selectedStoryId: string) => send({ sections: {}, newsroom: { selectedStoryId } })
  },
  { get: (target, property) => Reflect.get(target, property) ?? (async () => {}) }
) as AppApi;
let frame = 0;
setInterval(() => {
  frame = (frame + 1) % 25;
  send({
    sections: {},
    players: Object.fromEntries(
      channels.map((id) => [id, { ...current.players[id], timecode: `00:00:00:${String(frame).padStart(2, "0")}` }])
    )
  });
}, 100);
let inventoryTick = 0;
setInterval(() => {
  if (!profile.inventoryEnabled) return;
  inventoryTick++;
  const changed = profile.changedInventories && inventoryTick % 4 === 0;
  const incoming = [...paths];
  if (changed) incoming[incoming.length - 1] += "_renamed";
  const inventory = reconcileInventory(current.inventory.clips, clipsFromPaths(incoming, "IMPORTS"));
  const items = current.newsroom.items.map((item, i) => (i === count - 1 ? { ...item, online: !changed } : item));
  const next = shareEqual(current, {
    ...current,
    inventory: { ...current.inventory, clips: inventory },
    newsroom: { ...current.newsroom, items }
  });
  const patch = diffSnapshot(current, next);
  if (patch) {
    if (patch.inventory?.clips) profile.inventoryPatches++;
    send(patch);
  }
}, 200);
createRoot(document.getElementById("root")!).render(<App />);
