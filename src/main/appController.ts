import { app, BrowserWindow } from "electron";
import { diffSnapshot, shareEqual } from "../shared/appUpdates.js";
import type { LoopFeedback, PlaylistItem, OpenGearStatus } from "../shared/types.js";
import type { AmpCommandContext } from "./amp/ampClient.js";
import { OpenGearClient } from "./opengear/client.js";
import { clipsFromPaths, reconcileInventory } from "./opengear/inventory.js";
import type {
  AppSettings,
  AppSnapshot,
  ChannelId,
  InventoryClip,
  InventoryFolder,
  MosRundownStory,
  MosStatus,
  NewsroomOperatorState,
  NewsroomRundownItem,
  PersistedState,
  PlayerState,
  StatusMessage,
  TallyRuntimeState
} from "../shared/types.js";
import { CHANNELS, isChannelId } from "../shared/channels.js";
import {
  reconcileOnlineState,
  reconcilePlaylistDurations,
  removeDuplicateClipNames,
  setItemLoop,
  setItemState
} from "../shared/listState.js";
import { framesToTimecode, timecodeToFrames } from "../shared/timecode.js";
import {
  AMP,
  buildAmpStringCommand,
  decodeAmpNameList,
  isEmptyFolderMarker,
  normalizeClipPath,
  parseStatusSense,
  parseTimecodeHex
} from "./amp/ampProtocol.js";
import { commandIdsMatch, normalizeClipCommandId, normalizeLoadedId } from "./amp/ampDomain.js";
import { AmpClient } from "./amp/ampClient.js";
import { sanitizePersistedState, sanitizeSettings } from "./ipcValidation.js";
import { installAppIpc } from "./ipcHandlers.js";
import { AppLogger } from "./logger.js";
import { MosService } from "./mos/mosService.js";
import { defaultPlayerState, withUnknownLoop } from "./playerState.js";
import { LoopController } from "./loopController.js";
import type { ChannelRepeatUpdate } from "./opengear/repeat.js";
import { AppStorage } from "./storage.js";
import { TallyListener } from "./tally/tallyListener.js";

interface NewsroomStoryRuntime {
  roID: string;
  storyID: string;
  loop: boolean;
  newsroomChannel: ChannelId | null;
  operatorChannel: ChannelId | null;
  protectedChannel: ChannelId | null;
  pendingNewsroomChannel: ChannelId | null;
  pendingNewsroomClear: boolean;
  localSyncedNewsroomChannel: ChannelId | null;
  staleNewsroomChannel: ChannelId | null;
  channelSyncState: NewsroomRundownItem["channelSyncState"];
  state: PlayerState["state"];
}

export class AppController {
  private settings: AppSettings;
  private state: PersistedState;
  private inventory = {
    folders: [] as InventoryFolder[],
    clips: [] as InventoryClip[],
    selectedFolder: "",
    loading: false,
    source: "none" as "none" | "amp" | "opengear",
    stale: true
  };
  private players: Record<ChannelId, PlayerState> = {
    A: defaultPlayerState("A"),
    B: defaultPlayerState("B"),
    C: defaultPlayerState("C"),
    D: defaultPlayerState("D")
  };
  private status: StatusMessage = {
    level: "info",
    text: "Ready",
    at: new Date().toISOString()
  };
  private tallyRuntime: TallyRuntimeState = {
    enabled: true,
    listening: false,
    clientCount: 0,
    port: 8900,
    lastMessage: "",
    recentMessages: []
  };
  private pendingAck: "setFolder" | null = null;
  private folderLoad: {
    requestedFolder: string;
    candidates: string[];
    index: number;
    currentClipCount: number;
    clips: InventoryClip[];
  } | null = null;
  private connectionRequested = false;
  private openGearStatus: OpenGearStatus = { state: "disconnected", ready: false, endpoint: "", lastInventoryAt: null };
  private openGearPaths: string[] | null = null;
  private inventoryGeneration = 0;
  private durationGeneration = 0;
  private inventoryStartTimer: NodeJS.Timeout | null = null;
  private publishTimer: NodeJS.Timeout | null = null;
  private lastSnapshot: AppSnapshot | null = null;
  private revision = 0;
  private newsroomDirty = true;
  private newsroomCache: AppSnapshot["newsroom"] | null = null;
  private newsroomItemCache = new Map<string, { inputs: unknown[]; item: NewsroomRundownItem }>();
  private inventoryIndexSource: InventoryClip[] | null = null;
  private inventoryIndex = new Map<string, InventoryClip>();
  private inventoryExactIndex = new Map<string, InventoryClip>();
  private shuttingDown = false;
  private readingMos: MosStatus | null = null;
  private inventoryCaches = new Map<string, InventoryClip[]>();
  private inventoryRefreshTimer: NodeJS.Timeout | null = null;
  private transportPollTimer: NodeJS.Timeout | null = null;
  private currentIdPollCounter = 0;
  private clipDurations = new Map<string, string>();
  private durationRevalidation = new Set<string>();
  private failedDurationRequests = new Set<string>();
  private durationQueue: string[] = [];
  private pendingDurationByChannel: Record<ChannelId, string | null> = {
    A: null,
    B: null,
    C: null,
    D: null
  };
  private autoModeSent: Record<ChannelId, boolean> = {
    A: false,
    B: false,
    C: false,
    D: false
  };
  private initialEjectSent: Record<ChannelId, boolean> = {
    A: false,
    B: false,
    C: false,
    D: false
  };
  private workingBinSent: Record<ChannelId, string | null> = {
    A: null,
    B: null,
    C: null,
    D: null
  };
  private loops: LoopController;
  private manualCache: { source: PlaylistItem[]; keys: unknown[]; items: PlaylistItem[] } | null = null;
  private inventoryBaseline = false;
  private reportedConnectionText = "";
  private newsroomSelectedStoryId: string | null = null;
  private newsroomOperatorState: NewsroomOperatorState = {};
  private newsroomRuntime = new Map<string, NewsroomStoryRuntime>();
  private newsroomSyncByMessageID = new Map<string, string>();
  private newsroomSyncTimers = new Map<string, NodeJS.Timeout>();

  constructor(
    private storage: AppStorage,
    private amp: AmpClient,
    private logger: AppLogger,
    private tally?: TallyListener,
    private mos?: MosService,
    private openGear?: OpenGearClient
  ) {
    this.settings = this.storage.getSettings();
    this.loops = new LoopController(
      this.amp,
      () => this.inventory.selectedFolder || this.settings.workingFolder,
      (channel) => this.openGear?.requestRepeat(channel),
      (channel, feedback) => {
        this.players[channel] = {
          ...this.players[channel],
          ...feedback,
          loop: feedback.repeatMode !== null && feedback.repeatMode > 0,
          reportedLoop: feedback.repeatMode === null ? null : feedback.repeatMode > 0
        };
        this.broadcast();
      },
      (level, text) => {
        this.setStatus(level, text);
        this.broadcast(undefined, false);
      }
    );
    this.logger.setLevel(this.settings.loggingLevel);
    this.tallyRuntime = {
      ...this.tallyRuntime,
      enabled: this.settings.tallyEnabled,
      port: this.settings.tallyPort,
      lastMessage: this.settings.tallyEnabled ? "" : "TSL disabled"
    };
    this.state = sanitizePersistedState(this.storage.getState());
    this.state = this.storage.saveState({
      ...this.state,
      playlist: removeDuplicateClipNames(this.state.playlist)
    });
    this.newsroomOperatorState = this.storage.getNewsroomOperatorState?.() ?? {};
    this.inventory.selectedFolder = this.settings.workingFolder || this.state.selectedFolder;

    this.amp.on("status", (summary) => {
      for (const channel of CHANNELS) {
        this.players[channel] = {
          ...this.players[channel],
          connection: summary[channel].state,
          lastMessage: summary[channel].lastMessage
        };
        if (summary[channel].state === "connected" && !this.initialEjectSent[channel]) {
          this.initialEjectSent[channel] = true;
          this.amp.send(channel, AMP.EJECT, `initial eject ${channel}`);
          this.loops.reset(channel);
        }
        if (summary[channel].state === "connected" && !this.autoModeSent[channel]) {
          this.autoModeSent[channel] = true;
          this.amp.send(channel, AMP.AUTO_MODE_ON, `auto mode ${channel}`);
        }
        if (summary[channel].state === "connected") {
          this.sendWorkingBin(channel, "connect");
        }
        if (summary[channel].state !== "connected") {
          this.pendingDurationByChannel[channel] = null;
          this.initialEjectSent[channel] = false;
          this.autoModeSent[channel] = false;
          this.workingBinSent[channel] = null;
          this.loops.reset(channel);
        }
      }
      this.applyConnectionStatus(summary);
      if (
        this.connectionRequested &&
        summary.A.state === "connected" &&
        this.inventory.source === "amp" &&
        this.inventory.stale &&
        !this.inventory.loading
      )
        this.startAmpInventory();
      if (!this.amp.isConnected("A") && this.inventory.source === "amp") this.abortInventory();
      if (this.amp.isConnected("A")) this.queueInventoryDurations();
      this.broadcast();
    });

    this.amp.on("message", (channel, message, context) => {
      if (context?.scope === "inventory" && context.generation !== this.inventoryGeneration) return;
      if (context?.scope === "duration" && context.generation !== this.durationGeneration) return;
      if (this.settings.loggingLevel === "debug") {
        void this.logger.write("INFO", `Parsed AMP ${message.code} on ${channel}`, message);
      }
      this.handleAmpMessage(channel, message.code, message.payloadHex, context);
    });

    this.amp.on("timeout", (channel, context) => {
      if (context?.scope === "inventory" && context.generation === this.inventoryGeneration) this.abortInventory();
      if (context?.scope === "duration" && context.generation === this.durationGeneration) {
        const requested = this.pendingDurationByChannel[channel];
        if (requested) this.failedDurationRequests.add(requested);
        this.pendingDurationByChannel[channel] = null;
        this.pumpDurationQueue();
      }
    });
    this.openGear?.on("inventory", (paths: string[]) => {
      if (!this.connectionRequested) return;
      const recovered = this.inventory.source === "amp";
      this.cancelAmpInventory();
      if (this.inventoryRefreshTimer) clearInterval(this.inventoryRefreshTimer);
      this.inventoryRefreshTimer = null;
      this.openGearPaths = paths;
      this.inventory.source = "opengear";
      this.commitInventory(clipsFromPaths(paths, this.inventory.selectedFolder));
      if (recovered) void this.logger.write("INFO", "opengear.recovered");
    });
    this.openGear?.on("repeat", (update: ChannelRepeatUpdate) => {
      if (this.connectionRequested) this.loops.openGear(update);
    });
    this.openGear?.on("status", (status: OpenGearStatus) => {
      this.loops.openGearConnection(this.connectionRequested && status.state === "connected");
      this.openGearStatus = status;
      if (this.connectionRequested && (status.state === "error" || status.state === "disconnected")) this.startFallback();
      this.broadcast(undefined, false);
    });

    this.tally?.on("source", (sourceId, text, state, kind) => {
      this.handleTallySource(sourceId, text, state, kind);
    });
    this.tally?.on("status", (status) => {
      this.tallyRuntime = {
        ...this.tallyRuntime,
        enabled: this.settings.tallyEnabled,
        listening: this.settings.tallyEnabled && status.listening,
        clientCount: this.settings.tallyEnabled ? status.clientCount : 0,
        port: status.port ?? this.settings.tallyPort,
        lastMessage: status.text
      };
      void this.logger.write("INFO", status.text);
      this.broadcast();
    });
    this.tally?.on("error", (message) => {
      this.setStatus("warn", message);
      this.broadcast();
    });
    this.mos?.onStatus(() => {
      this.syncNewsroomFromMos();
      this.broadcast();
    });
    this.mos?.onRoAck((ack) => this.handleMosRoAck(ack.messageID));
    this.syncTallyListener();
  }

