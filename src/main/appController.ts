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
  MosStatus,
  PersistedState,
  PlayerState,
  SeekResult,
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
import { MosInventoryBridge } from "./mos/inventoryBridge.js";
import { NewsroomController } from "./newsroomController.js";
import { MosService } from "./mos/mosService.js";
import { defaultPlayerState, withUnknownLoop } from "./playerState.js";
import { LoopController } from "./loopController.js";
import type { ChannelRepeatUpdate } from "./opengear/repeat.js";
import { AppStorage } from "./storage.js";
import { TallyListener } from "./tally/tallyListener.js";
import { operatorSettings, assignmentToken, planAssignments } from "../shared/operator.js";
import type { AutoAssignRequest, ListContext } from "../shared/types.js";
import { OperatorController, type OperatorList } from "./operatorController.js";

export class AppController {
  private listContext: ListContext = { mode: "newsroom", roID: "" };
  private gang = new Set<ChannelId>();
  private manualOwners = new Map<ChannelId, string>();
  private releasedManualItems = new Set<string>();
  private operator: OperatorController;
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
  private inventoryIndexSource: InventoryClip[] | null = null;
  private inventoryIndex = new Map<string, InventoryClip>();
  private inventoryExactIndex = new Map<string, InventoryClip>();
  private shuttingDown = false;
  private shutdownPromise: Promise<void> | null = null;
  private mosDisconnectPromise: Promise<AppSnapshot> | null = null;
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
  private newsroom: NewsroomController;
  private mosInventoryBridge = new MosInventoryBridge();
  private lastMosInventory: import("../shared/types.js").MosInventorySnapshot | null = null;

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
    this.logger.setLevels({ app: this.settings.loggingLevel, amp: this.settings.ampLoggingLevel, mos: this.settings.mosLoggingLevel });
    this.newsroom = new NewsroomController(
      {
        settings: () => this.settings,
        played: (channel, id) => {
          this.manualOwners.delete(channel);
          this.operator.play(channel, id);
        },
        players: () => this.players,
        findClip: (name) => this.findInventoryClip(name),
        syncPlaylist: (ch, state) => this.syncPlaylistChannelState(ch, state),
        requestDuration: (ch, id) => this.requestDuration(ch, id),
        status: (level, text) => this.setStatus(level, text),
        snapshot: () => this.snapshotAndBroadcast()
      },
      this.storage,
      this.amp,
      this.loops,
      this.logger,
      this.mos
    );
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
    this.operator = new OperatorController({
      settings: () => operatorSettings(this.settings.operator),
      list: () => this.operatorList(),
      player: (channel) => this.players[channel],
      owned: (channel, item) =>
        this.listContext.mode === "manual" ? this.manualOwners.get(channel) === item.id : this.newsroom.owner(channel) === item.id,
      cue: (item, context) => (context.mode === "manual" ? void this.cueItem(item.id) : void this.cueNewsroomStory(item.id))
    });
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
          this.operator.cancel(channel);
          this.openGear?.cancelSeek?.(channel);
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
      if ((this.settings.ampLoggingLevel ?? this.settings.loggingLevel) === "debug") {
        void this.logger.write("INFO", `Parsed AMP ${message.code} on ${channel}`, message, "amp");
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
      this.operator.validate();
    });
    this.openGear?.on("seekChanged", () => this.broadcast());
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
      if (this.shuttingDown) return;
      this.newsroom.syncFromMos();
      this.broadcast();
    });
    this.mos?.onDurationNeeded?.((id) => this.requestPriorityDuration(id));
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
      players: Object.fromEntries(
        CHANNELS.map((channel) => {
          const player = this.players[channel];
          const confirmed = player.connection === "connected" && this.loops.isLoadedClipConfirmed(channel, player.loadedPath);
          const duration = confirmed ? (this.clipDurations.get(player.loadedPath) ?? null) : null;
          const frames = duration ? timecodeToFrames(duration, this.settings.frameRate) : null;
          return [
            channel,
            {
              ...player,
              clipDuration: duration,
              gang: this.gang.has(channel),
              seekPending: this.openGear?.seekPending?.(channel) ?? false,
              seekAvailable:
                confirmed &&
                !player.loopPending &&
                frames !== null &&
                (this.openGear?.canSeek?.(channel, player.loadedPath, frames) ?? false)
            }
          ];
        })
      ) as Record<ChannelId, PlayerState>,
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
    this.operator.cancel();
    this.logger.setLevels({ app: this.settings.loggingLevel, amp: this.settings.ampLoggingLevel, mos: this.settings.mosLoggingLevel });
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
    this.operator.cancel();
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
    if (this.shuttingDown || this.mosDisconnectPromise) return this.snapshotAndBroadcast();
    this.mos?.connect();
    this.setStatus("info", "MOS connect requested");
    return this.snapshotAndBroadcast();
  }

  disconnectMos(): Promise<AppSnapshot> {
    if (this.mosDisconnectPromise) return this.mosDisconnectPromise;
    this.setStatus("info", "Updating Octopus Objects before MOS disconnect. Please wait");
    this.snapshotAndBroadcast();
    this.mosDisconnectPromise = (this.mos?.prepareForDisconnect() ?? Promise.resolve())
      .catch((error: unknown) => {
        void this.logger.write("WARN", "MOS disconnect readiness failed", { error: String(error) }, "mos");
      })
      .then(() => {
        this.mos?.disconnect();
        this.setStatus("info", "MOS disconnected");
        return this.snapshotAndBroadcast();
      })
      .finally(() => {
        this.mosDisconnectPromise = null;
      });
    return this.mosDisconnectPromise;
  }

  requestMosRundowns(): AppSnapshot {
    const sent = this.mos?.requestRundowns() ?? false;
    this.setStatus(sent ? "info" : "warn", sent ? "MOS roReqAll sent" : "MOS roReqAll failed");
    return this.snapshotAndBroadcast();
  }

  loadMosRundown(roID: unknown): AppSnapshot {
    this.operator.cancel();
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

    if (removed) this.newsroom.removeRundown(safeRoID);
    this.setStatus(removed ? "info" : "warn", removed ? `Offline rundown removed: ${safeRoID}` : "Offline rundown remove failed");
    return this.snapshotAndBroadcast();
  }
  selectNewsroomStory(target: unknown): AppSnapshot {
    return this.newsroom.selectNewsroomStory(target);
  }

  cueNewsroomStory(storyID: unknown): AppSnapshot {
    const item = this.newsroom
      .snapshot()
      .items.find((i) => i.runtimeID === (typeof storyID === "string" ? storyID : (storyID as { runtimeID?: string })?.runtimeID));
    if (item?.assignedChannel && this.openGear?.seekPending?.(item.assignedChannel)) return this.notify("Cue inhibited: seek in progress");
    if (item?.assignedChannel) {
      this.operator.cancel(item.assignedChannel);
      this.manualOwners.delete(item.assignedChannel);
    }
    return this.newsroom.cueNewsroomStory(storyID);
  }

  playNewsroomStory(storyID: unknown): AppSnapshot {
    const id = typeof storyID === "string" ? storyID : (storyID as { runtimeID?: string })?.runtimeID;
    const item = this.newsroom.snapshot().items.find((i) => i.runtimeID === id);
    if (item?.assignedChannel && this.openGear?.seekPending?.(item.assignedChannel)) return this.notify("Play inhibited: seek in progress");
    if (item?.assignedChannel) this.operator.cancel(item.assignedChannel);
    const result = this.newsroom.playNewsroomStory(storyID);
    return result;
  }

  setNewsroomStoryLoop(storyID: unknown, enabled: unknown): AppSnapshot {
    const id = typeof storyID === "string" ? storyID : (storyID as { runtimeID?: string })?.runtimeID;
    const channel = this.newsroom.snapshot().items.find((i) => i.runtimeID === id)?.assignedChannel;
    if (channel && this.openGear?.seekPending?.(channel)) return this.notify("Loop inhibited: seek in progress");
    this.operator.cancel();
    return this.newsroom.setNewsroomStoryLoop(storyID, enabled);
  }

  assignNewsroomStoryChannel(storyID: unknown, channelValue: unknown): AppSnapshot {
    this.operator.cancel();
    return this.newsroom.assignNewsroomStoryChannel(storyID, channelValue);
  }

  shutdown(): Promise<void> {
    this.operator.cancel();
    if (this.shuttingDown) return this.shutdownPromise ?? Promise.resolve();
    this.shuttingDown = true;
    const mosPreparation = this.mos?.prepareForShutdown?.() ?? Promise.resolve();
    this.connectionRequested = false;
    this.loops.disconnect();
    this.openGear?.disconnect();
    this.cancelAmpInventory();
    if (this.inventoryStartTimer) clearTimeout(this.inventoryStartTimer);
    if (this.publishTimer) clearTimeout(this.publishTimer);
    this.stopPolling();
    this.amp.disconnect();
    this.tally?.stop();
    this.shutdownPromise = mosPreparation
      .catch((error: unknown) => {
        void this.logger.write("WARN", "MOS shutdown readiness failed", { error: String(error) }, "mos");
      })
      .finally(() => {
        this.mos?.shutdown();
        this.storage.flush?.();
      });
    return this.shutdownPromise;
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
    nextState.playlist = nextState.playlist.map((item) => {
      const previous = this.state.playlist.find((i) => i.id === item.id);
      if (previous && (previous.assignedChannel !== item.assignedChannel || previous.commandId !== item.commandId)) {
        this.releasedManualItems.add(item.id);
        return { ...item, state: "idle" };
      }
      return item;
    });
    for (const [channel, id] of this.manualOwners) {
      const item = nextState.playlist.find((i) => i.id === id);
      if (!item || item.assignedChannel !== channel || item.commandId !== this.players[channel].loadedPath) {
        this.manualOwners.delete(channel);
        this.operator.cancel(channel);
      }
    }
    this.state = this.storage.saveState({
      ...nextState,
      playlist: removeDuplicateClipNames(nextState.playlist)
    });
    this.operator.validate();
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
    if (this.openGear?.seekPending?.(channel)) return this.notify("Cue inhibited: seek in progress");
    this.operator.cancel(channel);
    const commandId = this.commandIdForItem(item);
    const command = buildAmpStringCommand(commandId, AMP.LOAD_CLIP);
    if (this.amp.send(channel, command, `cue ${commandId}`)) {
      this.manualOwners.set(channel, item.id);
      this.releasedManualItems.delete(item.id);
      this.newsroom.releaseChannel(channel);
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
    if (this.openGear?.seekPending?.(channel)) return this.notify("Play inhibited: seek in progress");
    this.operator.cancel(channel);
    if (item.state === "idle") {
      this.cueItem(safeItemId);
      if (this.players[channel].loadedPath !== this.commandIdForItem(item)) return this.snapshotAndBroadcast();
    }

    if (this.amp.send(channel, AMP.PLAY, `play ${item.clipName}`)) {
      this.manualOwners.set(channel, item.id);
      this.releasedManualItems.delete(item.id);
      this.newsroom.releaseChannel(channel);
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
      this.requestDuration(channel, this.commandIdForItem(item));
      const index = this.state.playlist.findIndex((i) => i.id === item.id);
      this.state = this.storage.saveState({ ...this.state, selectedItemId: this.state.playlist[index + 1]?.id ?? item.id });
      this.operator.play(channel, item.id);
      this.setStatus("info", `Playing ${item.clipName} on ${channel}`);
    }

    return this.snapshotAndBroadcast();
  }

  playChannel(channelValue: unknown): AppSnapshot {
    const channel = this.requireChannel(channelValue, "Play");
    if (!channel) {
      return this.snapshotAndBroadcast();
    }

    const targets = this.gang.has(channel) ? CHANNELS.filter((c) => this.gang.has(c)) : [channel];
    const sent: ChannelId[] = [],
      skipped: ChannelId[] = [];
    for (const target of targets) {
      const player = this.players[target];
      if (
        !this.amp.isConnected(target) ||
        !player.loadedPath ||
        !this.loops.isLoadedClipConfirmed(target, player.loadedPath) ||
        this.loops.feedback(target).loopPending ||
        this.openGear?.seekPending?.(target)
      ) {
        skipped.push(target);
        continue;
      }
      this.operator.cancel(target);
      if (!this.amp.send(target, AMP.PLAY, `play ${target}`)) {
        skipped.push(target);
        continue;
      }
      sent.push(target);
      this.players[target] = { ...player, state: "playing" };
      this.syncPlaylistChannelState(target, "playing");
      const owner = this.listContext.mode === "manual" ? this.manualOwners.get(target) : this.newsroom.owner(target);
      if (owner) this.operator.play(target, owner);
    }
    this.setStatus(
      skipped.length ? "warn" : "info",
      `Play sent: ${sent.join(", ") || "none"}${skipped.length ? `; skipped/unready: ${skipped.join(", ")}` : ""}`
    );

    return this.snapshotAndBroadcast();
  }

  pauseChannel(channelValue: unknown): AppSnapshot {
    const channel = this.requireChannel(channelValue, "Pause");
    if (!channel) {
      return this.snapshotAndBroadcast();
    }

    this.operator.cancel(channel);
    this.openGear?.cancelSeek?.(channel);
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

    this.operator.cancel(channel);
    this.openGear?.cancelSeek?.(channel);
    this.manualOwners.delete(channel);
    if (this.amp.send(channel, AMP.EJECT, `eject ${channel}`)) {
      this.newsroom.releaseChannel(channel);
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
      this.setStatus("info", `Ejected ${channel}`);
    }
    return this.snapshotAndBroadcast();
  }

  setLoop(itemId: unknown, enabled: unknown): AppSnapshot {
    const current = this.state.playlist.find((i) => i.id === itemId);
    if (current?.assignedChannel && current.state !== "idle" && this.openGear?.seekPending?.(current.assignedChannel))
      return this.notify("Loop inhibited: seek in progress");
    this.operator.cancel();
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
    this.operator.cancel();
    const safeChannel = this.requireChannel(channel, "Loop");
    if (!safeChannel) {
      return this.snapshotAndBroadcast();
    }
    if (this.openGear?.seekPending?.(safeChannel)) return this.notify("Loop inhibited: seek in progress");
    this.loops.request(safeChannel, enabled === true);
    return this.snapshotAndBroadcast();
  }

  private operatorList(): OperatorList {
    const roID = this.mos?.snapshot().selectedRundownId ?? "";
    const ready = (id: string) =>
      (timecodeToFrames(this.clipDurations.get(id) ?? this.findInventoryClip(id)?.duration ?? "", this.settings.frameRate) ?? 0) > 0;
    if (this.listContext.mode === "manual")
      return {
        mode: "manual",
        roID: "",
        items: this.state.playlist.map((i) => ({
          id: i.id,
          commandId: this.commandIdForItem(i),
          channel: i.assignedChannel,
          online: i.online && ready(this.commandIdForItem(i)),
          hold: i.autoCueHold === true
        }))
      };
    return {
      mode: "newsroom",
      roID,
      items: this.newsroom.snapshot().items.map((i) => ({
        id: i.runtimeID,
        commandId: i.commandId,
        channel: i.assignedChannel,
        online: i.online && ready(i.commandId) && this.mos?.getObject?.(i.objID)?.objAir === "READY",
        hold: i.autoCueHold === true,
        skipped: i.skipped
      }))
    };
  }
  setListContext(value: unknown): void {
    const c = value as ListContext | null;
    if (!c || (c.mode !== "manual" && c.mode !== "newsroom") || typeof c.roID !== "string") throw new Error("Invalid list context");
    const next = { mode: c.mode, roID: c.mode === "manual" ? "" : c.roID };
    if (next.mode !== this.listContext.mode || next.roID !== this.listContext.roID) this.operator.cancel();
    this.listContext = next;
  }
  setGang(value: unknown, enabled: unknown): AppSnapshot {
    const channel = this.requireChannel(value, "Gang");
    if (channel) {
      if (enabled === true) this.gang.add(channel);
      else this.gang.delete(channel);
    }
    return this.snapshotAndBroadcast();
  }
  async seekChannel(value: unknown, frame: unknown, loadedPath: unknown): Promise<SeekResult> {
    const channel = this.requireChannel(value, "Seek");
    if (!channel) return { ok: false, message: "Invalid seek channel" };
    const player = this.players[channel],
      duration = timecodeToFrames(this.clipDurations.get(player.loadedPath) ?? "", this.settings.frameRate);
    if (
      typeof frame !== "number" ||
      !Number.isSafeInteger(frame) ||
      typeof loadedPath !== "string" ||
      loadedPath !== player.loadedPath ||
      duration === null ||
      duration <= 0 ||
      player.connection !== "connected" ||
      this.loops.feedback(channel).loopPending ||
      !this.loops.isLoadedClipConfirmed(channel, loadedPath) ||
      !this.openGear?.canSeek?.(channel, loadedPath, duration)
    ) {
      const message = "Seek unavailable: clip, duration or OGP positioning is not confirmed";
      this.setStatus("warn", message);
      this.broadcast();
      return { ok: false, message };
    }
    this.operator.cancel(channel);
    const target = Math.max(0, Math.min(duration - 1, frame));
    try {
      await this.openGear.seek(channel, loadedPath, target, duration);
      if (this.shuttingDown || this.players[channel].loadedPath !== loadedPath)
        return { ok: false, message: "Loaded clip changed or application closed during seek" };
      this.lastSnapshot ??= this.snapshot(false);
      const timecode = framesToTimecode(target, this.settings.frameRate);
      this.players[channel] = {
        ...this.players[channel],
        state: "cued",
        timecode,
        remaining: this.remainingFor(channel, timecode),
        seekRevision: this.revision + 1
      };
      this.syncPlaylistChannelState(channel, "cued");
      this.setStatus("info", `Seek confirmed on ${channel}: ${timecode} (stopped)`);
      // Publish the confirmed position before replying so the renderer can hand
      // its held target to a specific snapshot, never to an older clock sample.
      this.publishUpdate();
      return { ok: true, channel, loadedPath, frame: target, revision: this.revision };
    } catch (error) {
      const message = `Seek on ${channel}: ${error instanceof Error ? error.message : String(error)}`;
      if (!this.shuttingDown) this.setStatus("warn", message);
      this.broadcast();
      return { ok: false, message };
    }
  }
  setAutoCueHold(mode: unknown, id: unknown, enabled: unknown): AppSnapshot {
    if (typeof id !== "string" || (mode !== "manual" && mode !== "newsroom")) throw new Error("Invalid Auto item");
    if (mode === "manual")
      this.state = this.storage.saveState({
        ...this.state,
        playlist: this.state.playlist.map((i) => (i.id === id ? { ...i, autoCueHold: enabled === true } : i))
      });
    else this.newsroom.setAutoCueHold(id, enabled === true);
    this.operator.validate();
    return this.snapshotAndBroadcast();
  }
  autoAssign(value: unknown): AppSnapshot {
    const request = value as AutoAssignRequest | null;
    if (!request || (request.mode !== "manual" && request.mode !== "newsroom")) throw new Error("Invalid assignment request");
    const roID = this.mos?.snapshot().selectedRundownId ?? "";
    if (request.mode !== this.listContext.mode || (request.mode === "newsroom" && request.roID !== roID))
      throw new Error("List changed; reopen Auto-assign");
    const rows = request.mode === "manual" ? this.state.playlist : this.newsroom.snapshot().items.map((i) => ({ ...i, id: i.runtimeID }));
    if (request.token !== assignmentToken(rows)) throw new Error("List changed; reopen Auto-assign");
    const selected = request.mode === "manual" ? this.state.selectedItemId : this.newsroom.snapshot().selectedStoryId;
    if (request.startFromSelected && request.selectedItemId !== selected) throw new Error("Selection changed; reopen Auto-assign");
    const changes = planAssignments(rows, request);
    if (request.mode === "manual")
      this.saveState({
        ...this.state,
        playlist: this.state.playlist.map((i) => (changes.has(i.id) ? { ...i, assignedChannel: changes.get(i.id)!, state: "idle" } : i))
      });
    else {
      this.newsroom.assignBatch(changes);
      this.operator.validate();
    }
    this.setStatus("info", `Auto-assigned ${changes.size} items`);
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
      lastRundownError: "",
      objects: []
    };
  }
  private newsroomSnapshot(): AppSnapshot["newsroom"] {
    if (!this.newsroomDirty && this.newsroomCache) return this.newsroomCache;
    this.newsroomCache = shareEqual(this.newsroomCache ?? undefined, this.newsroom.snapshot());
    this.newsroomDirty = false;
    return this.newsroomCache;
  }
  private requestPriorityDuration(id: string): void {
    const exact = this.exactCommandIdFor(id);
    if (!exact || this.clipDurations.has(exact)) return;
    this.failedDurationRequests.delete(exact);
    this.durationQueue = this.durationQueue.filter((value) => value !== exact);
    if (!Object.values(this.pendingDurationByChannel).includes(exact)) this.durationQueue.unshift(exact);
    this.pumpDurationQueue();
  }
  private pushMosInventorySnapshot(): void {
    const next = this.mosInventoryBridge.snapshot(this.inventory, this.settings.triaIp, this.connectionRequested, this.settings.frameRate),
      old = this.lastMosInventory;
    if (
      old &&
      old.clips === next.clips &&
      old.complete === next.complete &&
      old.loading === next.loading &&
      old.frameRate === next.frameRate
    )
      return;
    this.lastMosInventory = next;
    this.mos?.updateInventorySnapshot?.(next);
  }

  private findInventoryClip(clipName: string): InventoryClip | null {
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
    const inventoryCommandId = this.findInventoryClip(value)?.commandId;
    if (inventoryCommandId) {
      return inventoryCommandId;
    }
    if (!value.trim()) {
      return "";
    }
    return /[\\/]/.test(value) ? normalizeClipCommandId(value) : value;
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

    // Cue-complete can remain set after eject; it does not prove an ID is loaded.
    const state = !this.players[channel].loadedPath ? "idle" : status.play ? "playing" : "cued";
    this.players[channel] = { ...this.players[channel], state };
    this.loops.status(channel, status.busy, status.loop, context);

    this.syncPlaylistChannelState(channel, state);
    this.operator.status(channel, status.play, status.busy);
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
    const frame = timecodeToFrames(timecode, this.settings.frameRate);
    const duration = timecodeToFrames(this.clipDurations.get(this.players[channel].loadedPath) ?? "", this.settings.frameRate);
    if (frame !== null && duration !== null) this.operator.position(channel, frame, duration);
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
    if (existing.loadedPath !== loadedCommandId) {
      this.operator.cancel(channel);
      this.openGear?.cancelSeek?.(channel);
      this.manualOwners.delete(channel);
    }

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
    this.operator.cancel(channel);
    this.openGear?.cancelSeek?.(channel);
    this.manualOwners.delete(channel);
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
    this.newsroom.syncChannelState(channel, state);
    const loadedPath = this.players[channel].loadedPath;
    this.state = this.storage.saveState({
      ...this.state,
      playlist: this.state.playlist.map((item) => {
        if (item.assignedChannel !== channel) {
          return item;
        }

        if (
          this.releasedManualItems.has(item.id) ||
          this.newsroom.owner(channel) ||
          !loadedPath ||
          !commandIdsMatch(this.commandIdForItem(item), loadedPath)
        ) {
          return item.state === "idle" ? item : { ...item, state: "idle" };
        }

        return item.state === state ? item : { ...item, state };
      })
    });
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
    this.pushMosInventorySnapshot();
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