  installIpc(): void {
    installAppIpc(this);
  }

  getSnapshot(): AppSnapshot {
    this.newsroomDirty = true;
    this.publishUpdate();
    return this.lastSnapshot!;
  }

  snapshot(refreshNewsroom = true): AppSnapshot {
    if (refreshNewsroom) this.newsroomDirty = true;
    this.readingMos = this.mos?.snapshot() ?? this.emptyMosStatus();
    const result: AppSnapshot = {
      revision: this.revision,
      connectionRequested: this.connectionRequested,
      openGear: this.openGearStatus,
      appVersion: app.getVersion(),
      settings: this.settings,
      state: { ...this.state, playlist: this.manualPlaylistSnapshot() },
      inventory: this.inventory,
      players: this.players,
      tally: this.tallyRuntime,
      mos: this.readingMos,
      newsroom: this.newsroomSnapshot(),
      status: this.status
    };
    this.readingMos = null;
    return result;
  }

  private activeLoopFeedback(channel: ChannelId | null, commandId: string): LoopFeedback | undefined {
    if (
      !channel ||
      this.players[channel].state === "idle" ||
      !this.loops.matches(commandId, this.players[channel].loadedPath) ||
      !this.loops.matchesReportedClip(channel, commandId)
    )
      return undefined;
    return this.loops.feedback(channel);
  }

  private manualPlaylistSnapshot(): PlaylistItem[] {
    const keys = CHANNELS.flatMap((channel) => [
      this.players[channel].loadedPath,
      this.players[channel].state,
      ...Object.values(this.loops.feedback(channel))
    ]);
    if (this.manualCache?.source === this.state.playlist && keys.every((key, i) => key === this.manualCache!.keys[i]))
      return this.manualCache.items;
    const old = new Map(this.manualCache?.items.map((item) => [item.id, item]) ?? []);
    const items = this.state.playlist.map((item) =>
      shareEqual(old.get(item.id), {
        ...item,
        loopFeedback: this.activeLoopFeedback(item.assignedChannel, this.commandIdForItem(item))
      })
    );
    this.manualCache = { source: this.state.playlist, keys, items };
    return items;
  }

  private currentMosSnapshot(): MosStatus | undefined {
    return this.readingMos ?? this.mos?.snapshot();
  }

  saveSettings(settings: unknown): AppSnapshot {
    const previousMosSettings = this.settings.mos;
    const previousWorkingFolder = this.settings.workingFolder;
    const previousIp = this.settings.triaIp;
    this.rememberInventory();
    const previousTallyPort = this.settings.tallyPort;
    const previousTallyEnabled = this.settings.tallyEnabled;
    const nextSettings = sanitizeSettings(settings);
    if (previousIp !== nextSettings.triaIp) {
      this.disconnect();
      this.clipDurations.clear();
      this.openGearStatus = { state: "disconnected", ready: false, endpoint: `${nextSettings.triaIp}:5254`, lastInventoryAt: null };
    }
    this.settings = this.storage.saveSettings(nextSettings);
    this.logger.setLevel(this.settings.loggingLevel);
    this.inventory.selectedFolder = this.settings.workingFolder || this.inventory.selectedFolder;
    if (previousWorkingFolder !== this.settings.workingFolder || previousIp !== this.settings.triaIp) this.inventoryBaseline = false;
    if (previousWorkingFolder !== this.settings.workingFolder || previousIp !== this.settings.triaIp) {
      this.cancelAmpInventory();
      this.inventory.clips = this.inventoryCaches.get(this.inventoryCacheKey()) ?? [];
      this.resetDurationScope();
      this.inventory.stale = true;
      if (previousIp === this.settings.triaIp && this.openGearPaths && this.openGearStatus.ready)
        this.commitInventory(clipsFromPaths(this.openGearPaths, this.inventory.selectedFolder));
      else if (this.connectionRequested && this.inventory.source === "amp") this.startAmpInventory();
      for (const channel of CHANNELS) {
        this.workingBinSent[channel] = null;
      }
    }
    if (CHANNELS.some((channel) => this.amp.isConnected(channel))) {
      this.startPolling();
      for (const channel of CHANNELS) {
        this.sendWorkingBin(channel, "settings");
      }
    }
    if (previousTallyPort !== this.settings.tallyPort || previousTallyEnabled !== this.settings.tallyEnabled) {
      this.syncTallyListener();
    } else {
      this.tallyRuntime = {
        ...this.tallyRuntime,
        enabled: this.settings.tallyEnabled,
        port: this.settings.tallyPort
      };
    }
    if (shareEqual(previousMosSettings, this.settings.mos) !== previousMosSettings) this.mos?.updateSettings(this.settings);
    this.applyTallySource(this.settings.tallyEnabled ? this.currentTallySourceId : null);
    this.setStatus("info", "Settings saved");
    return this.snapshotAndBroadcast();
  }

  connect(): AppSnapshot {
    if (this.connectionRequested) return this.snapshot();
    this.setStatus("info", `Connecting to ${this.settings.triaIp}:${this.settings.port}`);
    this.connectionRequested = true;
    this.reportedConnectionText = "";
    this.failedDurationRequests.clear();
    this.durationQueue = [];
    for (const channel of CHANNELS) this.pendingDurationByChannel[channel] = null;
    for (const channel of CHANNELS) {
      this.initialEjectSent[channel] = false;
      this.autoModeSent[channel] = false;
      this.workingBinSent[channel] = null;
      this.loops.reset(channel);
    }
    this.amp.connect(this.settings);
    this.openGear?.connect(this.settings.triaIp);
    this.inventoryStartTimer = setTimeout(() => {
      if (!this.openGearStatus.ready) this.startFallback();
    }, 5000);
    this.startPolling();
    return this.snapshotAndBroadcast();
  }

  disconnect(): AppSnapshot {
    this.connectionRequested = false;
    this.loops.disconnect();
    this.rememberInventory();
    this.cancelAmpInventory();
    if (this.inventoryStartTimer) clearTimeout(this.inventoryStartTimer);
    this.openGear?.disconnect();
    this.openGearPaths = null;
    this.inventory.source = "none";
    this.inventory.stale = true;
    this.stopPolling();
    this.amp.disconnect();
    this.durationGeneration++;
    for (const channel of CHANNELS) this.pendingDurationByChannel[channel] = null;
    this.reportedConnectionText = "";
    this.failedDurationRequests.clear();
    this.durationQueue = [];
    for (const channel of CHANNELS) {
      this.initialEjectSent[channel] = false;
      this.autoModeSent[channel] = false;
      this.workingBinSent[channel] = null;
      this.loops.reset(channel);
    }
    this.inventory.loading = false;
    this.setStatus("info", "Disconnected");
    return this.snapshotAndBroadcast();
  }

  connectMos(): AppSnapshot {
    this.mos?.connect();
    this.setStatus("info", "MOS connect requested");
    return this.snapshotAndBroadcast();
  }

  disconnectMos(): AppSnapshot {
    this.mos?.disconnect();
    this.setStatus("info", "MOS disconnected");
    return this.snapshotAndBroadcast();
  }

  requestMosRundowns(): AppSnapshot {
    const sent = this.mos?.requestRundowns() ?? false;
    this.setStatus(sent ? "info" : "warn", sent ? "MOS roReqAll sent" : "MOS roReqAll failed");
    return this.snapshotAndBroadcast();
  }

  loadMosRundown(roID: unknown): AppSnapshot {
    const safeRoID = typeof roID === "string" || typeof roID === "number" ? String(roID).trim() : "";
    const rundown = this.currentMosSnapshot()?.availableRundowns.find((entry) => entry.roID === safeRoID);
    const offline = Boolean(rundown && !rundown.online);
    const sent = safeRoID ? (this.mos?.loadRundown(safeRoID) ?? false) : false;
    this.setStatus(
      sent ? "info" : "warn",
      offline
        ? sent
          ? `Offline rundown restored: ${safeRoID}`
          : "Offline rundown restore failed"
        : sent
          ? `MOS roReq sent: ${safeRoID}`
          : "MOS roReq failed"
    );
    return this.snapshotAndBroadcast();
  }

  removeOfflineMosRundown(roID: unknown): AppSnapshot {
    const safeRoID = typeof roID === "string" || typeof roID === "number" ? String(roID).trim() : "";
    const removed = safeRoID ? (this.mos?.removeOfflineRundown(safeRoID) ?? false) : false;
    if (removed) {
      this.removeNewsroomRundownState(safeRoID);
    }
    this.setStatus(removed ? "info" : "warn", removed ? `Offline rundown removed: ${safeRoID}` : "Offline rundown remove failed");
    return this.snapshotAndBroadcast();
  }

  selectNewsroomStory(storyID: unknown): AppSnapshot {
    const safeStoryID = this.safeStoryID(storyID);
    this.syncNewsroomFromMos();
    if (safeStoryID && this.findNewsroomStory(safeStoryID)) {
      this.newsroomSelectedStoryId = safeStoryID;
    }
    return this.snapshotAndBroadcast();
  }

  cueNewsroomStory(storyID: unknown): AppSnapshot {
    const safeStoryID = this.safeStoryID(storyID);
    this.syncNewsroomFromMos();
    const story = this.findNewsroomStory(safeStoryID);
    const item = story ? this.newsroomItemForStory(story) : null;
    const inhibited = this.getNewsroomInhibitReason(item);
    if (inhibited) {
      this.setStatus("warn", inhibited);
      return this.snapshotAndBroadcast();
    }
    if (!item || !item.assignedChannel) {
      return this.snapshotAndBroadcast();
    }

    const channel = item.assignedChannel;
    const command = buildAmpStringCommand(item.commandId, AMP.LOAD_CLIP);
    if (this.amp.send(channel, command, `cue ${item.commandId}`)) {
      this.setNewsroomStoryState(item.storyID, "cued");
      this.players[channel] = {
        ...this.players[channel],
        currentClip: item.clipName,
        loadedPath: item.commandId,
        state: "cued"
      };
      this.syncPlaylistChannelState(channel, "cued");
      this.loops.cue(channel, this.players[channel].loadedPath, item.loop);
      this.setStatus("info", `Cue sent: ${item.clipName} on ${channel}`);
    }

    return this.snapshotAndBroadcast();
  }

  playNewsroomStory(storyID: unknown): AppSnapshot {
    const safeStoryID = this.safeStoryID(storyID);
    this.syncNewsroomFromMos();
    const story = this.findNewsroomStory(safeStoryID);
    const item = story ? this.newsroomItemForStory(story) : null;
    const inhibited = this.getNewsroomInhibitReason(item);
    if (inhibited) {
      this.setStatus("warn", inhibited);
      return this.snapshotAndBroadcast();
    }
    if (!item || !item.assignedChannel) {
      return this.snapshotAndBroadcast();
    }

    const channel = item.assignedChannel;
    if (item.state === "idle") {
      this.cueNewsroomStory(safeStoryID);
    }

    if (this.amp.send(channel, AMP.PLAY, `play ${item.clipName}`)) {
      this.setNewsroomStoryState(item.storyID, "playing");
      this.players[channel] = {
        ...this.players[channel],
        currentClip: item.clipName,
        loadedPath: item.commandId,
        state: "playing"
      };
      this.syncPlaylistChannelState(channel, "playing");
      this.requestDuration(channel, item.commandId);
      this.setStatus("info", `Playing ${item.clipName} on ${channel}`);
    }

    return this.snapshotAndBroadcast();
  }

  setNewsroomStoryLoop(storyID: unknown, enabled: unknown): AppSnapshot {
    const safeStoryID = this.safeStoryID(storyID);
    this.syncNewsroomFromMos();
    const runtime = this.runtimeForStoryID(safeStoryID);
    if (runtime) {
      runtime.loop = enabled === true;
      this.persistNewsroomPreference(runtime);
    }
    const story = this.findNewsroomStory(safeStoryID);
    const item = story ? this.newsroomItemForStory(story) : null;
    if (item?.assignedChannel && this.activeLoopFeedback(item.assignedChannel, item.commandId))
      this.loops.request(item.assignedChannel, enabled === true);
    const label = story?.mosClipName || story?.storySlug || safeStoryID;
    if (!item?.loopFeedback) this.setStatus("info", `Loop ${enabled === true ? "on" : "off"} saved for ${label}`);
    return this.snapshotAndBroadcast();
  }

  assignNewsroomStoryChannel(storyID: unknown, channelValue: unknown): AppSnapshot {
    const safeStoryID = this.safeStoryID(storyID);
    const channel = this.requireChannel(channelValue, "Newsroom channel assignment");
    if (!channel) {
      return this.snapshotAndBroadcast();
    }

    this.syncNewsroomFromMos();
    const runtime = this.runtimeForStoryID(safeStoryID);
    const story = this.findNewsroomStory(safeStoryID);
    if (runtime && story) {
      runtime.operatorChannel = runtime.operatorChannel === channel ? null : channel;
      runtime.protectedChannel = null;
      runtime.pendingNewsroomChannel = null;
      runtime.pendingNewsroomClear = false;
      runtime.channelSyncState = "idle";
      this.persistNewsroomPreference(runtime);
      this.newsroomSelectedStoryId = safeStoryID;
      const assignedChannel = this.assignedNewsroomChannel(runtime);
      this.setStatus("info", `${story.mosClipName || story.storySlug || safeStoryID} assigned to ${assignedChannel ?? "-"}`);
    }
    return this.snapshotAndBroadcast();
  }

  syncNewsroomStoryChannel(storyID: unknown): AppSnapshot {
    const safeStoryID = this.safeStoryID(storyID);
    this.syncNewsroomFromMos();
    const story = this.findNewsroomStory(safeStoryID);
    const runtime = this.runtimeForStoryID(safeStoryID);
    if (!story || !runtime) {
      this.setStatus("warn", "Channel sync ignored: newsroom story not found");
      return this.snapshotAndBroadcast();
    }
    if (runtime.state !== "idle") {
      this.setStatus("warn", "Channel sync blocked while clip is cued/playing");
      return this.snapshotAndBroadcast();
    }
    if (!runtime.operatorChannel) {
      this.setStatus("info", "Channel already synced with Octopus");
      return this.snapshotAndBroadcast();
    }

    const newsroomChannel = runtime.newsroomChannel;
    runtime.operatorChannel = null;
    runtime.protectedChannel = null;
    runtime.pendingNewsroomChannel = null;
    runtime.pendingNewsroomClear = false;
    runtime.channelSyncState = "idle";
    this.persistNewsroomPreference(runtime);
    this.setStatus("info", `${story.mosClipName || story.storySlug || safeStoryID} restored to Octopus channel ${newsroomChannel ?? "-"}`);
    return this.snapshotAndBroadcast();
  }

  shutdown(): void {
    if (this.shuttingDown) return;
    this.shuttingDown = true;
    this.connectionRequested = false;
    this.loops.disconnect();
    this.openGear?.disconnect();
    this.cancelAmpInventory();
    if (this.inventoryStartTimer) clearTimeout(this.inventoryStartTimer);
    if (this.publishTimer) clearTimeout(this.publishTimer);
    this.stopPolling();
    this.clearNewsroomSyncTimers();
    this.amp.disconnect();
    this.tally?.stop();
    this.mos?.shutdown();
    this.storage.flush?.();
  }

  refreshInventory(): AppSnapshot {
    void this.logger.write("INFO", "opengear.inventory.refresh");
    this.resetDurationScope();
    this.failedDurationRequests.clear();
    for (const clip of this.inventory.clips) this.durationRevalidation.add(clip.commandId);
    for (const player of Object.values(this.players))
      if (player.loadedPath) {
        const commandId = this.exactCommandIdFor(player.loadedPath);
        this.durationRevalidation.add(commandId);
        this.enqueueDurationRequest(commandId);
      }
    if (this.openGearStatus.ready) this.openGear?.requestInventory();
    else if (this.amp.isConnected("A")) {
      this.inventory.source = "amp";
      this.startAmpInventory();
    }
    this.queueInventoryDurations();
    return this.snapshotAndBroadcast();
  }

  setInventoryFolder(folder: unknown): AppSnapshot {
    this.inventoryBaseline = false;
    this.rememberInventory();
    this.cancelAmpInventory();
    this.inventory.selectedFolder = this.settings.workingFolder || (typeof folder === "string" ? folder.trim() : "");
    this.inventory.clips = this.inventoryCaches.get(this.inventoryCacheKey()) ?? [];
    this.inventory.stale = true;
    this.resetDurationScope();
    this.state = this.storage.saveState({ ...this.state, selectedFolder: this.inventory.selectedFolder });
    for (const channel of CHANNELS) {
      this.workingBinSent[channel] = null;
      this.sendWorkingBin(channel, "folder selected");
    }
    if (this.openGearPaths && this.openGearStatus.ready)
      this.commitInventory(clipsFromPaths(this.openGearPaths, this.inventory.selectedFolder));
    else this.startAmpInventory();
    return this.snapshotAndBroadcast();
  }

  private inventoryCacheKey(): string {
    return `${this.settings.triaIp}|${this.inventory.selectedFolder}`;
  }
  private rememberInventory(): void {
    this.inventoryCaches.set(this.inventoryCacheKey(), this.inventory.clips);
  }
  private resetDurationScope(restore = true): void {
    this.durationGeneration++;
    this.amp.cancelDurations?.();
    this.clipDurations.clear();
    this.durationRevalidation.clear();
    this.failedDurationRequests.clear();
    this.durationQueue = [];
    for (const channel of CHANNELS) this.pendingDurationByChannel[channel] = null;
    if (restore) for (const clip of this.inventory.clips) if (clip.duration) this.clipDurations.set(clip.commandId, clip.duration);
  }
  private commitInventory(clips: InventoryClip[]): void {
    const previous = this.inventory.clips;
    this.inventory.clips = reconcileInventory(previous, clips);
    const current = new Set(this.inventory.clips.map((clip) => clip.id));
    for (const clip of previous)
      if (!current.has(clip.id)) {
        const commandId = clip.commandId;
        this.clipDurations.delete(commandId);
        this.failedDurationRequests.delete(commandId);
        this.durationQueue = this.durationQueue.filter((id) => id !== commandId);
      }
    this.inventory.loading = false;
    this.inventory.stale = false;
    this.rememberInventory();
    if (previous !== this.inventory.clips) {
      this.newsroomDirty = true;
      this.reconcilePlaylistOnline();
      if (this.inventory.source === "opengear") void this.logger.write("INFO", "opengear.inventory.changed");
    }
    const before = new Set(previous.map((clip) => clip.id));
    const added = this.inventory.clips.filter((clip) => !before.has(clip.id));
    const removed = previous.filter((clip) => !current.has(clip.id));
    const displayPath = (clip: InventoryClip): string => `${clip.folder.replace(/\\/g, "/")}/${clip.name}`;
    let notice = "",
      details = "";
    if (!this.inventoryBaseline) notice = `Inventory loaded: ${this.inventory.clips.length} clips`;
    else if (added.length === 1 && !removed.length) notice = `Added new clip: ${displayPath(added[0])}`;
    else if (removed.length === 1 && !added.length) notice = `Removed clip: ${displayPath(removed[0])}`;
    else if (added.length || removed.length) {
      notice = `Inventory updated: ${added.length} added, ${removed.length} removed`;
      details = [...added.map((clip) => `Added: ${displayPath(clip)}`), ...removed.map((clip) => `Removed: ${displayPath(clip)}`)].join(
        "\n"
      );
    }
    this.inventoryBaseline = true;
    if (notice && this.status.level === "info") this.status = { level: "info", text: notice, details, at: new Date().toISOString() };
    this.queueInventoryDurations();
    this.broadcast(undefined, previous !== this.inventory.clips);
  }
  private startFallback(): void {
    if (!this.connectionRequested || this.openGearStatus.ready) return;
    if (this.inventory.source !== "amp") {
      void this.logger.write("WARN", "opengear.fallback.started");
      this.inventory.source = "amp";
      this.inventory.stale = true;
      this.startAmpInventory();
      this.scheduleFallback();
    }
    this.broadcast(undefined, false);
  }
  private scheduleFallback(): void {
    if (this.inventoryRefreshTimer) return;
    this.inventoryRefreshTimer = setInterval(() => {
      if (this.connectionRequested && !this.openGearStatus.ready && this.inventory.source === "amp") this.startAmpInventory();
    }, 30000);
  }
  private startAmpInventory(): void {
    if (this.inventory.loading || !this.amp.isConnected("A") || this.openGearStatus.ready) return;
    this.inventoryGeneration++;
    this.startFolderLoad(this.inventory.selectedFolder);
  }
  private cancelAmpInventory(): void {
    this.inventoryGeneration++;
    this.amp.cancelInventory?.();
    this.folderLoad = null;
    this.pendingAck = null;
    this.inventory.loading = false;
  }
  private abortInventory(): void {
    this.cancelAmpInventory();
    this.inventory.stale = true;
    this.broadcast(undefined, false);
  }
  private sendInventory(command: string, label: string): boolean {
    return this.amp.send("A", command, label, { scope: "inventory", generation: this.inventoryGeneration });
  }

  private startFolderLoad(folder: string): void {
    this.inventory.loading = true;
    this.folderLoad = {
      requestedFolder: folder,
      candidates: this.buildFolderCandidates(folder),
      index: 0,
      currentClipCount: 0,
      clips: []
    };
    this.sendCurrentFolderCandidate();
  }

  private sendCurrentFolderCandidate(): void {
    if (!this.folderLoad) {
      return;
    }

    const folder = this.folderLoad.candidates[this.folderLoad.index] ?? this.folderLoad.requestedFolder;
    this.folderLoad.currentClipCount = 0;
    this.folderLoad.clips = [];
    this.pendingAck = "setFolder";
    if (this.sendInventory(buildAmpStringCommand(folder, AMP.SET_BIN), `set folder ${folder}`)) {
      this.workingBinSent.A = folder;
    }
  }

  private buildFolderCandidates(folder: string): string[] {
    const trimmed = folder.trim();
    return [trimmed];
  }

  selectPlaylistItem(itemId: unknown): AppSnapshot {
    if (typeof itemId === "string" && this.state.playlist.some((item) => item.id === itemId))
      this.state = this.storage.saveState({ ...this.state, selectedItemId: itemId });
    return this.snapshotAndBroadcast();
  }

  saveState(state: unknown): AppSnapshot {
    const nextState = sanitizePersistedState(state);
    this.state = this.storage.saveState({
      ...nextState,
      playlist: removeDuplicateClipNames(nextState.playlist)
    });
    return this.snapshotAndBroadcast();
  }

  cueItem(itemId: unknown): AppSnapshot {
    const safeItemId = typeof itemId === "string" ? itemId : "";
    const item = this.state.playlist.find((entry) => entry.id === safeItemId);
    const inhibited = this.getInhibitReason(item);
    if (inhibited) {
      this.setStatus("warn", inhibited);
      return this.snapshotAndBroadcast();
    }
    if (!item) {
      return this.snapshotAndBroadcast();
    }

    const channel = item.assignedChannel as ChannelId;
    const commandId = this.commandIdForItem(item);
    const command = buildAmpStringCommand(commandId, AMP.LOAD_CLIP);
    if (this.amp.send(channel, command, `cue ${commandId}`)) {
      this.state = this.storage.saveState({
        ...this.state,
        playlist: setItemState(this.state.playlist, item.id, "cued")
      });
      this.players[channel] = {
        ...this.players[channel],
        currentClip: item.clipName,
        loadedPath: commandId,
        state: "cued"
      };
      this.syncNewsroomChannelState(channel, "cued");
      this.loops.cue(channel, this.players[channel].loadedPath, item.loop);
      this.setStatus("info", `Cue sent: ${item.clipName} on ${channel}`);
    }

    return this.snapshotAndBroadcast();
  }

  playItem(itemId: unknown): AppSnapshot {
    const safeItemId = typeof itemId === "string" ? itemId : "";
    const item = this.state.playlist.find((entry) => entry.id === safeItemId);
    const inhibited = this.getInhibitReason(item);
    if (inhibited) {
      this.setStatus("warn", inhibited);
      return this.snapshotAndBroadcast();
    }
    if (!item) {
      return this.snapshotAndBroadcast();
    }

    const channel = item.assignedChannel as ChannelId;
    if (item.state === "idle") {
      this.cueItem(safeItemId);
    }

    if (this.amp.send(channel, AMP.PLAY, `play ${item.clipName}`)) {
      this.state = this.storage.saveState({
        ...this.state,
        playlist: setItemState(this.state.playlist, item.id, "playing")
      });
      this.players[channel] = {
        ...this.players[channel],
        currentClip: item.clipName,
        loadedPath: this.commandIdForItem(item),
        state: "playing"
      };
      this.syncNewsroomChannelState(channel, "playing");
      this.requestDuration(channel, this.commandIdForItem(item));
      this.setStatus("info", `Playing ${item.clipName} on ${channel}`);
    }

    return this.snapshotAndBroadcast();
  }

  playChannel(channelValue: unknown): AppSnapshot {
    const channel = this.requireChannel(channelValue, "Play");
    if (!channel) {
      return this.snapshotAndBroadcast();
    }

    if (!this.amp.isConnected(channel)) {
      this.setStatus("warn", `Play inhibited: channel ${channel} is not connected`);
      return this.snapshotAndBroadcast();
    }

    if (this.amp.send(channel, AMP.PLAY, `play ${channel}`)) {
      this.players[channel] = {
        ...this.players[channel],
        state: this.players[channel].currentClip ? "playing" : "idle"
      };
      this.syncPlaylistChannelState(channel, this.players[channel].state);
      this.setStatus("info", `Play sent on ${channel}`);
    }

    return this.snapshotAndBroadcast();
  }

  pauseChannel(channelValue: unknown): AppSnapshot {
    const channel = this.requireChannel(channelValue, "Pause");
    if (!channel) {
      return this.snapshotAndBroadcast();
    }

    if (this.amp.send(channel, AMP.STOP, `pause ${channel}`)) {
      this.players[channel] = {
        ...this.players[channel],
        state: this.players[channel].currentClip ? "cued" : "idle"
      };
      this.syncPlaylistChannelState(channel, this.players[channel].state);
      this.setStatus("info", `Paused ${channel}`);
    }
    return this.snapshotAndBroadcast();
  }

  ejectChannel(channelValue: unknown): AppSnapshot {
    const channel = this.requireChannel(channelValue, "Eject");
    if (!channel) {
      return this.snapshotAndBroadcast();
    }

    if (this.amp.send(channel, AMP.EJECT, `eject ${channel}`)) {
      this.loops.reset(channel);
      this.players[channel] = {
        ...defaultPlayerState(channel),
        connection: this.players[channel].connection,
        lastMessage: this.players[channel].lastMessage,
        onAir: this.players[channel].onAir
      };
      this.state = this.storage.saveState({
        ...this.state,
        playlist: this.state.playlist.map((item) => (item.assignedChannel === channel ? { ...item, state: "idle" } : item))
      });
      this.syncNewsroomChannelState(channel, "idle");
      this.setStatus("info", `Ejected ${channel}`);
    }
    return this.snapshotAndBroadcast();
  }

  setLoop(itemId: unknown, enabled: unknown): AppSnapshot {
    const safeItemId = typeof itemId === "string" ? itemId : "";
    const safeEnabled = enabled === true;
    const item = this.state.playlist.find((entry) => entry.id === safeItemId);
    this.state = this.storage.saveState({
      ...this.state,
      playlist: setItemLoop(this.state.playlist, safeItemId, safeEnabled)
    });

    if (item?.assignedChannel && this.activeLoopFeedback(item.assignedChannel, this.commandIdForItem(item))) {
      this.loops.request(item.assignedChannel, safeEnabled);
    } else if (item) this.setStatus("info", `Loop ${safeEnabled ? "on" : "off"} saved for ${item.clipName}`);

    return this.snapshotAndBroadcast();
  }

  setChannelLoop(channel: unknown, enabled: unknown): AppSnapshot {
    const safeChannel = this.requireChannel(channel, "Loop");
    if (!safeChannel) {
      return this.snapshotAndBroadcast();
    }

    this.loops.request(safeChannel, enabled === true);
    return this.snapshotAndBroadcast();
  }

  notify(text: unknown): AppSnapshot {
    this.setStatus("info", typeof text === "string" ? text : "");
    return this.snapshotAndBroadcast();
  }

  openLogsFolder(): Promise<string> {
    return this.logger.openFolder();
  }

  clearTallyMessages(): AppSnapshot {
    this.tallyRuntime = {
      ...this.tallyRuntime,
      recentMessages: []
    };
    return this.snapshotAndBroadcast();
  }

  private emptyMosStatus(): MosStatus {
    const endpoint = {
      state: "disconnected" as const,
      lastMessage: ""
    };
    return {
      mediaClient: { ...endpoint },
      mediaListener: { ...endpoint },
      rundownClient: { ...endpoint },
      rundownListener: { ...endpoint },
      lastReceivedType: "",
      lastRundownReceivedType: "",
      lastRundownReceivedAt: "",
      lastAck: "",
      lastError: "",
      debugLog: [],
      availableRundowns: [],
      selectedRundownId: "",
      selectedRundownSlug: "",
      rundownStories: [],
      loadingRundownId: "",
      lastRundownError: ""
    };
  }

  private newsroomSnapshot(): AppSnapshot["newsroom"] {
    if (!this.newsroomDirty && this.newsroomCache) return this.newsroomCache;
    this.syncNewsroomFromMos();
    const items = this.visibleNewsroomStories().flatMap((story) => {
      const item = this.newsroomItemForStory(story);
      return item ? [item] : [];
    });
    const selectedStoryId =
      this.newsroomSelectedStoryId && items.some((item) => item.storyID === this.newsroomSelectedStoryId)
        ? this.newsroomSelectedStoryId
        : null;

    this.newsroomDirty = false;
    this.newsroomCache = shareEqual(this.newsroomCache ?? undefined, { selectedStoryId, items });
    return this.newsroomCache;
  }

  private syncNewsroomFromMos(): void {
    const mosStatus = this.currentMosSnapshot();
    const roID = mosStatus?.selectedRundownId.trim() ?? "";
    const stories = mosStatus?.rundownStories ?? [];
    if (!roID) {
      return;
    }

    const storyIDs = new Set(stories.flatMap((story) => (story.storyID ? [story.storyID] : [])));
    const loadingSelectedRundown = mosStatus?.loadingRundownId === roID;

    if (!loadingSelectedRundown) {
      for (const [key, runtime] of this.newsroomRuntime) {
        if (runtime.roID === roID && !storyIDs.has(runtime.storyID)) {
          this.clearNewsroomSyncTimeout(key);
          this.newsroomRuntime.delete(key);
          this.newsroomItemCache.delete(key);
        }
      }
      this.pruneNewsroomPreferences(roID, storyIDs);
    }

    if (this.newsroomSelectedStoryId && !storyIDs.has(this.newsroomSelectedStoryId)) {
      this.newsroomSelectedStoryId = null;
    }

    for (const story of stories) {
      if (!story.storyID) {
        continue;
      }

      const runtime = this.runtimeForStory(story);
      if (!runtime) {
        continue;
      }
      const newsroomChannel = this.effectiveNewsroomChannel(story, runtime);
      const newsroomChanged = runtime.newsroomChannel !== newsroomChannel;

      if (newsroomChanged) {
        const currentAssignedChannel = this.assignedNewsroomChannel(runtime);
        runtime.newsroomChannel = newsroomChannel;

        if (runtime.operatorChannel) {
          runtime.protectedChannel = null;
          runtime.pendingNewsroomChannel = null;
          runtime.pendingNewsroomClear = false;
          if (runtime.channelSyncState !== "syncing") {
            runtime.channelSyncState = "idle";
          }
          continue;
        }

        if (runtime.state === "idle") {
          runtime.protectedChannel = null;
          runtime.pendingNewsroomChannel = null;
          runtime.pendingNewsroomClear = false;
          runtime.channelSyncState = "idle";
        } else if (currentAssignedChannel !== newsroomChannel) {
          runtime.protectedChannel = currentAssignedChannel;
          runtime.pendingNewsroomChannel = newsroomChannel;
          runtime.pendingNewsroomClear = newsroomChannel === null;
        } else {
          runtime.protectedChannel = null;
          runtime.pendingNewsroomChannel = null;
          runtime.pendingNewsroomClear = false;
          runtime.channelSyncState = "idle";
        }
      }

      if (!runtime.operatorChannel && runtime.state === "idle") {
        this.applyIdleNewsroomChannel(runtime);
      }
      this.reconcileNewsroomRuntimeState(story, runtime);
    }
  }

  private newsroomStories(): MosRundownStory[] {
    return this.currentMosSnapshot()?.rundownStories ?? [];
  }

  private visibleNewsroomStories(): MosRundownStory[] {
    const stories = this.newsroomStories();
    return stories.filter(
      (story) =>
        (this.settings.showEmptyStories || Boolean(story.mosClipName?.trim())) && (this.settings.showSkippedStories || !story.skipped)
    );
  }

  private newsroomItemForStory(story: MosRundownStory): NewsroomRundownItem | null {
    if (!story.storyID) {
      return null;
    }

    const runtime = this.runtimeForStory(story);
    if (!runtime) {
      return null;
    }

    const clipName = story.mosClipName ?? "";
    const clip = this.findInventoryClipForNewsroom(clipName);
    const cacheKey = this.newsroomRuntimeKey(runtime.roID, story.storyID);
    const inputs = [
      story.storyID,
      story.storySlug,
      story.skipped,
      story.storyNum,
      clipName,
      clip?.online,
      clip?.commandId,
      ...Object.values(runtime),
      ...Object.values(this.activeLoopFeedback(this.assignedNewsroomChannel(runtime), clip?.commandId ?? clipName) ?? {})
    ];
    const cached = this.newsroomItemCache.get(cacheKey);
    if (cached && inputs.length === cached.inputs.length && inputs.every((value, index) => value === cached.inputs[index]))
      return cached.item;
    const online = Boolean(clip?.online);
    const commandId = clip?.commandId ?? normalizeClipCommandId(clipName);
    const assignedChannel = this.assignedNewsroomChannel(runtime);
    const pendingNewsroomChannel = runtime.pendingNewsroomChannel ?? undefined;
    const channelSynced = Boolean(
      !pendingNewsroomChannel &&
      !runtime.pendingNewsroomClear &&
      !runtime.operatorChannel &&
      !runtime.protectedChannel &&
      assignedChannel === runtime.newsroomChannel
    );

    const item: NewsroomRundownItem = {
      storyID: story.storyID,
      storySlug: story.storySlug,
      skipped: story.skipped === true,
      item: story.storyNum,
      clipName,
      commandId,
      online,
      loop: runtime.loop,
      loopFeedback: this.activeLoopFeedback(assignedChannel, commandId),
      assignedChannel,
      newsroomChannel: runtime.newsroomChannel,
      operatorChannel: runtime.operatorChannel,
      ...(pendingNewsroomChannel ? { pendingNewsroomChannel } : {}),
      channelSynced,
      channelSyncState: runtime.channelSyncState,
      state: runtime.state
    };
    this.newsroomItemCache.set(cacheKey, { inputs, item });
    return item;
  }

  private runtimeForStory(story: MosRundownStory): NewsroomStoryRuntime | null {
    const roID = this.currentNewsroomRundownId();
    if (!roID || !story.storyID) {
      return null;
    }
    const key = this.newsroomRuntimeKey(roID, story.storyID);
    const existing = this.newsroomRuntime.get(key);
    if (existing) {
      return existing;
    }

    const mosChannel = this.normalizeMosChannel(story.mosVtrChannel);
    const preference = this.newsroomOperatorState[roID]?.[story.storyID];
    const runtime: NewsroomStoryRuntime = {
      roID,
      storyID: story.storyID,
      loop: preference?.loop ?? false,
      newsroomChannel: mosChannel,
      operatorChannel: preference?.operatorChannel ?? null,
      protectedChannel: null,
      pendingNewsroomChannel: null,
      pendingNewsroomClear: false,
      localSyncedNewsroomChannel: null,
      staleNewsroomChannel: null,
      channelSyncState: "idle",
      state: "idle"
    };
    this.newsroomRuntime.set(key, runtime);
    return runtime;
  }

  private runtimeForStoryID(storyID: string): NewsroomStoryRuntime | null {
    const story = this.findNewsroomStory(storyID);
    return story ? this.runtimeForStory(story) : null;
  }

  private currentNewsroomRundownId(): string {
    return this.currentMosSnapshot()?.selectedRundownId.trim() ?? "";
  }

  private newsroomRuntimeKey(roID: string, storyID: string): string {
    return JSON.stringify([roID, storyID]);
  }

  private persistNewsroomPreference(runtime: NewsroomStoryRuntime): void {
    const next: NewsroomOperatorState = { ...this.newsroomOperatorState };
    const stories = { ...(next[runtime.roID] ?? {}) };
    if (runtime.loop || runtime.operatorChannel) {
      stories[runtime.storyID] = {
        loop: runtime.loop,
        operatorChannel: runtime.operatorChannel
      };
    } else {
      delete stories[runtime.storyID];
    }

    if (Object.keys(stories).length > 0) {
      next[runtime.roID] = stories;
    } else {
      delete next[runtime.roID];
    }
    this.newsroomOperatorState = this.storage.saveNewsroomOperatorState?.(next) ?? next;
  }

  private pruneNewsroomPreferences(roID: string, storyIDs: Set<string>): void {
    const existing = this.newsroomOperatorState[roID];
    if (!existing) {
      return;
    }

    const stories = Object.fromEntries(Object.entries(existing).filter(([storyID]) => storyIDs.has(storyID)));
    if (Object.keys(stories).length === Object.keys(existing).length) {
      return;
    }

    const next: NewsroomOperatorState = { ...this.newsroomOperatorState };
    if (Object.keys(stories).length > 0) {
      next[roID] = stories;
    } else {
      delete next[roID];
    }
    this.newsroomOperatorState = this.storage.saveNewsroomOperatorState?.(next) ?? next;
  }

  private removeNewsroomRundownState(roID: string): void {
    const next: NewsroomOperatorState = { ...this.newsroomOperatorState };
    delete next[roID];
    this.newsroomOperatorState = this.storage.saveNewsroomOperatorState?.(next) ?? next;
    for (const [key, runtime] of this.newsroomRuntime) {
      if (runtime.roID === roID) {
        this.clearNewsroomSyncTimeout(key);
        this.newsroomRuntime.delete(key);
      }
    }
  }

  private reconcileNewsroomRuntimeState(story: MosRundownStory, runtime: NewsroomStoryRuntime): void {
    const channel = this.assignedNewsroomChannel(runtime);
    const player = channel ? this.players[channel] : null;
    const commandId = normalizeClipCommandId(
      this.findInventoryClipForNewsroom(story.mosClipName ?? "")?.commandId ?? story.mosClipName ?? ""
    );
    if (player && player.loadedPath && commandId && commandIdsMatch(commandId, player.loadedPath)) {
      runtime.state = player.state;
      return;
    }

    runtime.state = "idle";
    if (!runtime.operatorChannel) {
      this.applyIdleNewsroomChannel(runtime);
    }
  }

  private findNewsroomStory(storyID: string): MosRundownStory | null {
    return this.newsroomStories().find((story) => story.storyID === storyID) ?? null;
  }

  private findInventoryClipForNewsroom(clipName: string): InventoryClip | null {
    const commandId = normalizeClipCommandId(clipName);
    if (!commandId) {
      return null;
    }
    if (this.inventoryIndexSource !== this.inventory.clips) {
      this.inventoryIndexSource = this.inventory.clips;
      this.inventoryIndex = new Map();
      this.inventoryExactIndex = new Map();
      for (const clip of this.inventory.clips) {
        this.inventoryExactIndex.set(clip.commandId, clip);
        this.inventoryExactIndex.set(clip.fullPath, clip);
        const key = normalizeClipCommandId(clip.commandId).toLowerCase();
        if (!this.inventoryIndex.has(key)) this.inventoryIndex.set(key, clip);
      }
    }
    return this.inventoryExactIndex.get(clipName) ?? this.inventoryIndex.get(commandId.toLowerCase()) ?? null;
  }

  private exactCommandIdFor(value: string): string {
    const inventoryCommandId = this.findInventoryClipForNewsroom(value)?.commandId;
    if (inventoryCommandId) {
      return inventoryCommandId;
    }
    if (!value.trim()) {
      return "";
    }
    return /[\\/]/.test(value) ? normalizeClipCommandId(value) : value;
  }

  private normalizeMosChannel(value: string | undefined): ChannelId | null {
    const channel = value?.trim().toUpperCase();
    return isChannelId(channel) ? channel : null;
  }

  private assignedNewsroomChannel(runtime: NewsroomStoryRuntime): ChannelId | null {
    return runtime.operatorChannel ?? runtime.protectedChannel ?? runtime.newsroomChannel;
  }

  private applyIdleNewsroomChannel(runtime: NewsroomStoryRuntime): void {
    runtime.protectedChannel = null;
    runtime.pendingNewsroomChannel = null;
    runtime.pendingNewsroomClear = false;
    runtime.channelSyncState = "idle";
  }

  private effectiveNewsroomChannel(story: MosRundownStory, runtime: NewsroomStoryRuntime): ChannelId | null {
    const incoming = this.normalizeMosChannel(story.mosVtrChannel);
    if (!runtime.localSyncedNewsroomChannel) {
      return incoming;
    }

    if (incoming === runtime.localSyncedNewsroomChannel) {
      runtime.localSyncedNewsroomChannel = null;
      runtime.staleNewsroomChannel = null;
      return incoming;
    }

    if (incoming === runtime.staleNewsroomChannel) {
      return runtime.localSyncedNewsroomChannel;
    }

    runtime.localSyncedNewsroomChannel = null;
    runtime.staleNewsroomChannel = null;
    return incoming;
  }

  private safeStoryID(value: unknown): string {
    return typeof value === "string" || typeof value === "number" ? String(value).trim() : "";
  }

  private handleMosRoAck(messageID: string): void {
    const runtimeKey = this.newsroomSyncByMessageID.get(messageID);
    if (!runtimeKey) {
      return;
    }

    this.newsroomSyncByMessageID.delete(messageID);
    this.clearNewsroomSyncTimeout(runtimeKey);
    const runtime = this.newsroomRuntime.get(runtimeKey);
    if (runtime?.operatorChannel) {
      const syncedChannel = runtime.operatorChannel;
      runtime.staleNewsroomChannel = runtime.newsroomChannel;
      runtime.localSyncedNewsroomChannel = syncedChannel;
      runtime.newsroomChannel = syncedChannel;
      runtime.operatorChannel = null;
      runtime.protectedChannel = null;
      runtime.pendingNewsroomChannel = null;
      runtime.pendingNewsroomClear = false;
      runtime.channelSyncState = "idle";
      this.persistNewsroomPreference(runtime);
      this.setStatus("info", `Octopus channel synced: ${syncedChannel}`);
      this.broadcast();
    }
  }

  private startNewsroomSyncTimeout(storyID: string, messageID: string): void {
    const runtimeKey = this.newsroomRuntimeKey(this.currentNewsroomRundownId(), storyID);
    this.clearNewsroomSyncTimeout(runtimeKey);
    const timer = setTimeout(() => {
      this.newsroomSyncByMessageID.delete(messageID);
      this.newsroomSyncTimers.delete(runtimeKey);
      const runtime = this.newsroomRuntime.get(runtimeKey);
      if (runtime?.channelSyncState === "syncing") {
        runtime.channelSyncState = "error";
        this.setStatus("warn", "Octopus channel sync timed out");
        this.broadcast();
      }
    }, 5000);
    this.newsroomSyncTimers.set(runtimeKey, timer);
  }

  private clearNewsroomSyncTimeout(runtimeKey: string): void {
    const timer = this.newsroomSyncTimers.get(runtimeKey);
    if (timer) {
      clearTimeout(timer);
      this.newsroomSyncTimers.delete(runtimeKey);
    }
  }

  private clearNewsroomSyncTimers(): void {
    for (const timer of this.newsroomSyncTimers.values()) {
      clearTimeout(timer);
    }
    this.newsroomSyncTimers.clear();
    this.newsroomSyncByMessageID.clear();
  }

  private requireChannel(value: unknown, action: string): ChannelId | null {
    if (isChannelId(value)) {
      return value;
    }

    this.setStatus("warn", `${action} ignored: invalid channel`);
    return null;
  }

  private handleAmpMessage(channel: ChannelId, code: string, payloadHex?: string, context?: AmpCommandContext): void {
    if (!this.loops.accepts(channel, context)) return;
    this.loops.response(channel, code, context);
    if (channel === "A" && code === AMP.ACK && this.pendingAck === "setFolder" && (!context || context.scope === "inventory")) {
      this.pendingAck = null;
      this.sendInventory(AMP.LIST_FIRST_ID, "list first ID");
      this.broadcast();
      return;
    }

    if (code === AMP.NAK || code === AMP.ERROR) {
      if (channel === "A" && this.folderLoad && this.tryNextFolderCandidate("Folder path rejected")) {
        this.broadcast();
        return;
      }

      if (context?.scope === "inventory") this.abortInventory();
      this.setStatus("error", `Tria returned ${code} on ${channel}`);
      this.broadcast();
      return;
    }

    if (code.endsWith("20") && code.startsWith("7") && payloadHex) {
      this.applyTransportStatus(channel, payloadHex, context);
      this.broadcast();
      return;
    }

    if ((code === "7404" || code === "740a" || code === "740b" || code === "740c") && payloadHex) {
      this.applyCurrentTime(channel, payloadHex);
      this.broadcast(undefined, false);
      return;
    }

    if (code === AMP.ID_LOADED_RETURN && payloadHex) {
      this.applyLoadedId(channel, payloadHex, context);
      this.broadcast();
      return;
    }

    if (code === AMP.NO_ID_LOADED_RETURN) {
      if (this.loops.loaded(channel, "", context)) this.applyNoLoadedId(channel);
      this.broadcast();
      return;
    }

    if (code === AMP.ID_DURATION_RETURN && payloadHex) {
      this.applyDuration(channel, payloadHex);
      this.broadcast();
      return;
    }

    if (code === AMP.ID_DURATION_NOT_FOUND_RETURN) {
      const requestedPath = this.pendingDurationByChannel[channel];
      if (requestedPath) {
        this.failedDurationRequests.add(requestedPath);
        void this.logger.write("WARN", `Duration not found on ${channel}`, { commandId: requestedPath });
      }
      this.pendingDurationByChannel[channel] = null;
      this.pumpDurationQueue();
      this.broadcast();
      return;
    }

    if (channel !== "A") {
      return;
    }

    if (!this.folderLoad) return;

    if (code === AMP.ID_RETURN) {
      let clips: string[];
      try {
        clips = decodeAmpNameList(payloadHex ?? "", true).filter((name) => !isEmptyFolderMarker(name));
      } catch {
        this.abortInventory();
        this.setStatus("warn", "Incomplete AMP inventory response; retaining cached list");
        return;
      }
      const activeFolder = this.currentFolderCandidate();
      const targetClips = this.folderLoad?.clips ?? this.inventory.clips;
      for (const name of clips) {
        const fullPath = normalizeClipPath(activeFolder, name);
        const commandId = name;
        if (!targetClips.some((clip) => clip.fullPath === fullPath)) {
          targetClips.push({
            id: fullPath,
            name,
            folder: activeFolder,
            fullPath,
            commandId,
            online: true,
            duration: this.clipDurations.get(commandId)
          });
          if (this.folderLoad) {
            this.folderLoad.currentClipCount += 1;
          }
        }
      }
      this.sendInventory(AMP.LIST_NEXT_ID, "list next ID");
      return;
    }

    if (code === AMP.NO_MORE_ID) {
      if (this.tryNextFolderCandidate("Folder empty")) {
        this.broadcast();
        return;
      }

      this.finalizeFolderLoad();

      this.broadcast();
      return;
    }
  }

  private currentFolderCandidate(): string {
    return this.folderLoad?.candidates[this.folderLoad.index] ?? this.inventory.selectedFolder;
  }

  private tryNextFolderCandidate(reason: string): boolean {
    if (!this.folderLoad || this.folderLoad.currentClipCount > 0) {
      return false;
    }

    if (this.folderLoad.index >= this.folderLoad.candidates.length - 1) {
      return false;
    }

    this.folderLoad.index += 1;
    const candidate = this.currentFolderCandidate();
    this.setStatus("info", `${reason}, probing ${candidate}`);
    this.sendCurrentFolderCandidate();
    return true;
  }

  private finalizeFolderLoad(): void {
    if (!this.folderLoad) return;
    const clips = this.folderLoad.clips;
    this.folderLoad = null;
    this.pendingAck = null;
    this.inventory.source = "amp";
    this.commitInventory(clips);
  }

  private applyTransportStatus(channel: ChannelId, payloadHex: string, context?: AmpCommandContext): void {
    const status = parseStatusSense(payloadHex);
    if (!status) {
      return;
    }

    const state = status.play ? "playing" : status.cueComplete || this.players[channel].currentClip ? "cued" : "idle";
    this.players[channel] = { ...this.players[channel], state };
    this.loops.status(channel, status.busy, status.loop, context);

    this.syncPlaylistChannelState(channel, state);
  }

  private applyCurrentTime(channel: ChannelId, payloadHex: string): void {
    const timecode = parseTimecodeHex(payloadHex);
    if (!timecode) {
      return;
    }
    if (!this.players[channel].loadedPath) {
      this.players[channel] = {
        ...this.players[channel],
        timecode: "--:--:--:--",
        remaining: "--:--:--:--"
      };
      return;
    }

    this.players[channel] = {
      ...this.players[channel],
      timecode,
      remaining: this.remainingFor(channel, timecode)
    };
  }

  private applyLoadedId(channel: ChannelId, payloadHex: string, context?: AmpCommandContext): void {
    const loaded = decodeAmpNameList(payloadHex)[0];
    if (!loaded) {
      if (this.loops.loaded(channel, "", context)) this.applyNoLoadedId(channel);
      return;
    }

    const loadedId = normalizeLoadedId(loaded);
    const loadedCommandId = this.exactCommandIdFor(loaded);
    if (!this.loops.loaded(channel, loadedCommandId, context)) return;
    const clipName = loadedId.clipName;
    const existing = this.players[channel];

    this.players[channel] = {
      ...existing,
      currentClip: clipName,
      loadedPath: loadedCommandId,
      state: existing.state === "idle" ? "cued" : existing.state,
      remaining: this.remainingFor(channel, existing.timecode)
    };

    if (!this.clipDurations.has(loadedCommandId)) {
      this.requestDuration(channel, loadedCommandId);
    }
    this.syncPlaylistChannelState(channel, this.players[channel].state);
  }

  private applyNoLoadedId(channel: ChannelId): void {
    this.players[channel] = withUnknownLoop({
      ...this.players[channel],
      currentClip: "",
      loadedPath: "",
      state: "idle",
      timecode: "--:--:--:--",
      remaining: "--:--:--:--"
    });
    this.loops.reset(channel);
    this.syncPlaylistChannelState(channel, "idle");
  }

  private applyDuration(channel: ChannelId, payloadHex: string): void {
    const requestedPath = this.pendingDurationByChannel[channel];
    const duration = parseTimecodeHex(payloadHex);
    this.pendingDurationByChannel[channel] = null;

    if (!requestedPath || !duration) {
      this.pumpDurationQueue();
      return;
    }

    if (
      !this.inventory.clips.some((clip) => clip.commandId === requestedPath) &&
      !Object.values(this.players).some((player) => player.loadedPath && this.exactCommandIdFor(player.loadedPath) === requestedPath)
    ) {
      this.pumpDurationQueue();
      return;
    }

    this.clipDurations.set(requestedPath, duration);
    this.durationRevalidation.delete(requestedPath);
    this.applyClipDuration(requestedPath, duration);
    if (commandIdsMatch(this.players[channel].loadedPath, requestedPath)) {
      this.players[channel] = {
        ...this.players[channel],
        remaining: this.remainingFor(channel, this.players[channel].timecode)
      };
    }
    this.pumpDurationQueue();
  }

  private applyClipDuration(commandId: string, duration: string): void {
    let changedInventory = false;
    this.inventory.clips = this.inventory.clips.map((clip) => {
      if (clip.commandId !== commandId || clip.duration === duration) {
        return clip;
      }

      changedInventory = true;
      return {
        ...clip,
        duration
      };
    });

    if (changedInventory) {
      this.state = this.storage.saveState(reconcilePlaylistDurations(this.state, this.inventory.clips));
    }
  }

  private syncPlaylistChannelState(channel: ChannelId, state: PlayerState["state"]): void {
    const loadedPath = this.players[channel].loadedPath;
    this.state = this.storage.saveState({
      ...this.state,
      playlist: this.state.playlist.map((item) => {
        if (item.assignedChannel !== channel) {
          return item;
        }

        if (!loadedPath || !commandIdsMatch(this.commandIdForItem(item), loadedPath)) {
          return item.state === "idle" ? item : { ...item, state: "idle" };
        }

        return item.state === state ? item : { ...item, state };
      })
    });
    this.syncNewsroomChannelState(channel, state);
  }

  private syncNewsroomChannelState(channel: ChannelId, state: PlayerState["state"]): void {
    const loadedPath = this.players[channel].loadedPath;
    for (const story of this.newsroomStories()) {
      const runtime = this.runtimeForStory(story);
      if (!runtime || this.assignedNewsroomChannel(runtime) !== channel) {
        continue;
      }

      const commandId = normalizeClipCommandId(
        this.findInventoryClipForNewsroom(story.mosClipName ?? "")?.commandId ?? story.mosClipName ?? ""
      );
      if (!loadedPath || !commandId || !commandIdsMatch(commandId, loadedPath)) {
        runtime.state = "idle";
        if (!runtime.operatorChannel) {
          this.applyIdleNewsroomChannel(runtime);
        } else {
          runtime.channelSyncState = "idle";
        }
        continue;
      }

      runtime.state = state;
    }
  }

  private setNewsroomStoryState(storyID: string, state: PlayerState["state"]): void {
    const target = this.runtimeForStoryID(storyID);
    if (!target) {
      return;
    }

    target.state = state;
    const targetChannel = this.assignedNewsroomChannel(target);
    if (state !== "idle" && targetChannel) {
      for (const runtime of this.newsroomRuntime.values()) {
        if (runtime !== target && this.assignedNewsroomChannel(runtime) === targetChannel && runtime.state !== "idle") {
          runtime.state = "idle";
        }
      }
    }

    if (state === "idle" && !target.operatorChannel) {
      this.applyIdleNewsroomChannel(target);
    }
  }

  private requestDuration(channel: ChannelId, commandId: string): void {
    const exactCommandId = this.exactCommandIdFor(commandId);
    const normalizedCommandId = exactCommandId;
    if (
      !normalizedCommandId ||
      !this.amp.isConnected(channel) ||
      (this.clipDurations.has(normalizedCommandId) && !this.durationRevalidation.has(normalizedCommandId)) ||
      this.failedDurationRequests.has(normalizedCommandId)
    ) {
      return;
    }

    if (Object.values(this.pendingDurationByChannel).includes(normalizedCommandId)) return;

    if (this.pendingDurationByChannel[channel] !== null) {
      if (this.pendingDurationByChannel[channel] !== normalizedCommandId && channel === "A") {
        this.enqueueDurationRequest(normalizedCommandId);
      }
      return;
    }

    this.pendingDurationByChannel[channel] = normalizedCommandId;
    this.amp.send(channel, buildAmpStringCommand(exactCommandId, AMP.ID_DURATION_REQUEST), `duration ${exactCommandId}`, {
      dedupeKey: `duration-${channel}`,
      scope: "duration",
      generation: this.durationGeneration
    });
  }

  private sendWorkingBin(channel: ChannelId, reason: string): void {
    const folder = this.inventory.selectedFolder || this.settings.workingFolder;
    if (!folder || !this.amp.isConnected(channel) || this.workingBinSent[channel] === folder) {
      return;
    }

    const previousFolder = this.workingBinSent[channel];
    this.workingBinSent[channel] = folder;
    if (
      !this.amp.send(channel, buildAmpStringCommand(folder, AMP.SET_BIN), `set bin ${folder} (${reason})`, {
        dedupeKey: `set-bin-${channel}`
      })
    ) {
      this.workingBinSent[channel] = previousFolder;
    }
  }

  private applyConnectionStatus(summary: Record<ChannelId, { state: string }>): void {
    const connectedCount = CHANNELS.filter((channel) => summary[channel].state === "connected").length;
    const text = connectedCount === CHANNELS.length ? "Connected 4/4" : connectedCount > 0 ? `Connected ${connectedCount}/4` : "";
    if (!text || text === this.reportedConnectionText) {
      return;
    }

    if (this.status.text.startsWith("Connecting") || this.status.text.startsWith("Connected")) {
      this.reportedConnectionText = text;
      this.setStatus("info", text);
    }
  }

  private remainingFor(channel: ChannelId, currentTimecode: string): string {
    const loadedPath = this.players[channel].loadedPath;
    const duration = this.clipDurations.get(this.exactCommandIdFor(loadedPath));
    if (!duration || !currentTimecode || currentTimecode.startsWith("--")) {
      return "--:--:--:--";
    }

    const durationFrames = timecodeToFrames(duration, this.settings.frameRate);
    const currentFrames = timecodeToFrames(currentTimecode, this.settings.frameRate);
    if (durationFrames === null || currentFrames === null) {
      return "--:--:--:--";
    }

    return framesToTimecode(durationFrames - currentFrames, this.settings.frameRate);
  }

  private commandIdForItem(item: (typeof this.state.playlist)[number]): string {
    return this.exactCommandIdFor(item.commandId || item.clipName || item.fullPath);
  }

  private queueInventoryDurations(): void {
    for (const clip of this.inventory.clips) {
      const cachedDuration = this.clipDurations.get(clip.commandId);
      if (cachedDuration && clip.duration !== cachedDuration) {
        this.applyClipDuration(clip.commandId, cachedDuration);
        continue;
      }
      if (!clip.duration || this.durationRevalidation.has(clip.commandId)) {
        this.enqueueDurationRequest(clip.commandId);
      }
    }
    this.pumpDurationQueue();
  }

  private enqueueDurationRequest(commandId: string): void {
    const normalizedCommandId = this.exactCommandIdFor(commandId);
    if (
      !normalizedCommandId ||
      (this.clipDurations.has(normalizedCommandId) && !this.durationRevalidation.has(normalizedCommandId)) ||
      this.failedDurationRequests.has(normalizedCommandId) ||
      this.durationQueue.includes(normalizedCommandId) ||
      Object.values(this.pendingDurationByChannel).includes(normalizedCommandId)
    ) {
      return;
    }

    this.durationQueue.push(normalizedCommandId);
  }

  private pumpDurationQueue(): void {
    if (!this.amp.isConnected("A") || this.pendingDurationByChannel.A) {
      return;
    }

    while (this.durationQueue.length > 0) {
      const commandId = this.durationQueue.shift();
      if (
        !commandId ||
        (this.clipDurations.has(commandId) && !this.durationRevalidation.has(commandId)) ||
        this.failedDurationRequests.has(commandId)
      ) {
        continue;
      }

      this.requestDuration("A", commandId);
      return;
    }
  }

  private reconcilePlaylistOnline(): void {
    const onlinePaths = new Set(this.inventory.clips.flatMap((clip) => [clip.fullPath, clip.commandId, `${clip.folder}/${clip.name}`]));
    this.state = this.storage.saveState(reconcileOnlineState(this.state, onlinePaths));
  }

  private currentTallySourceId: number | null = null;

  private syncTallyListener(): void {
    if (!this.settings.tallyEnabled) {
      this.tally?.stop();
      this.applyTallySource(null);
      this.tallyRuntime = {
        ...this.tallyRuntime,
        enabled: false,
        listening: false,
        clientCount: 0,
        port: this.settings.tallyPort,
        lastMessage: "TSL disabled"
      };
      return;
    }

    this.tallyRuntime = {
      ...this.tallyRuntime,
      enabled: true,
      port: this.settings.tallyPort
    };
    this.tally?.start(this.settings);
  }

  private handleTallySource(sourceId: number, text: string, state: "on-air" | "off-air", kind: "update" | "sync-message"): void {
    if (state === "on-air") {
      this.applyTallySource(sourceId);
    }
    const channel = this.channelForTallySource(sourceId);
    if (!channel) {
      if (state === "on-air") {
        this.broadcast();
      }
      return;
    }

    const message = {
      at: new Date().toISOString(),
      sourceId,
      channel,
      state,
      kind,
      text
    };
    this.tallyRuntime = {
      ...this.tallyRuntime,
      recentMessages: [message, ...this.tallyRuntime.recentMessages].slice(0, 60)
    };
    void this.logger.write("RX", "Relevant TSL source", message);
    this.broadcast();
  }

  private channelForTallySource(sourceId: number): ChannelId | null {
    return CHANNELS.find((channel) => this.settings.tallyChannelIds[channel] === sourceId) ?? null;
  }

  private applyTallySource(sourceId: number | null): void {
    this.currentTallySourceId = sourceId;
    for (const channel of CHANNELS) {
      const onAir = sourceId !== null && this.settings.tallyChannelIds[channel] === sourceId;
      if (this.players[channel].onAir !== onAir) {
        this.players[channel] = {
          ...this.players[channel],
          onAir
        };
      }
    }
  }

  private getInhibitReason(item: (typeof this.state.playlist)[number] | undefined): string | null {
    if (!item) {
      return "No clip selected";
    }
    if (!item.online) {
      return `Cue/play inhibited: ${item.clipName} is offline`;
    }
    if (!item.assignedChannel) {
      return `Cue/play inhibited: ${item.clipName} has no channel assignment`;
    }
    if (!this.amp.isConnected(item.assignedChannel)) {
      return `Cue/play inhibited: channel ${item.assignedChannel} is not connected`;
    }
    return null;
  }

  private getNewsroomInhibitReason(item: NewsroomRundownItem | null): string | null {
    if (!item) {
      return "No newsroom story selected";
    }
    if (!item.clipName.trim()) {
      return "Cue/play inhibited: Octopus VTR ID is empty";
    }
    if (!item.online) {
      return `Cue/play inhibited: ${item.clipName} is offline`;
    }
    if (!item.assignedChannel) {
      return `Cue/play inhibited: ${item.clipName} has no channel assignment`;
    }
    if (!this.amp.isConnected(item.assignedChannel)) {
      return `Cue/play inhibited: channel ${item.assignedChannel} is not connected`;
    }
    return null;
  }

  private startPolling(): void {
    this.stopPolling();
    if (this.connectionRequested && this.inventory.source === "amp") this.scheduleFallback();

    this.transportPollTimer = setInterval(() => {
      this.currentIdPollCounter = (this.currentIdPollCounter + 1) % 4;
      for (const channel of CHANNELS) {
        if (!this.amp.isConnected(channel) || this.amp.queueSize(channel) > 8) {
          continue;
        }

        this.amp.send(channel, AMP.STATUS_SENSE_ALL, `status ${channel}`, {
          dedupeKey: `status-${channel}`
        });
        this.amp.send(channel, AMP.CURRENT_TIME_TIMER, `timecode ${channel}`, {
          dedupeKey: `timecode-${channel}`
        });

        if (this.currentIdPollCounter === 0) {
          this.amp.send(channel, AMP.ID_LOADED_REQUEST, `loaded ID ${channel}`, {
            dedupeKey: `loaded-id-${channel}`
          });
        }
      }
    }, this.settings.transportPollMs);
  }

  private stopPolling(): void {
    if (this.inventoryRefreshTimer) {
      clearInterval(this.inventoryRefreshTimer);
      this.inventoryRefreshTimer = null;
    }
    if (this.transportPollTimer) {
      clearInterval(this.transportPollTimer);
      this.transportPollTimer = null;
    }
  }

  private setStatus(level: StatusMessage["level"], text: string): void {
    this.status = {
      level,
      text,
      at: new Date().toISOString()
    };
    void this.logger.write(level === "error" ? "ERROR" : level === "warn" ? "WARN" : "INFO", text);
  }

  private snapshotAndBroadcast(): AppSnapshot {
    this.newsroomDirty = true;
    this.publishUpdate();
    return this.snapshot(false);
  }

  private broadcast(_snapshot?: AppSnapshot, rebuildNewsroom = true): void {
    if (this.shuttingDown) return;
    if (rebuildNewsroom) this.newsroomDirty = true;
    if (!this.publishTimer) this.publishTimer = setTimeout(() => this.publishUpdate(), 16);
  }

  private publishUpdate(): void {
    if (this.publishTimer) clearTimeout(this.publishTimer);
    this.publishTimer = null;
    const next = shareEqual(this.lastSnapshot ?? undefined, this.snapshot(false));
    // These collections are changed by replacement, so sharing their published
    // references also avoids walking unchanged rows on each later clock update.
    // Persisted row preferences stay separate from the projected live loop display.
    this.inventory.clips = next.inventory.clips;
    if (!this.lastSnapshot) {
      this.lastSnapshot = next;
      return;
    }
    const update = diffSnapshot(this.lastSnapshot, next);
    if (!update) return;
    update.revision = ++this.revision;
    this.lastSnapshot = { ...next, revision: this.revision };
    for (const window of BrowserWindow.getAllWindows()) window.webContents.send("app:update", update);
  }
}
