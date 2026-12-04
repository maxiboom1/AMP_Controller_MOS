// MOS-object runtime selectively adapted from 3.1.0; transport remains owned by the 4.x host.
import type {
  AppSettings,
  AppSnapshot,
  ChannelId,
  InventoryClip,
  MosItemState,
  MosRundownStory,
  MosRundownItem,
  NewsroomRundownItem,
  PlayerState,
  StatusMessage
} from "../shared/types.js";
import { commandIdsMatch, normalizeClipCommandId } from "./amp/ampDomain.js";
import { AMP, buildAmpStringCommand } from "./amp/ampProtocol.js";
import { isChannelId } from "../shared/channels.js";
import type { AppStorage } from "./storage.js";
import type { AppLogger } from "./logger.js";
import type { MosService } from "./mos/mosService.js";
import type { AmpClient } from "./amp/ampClient.js";
import type { LoopController } from "./loopController.js";
export interface NewsroomHost {
  played?: (channel: ChannelId, id: string) => void;
  settings: () => AppSettings;
  players: () => Record<ChannelId, PlayerState>;
  findClip: (value: string) => InventoryClip | null;
  syncPlaylist: (channel: ChannelId, state: PlayerState["state"]) => void;
  requestDuration: (channel: ChannelId, commandId: string) => void;
  status: (level: StatusMessage["level"], text: string) => void;
  snapshot: () => AppSnapshot;
}
interface NewsroomItemRuntime {
  roID: string;
  runtimeID: string;
  storyID: string;
  itemID: string;
  objID: string;
  loop: boolean;
  autoCueHold: boolean;
  assignedChannel: ChannelId | null;
  state: PlayerState["state"];
}
interface NewsroomEntry {
  roID: string;
  runtimeID: string;
  story: MosRundownStory;
  item: MosRundownItem;
}
export class NewsroomController {
  private newsroomSelectedStoryId: string | null = null;
  private mosItemState: MosItemState = {};
  private newsroomRuntime = new Map<string, NewsroomItemRuntime>();
  private warnedMultipleMosStories = new Set<string>();
  private newsroomOwnerByChannel: Record<ChannelId, string | null> = {
    A: null,
    B: null,
    C: null,
    D: null
  };
  constructor(
    private host: NewsroomHost,
    private storage: AppStorage,
    private amp: AmpClient,
    private loops: LoopController,
    private logger: AppLogger,
    private mos?: MosService
  ) {
    this.mosItemState = storage.getMosItemState?.() ?? {};
  }
  private get settings() {
    return this.host.settings();
  }
  private get players() {
    return this.host.players();
  }
  private setStatus(level: StatusMessage["level"], text: string) {
    this.host.status(level, text);
  }
  private snapshotAndBroadcast() {
    return this.host.snapshot();
  }
  private findInventoryClipForNewsroom(name: string) {
    return this.host.findClip(name);
  }
  private syncPlaylistChannelState(channel: ChannelId, state: PlayerState["state"]) {
    this.host.syncPlaylist(channel, state);
  }
  private requestDuration(channel: ChannelId, id: string) {
    this.host.requestDuration(channel, id);
  }
  private releaseOwnership(runtime: NewsroomItemRuntime): void {
    const channel = runtime.assignedChannel;
    if (channel && this.newsroomOwnerByChannel[channel] === runtime.runtimeID) {
      this.newsroomOwnerByChannel[channel] = null;
      if (this.loops.feedback(channel).loopPending) this.loops.reset(channel);
    }
  }
  private requireChannel(value: unknown, action: string): ChannelId | null {
    if (isChannelId(value)) return value;
    this.setStatus("warn", action + ": invalid channel");
    return null;
  }
  selectNewsroomStory(storyID: unknown): AppSnapshot {
    const safeStoryID = this.safeStoryID(storyID);
    this.syncFromMos();
    if (safeStoryID && this.findNewsroomEntry(safeStoryID)) {
      this.newsroomSelectedStoryId = safeStoryID;
    }
    return this.snapshotAndBroadcast();
  }
  cueNewsroomStory(storyID: unknown): AppSnapshot {
    const safeStoryID = this.safeStoryID(storyID);
    this.syncFromMos();
    const entry = this.findNewsroomEntry(safeStoryID);
    const item = entry ? this.newsroomItemForEntry(entry) : null;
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
      this.players[channel] = {
        ...this.players[channel],
        currentClip: item.clipName,
        loadedPath: item.commandId,
        state: "cued"
      };
      this.setNewsroomStoryState(item.runtimeID, "cued");
      this.syncPlaylistChannelState(channel, "cued");
      this.loops.cue(channel, item.commandId, item.loop);
      this.setStatus("info", `Cue sent: ${item.clipName} on ${channel}`);
    }

    return this.snapshotAndBroadcast();
  }
  playNewsroomStory(storyID: unknown): AppSnapshot {
    const safeStoryID = this.safeStoryID(storyID);
    this.syncFromMos();
    const entry = this.findNewsroomEntry(safeStoryID);
    const item = entry ? this.newsroomItemForEntry(entry) : null;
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
      if (this.players[channel].loadedPath !== item.commandId) return this.snapshotAndBroadcast();
    }

    if (this.amp.send(channel, AMP.PLAY, `play ${item.clipName}`)) {
      this.players[channel] = {
        ...this.players[channel],
        currentClip: item.clipName,
        loadedPath: item.commandId,
        state: "playing"
      };
      this.setNewsroomStoryState(item.runtimeID, "playing");
      this.syncPlaylistChannelState(channel, "playing");
      this.requestDuration(channel, item.commandId);
      this.host.played?.(channel, item.runtimeID);
      this.setStatus("info", `Playing ${item.clipName} on ${channel}`);
      const rows = this.visibleNewsroomEntries();
      const next = rows[rows.findIndex((row) => row.runtimeID === item.runtimeID) + 1];
      if (next) this.newsroomSelectedStoryId = next.runtimeID;
    }

    return this.snapshotAndBroadcast();
  }
  setNewsroomStoryLoop(storyID: unknown, enabled: unknown): AppSnapshot {
    const safeStoryID = this.safeStoryID(storyID);
    this.syncFromMos();
    const runtime = this.runtimeForStoryID(safeStoryID);
    if (runtime) {
      runtime.loop = enabled === true;
      this.persistNewsroomPreference(runtime);
      const player = runtime.assignedChannel ? this.players[runtime.assignedChannel] : null;
      if (runtime.assignedChannel && this.newsroomOwnerByChannel[runtime.assignedChannel] === runtime.runtimeID && player?.loadedPath)
        this.loops.request(runtime.assignedChannel, runtime.loop);
    }
    const entry = this.findNewsroomEntry(safeStoryID);
    const label = entry?.item.objSlug || entry?.story.storySlug || safeStoryID;
    this.setStatus("info", enabled === true ? `Loop enabled for ${label}` : `Loop disabled for ${label}`);
    return this.snapshotAndBroadcast();
  }
  assignNewsroomStoryChannel(storyID: unknown, channelValue: unknown): AppSnapshot {
    const safeStoryID = this.safeStoryID(storyID);
    const channel = this.requireChannel(channelValue, "Newsroom channel assignment");
    if (!channel) {
      return this.snapshotAndBroadcast();
    }

    this.syncFromMos();
    const runtime = this.runtimeForStoryID(safeStoryID);
    const entry = this.findNewsroomEntry(safeStoryID);
    if (runtime && entry) {
      const previousChannel = runtime.assignedChannel;
      const nextChannel = runtime.assignedChannel === channel ? null : channel;
      if (runtime.state !== "idle" && previousChannel !== nextChannel) {
        this.publishRuntimeStatus(runtime, "STOP");
        runtime.state = "idle";
      }
      this.releaseOwnership(runtime);
      runtime.assignedChannel = nextChannel;
      this.persistNewsroomPreference(runtime);
      this.newsroomSelectedStoryId = safeStoryID;
      this.publishRuntimeStatus(runtime);
      this.setStatus(
        "info",
        `${this.newsroomClipName(entry) || entry.story.storySlug || safeStoryID} assigned to ${runtime.assignedChannel ?? "-"}`
      );
    }
    return this.snapshotAndBroadcast();
  }
  setAutoCueHold(id: string, enabled: boolean): void {
    const runtime = this.runtimeForStoryID(id);
    if (runtime) {
      runtime.autoCueHold = enabled;
      this.persistNewsroomPreference(runtime);
    }
  }
  owner(channel: ChannelId): string | null {
    return this.newsroomOwnerByChannel[channel];
  }
  assignBatch(changes: Map<string, ChannelId>): void {
    const pending: Array<{ runtime: NewsroomItemRuntime; channel: ChannelId; active: boolean }> = [];
    const preferences: MosItemState = { ...this.mosItemState };
    for (const [id, channel] of changes) {
      const runtime = this.runtimeForStoryID(id);
      if (!runtime || runtime.assignedChannel === channel) continue;
      pending.push({ runtime, channel, active: runtime.state !== "idle" });
      preferences[runtime.roID] = {
        ...preferences[runtime.roID],
        [runtime.runtimeID]: {
          loop: runtime.loop,
          assignedChannel: channel,
          ...(runtime.autoCueHold ? { autoCueHold: true } : {})
        }
      };
    }
    if (!pending.length) return;
    // Persist one complete batch before changing ownership or publishing observers.
    this.mosItemState = this.storage.saveMosItemState(preferences);
    for (const { runtime, channel } of pending) {
      this.releaseOwnership(runtime);
      runtime.state = "idle";
      runtime.assignedChannel = channel;
    }
    for (const { runtime, active } of pending) {
      if (active) this.publishRuntimeStatus(runtime, "STOP");
      this.publishRuntimeStatus(runtime);
    }
  }
  snapshot(): AppSnapshot["newsroom"] {
    this.syncFromMos();
    const items = this.visibleNewsroomEntries().flatMap((entry) => {
      const item = this.newsroomItemForEntry(entry);
      return item ? [item] : [];
    });
    const selectedStoryId =
      this.newsroomSelectedStoryId && items.some((item) => item.runtimeID === this.newsroomSelectedStoryId)
        ? this.newsroomSelectedStoryId
        : null;

    return {
      selectedStoryId,
      items
    };
  }
  private reconciling = false;
  syncFromMos(): void {
    if (this.reconciling) return;
    this.reconciling = true;
    try {
      const mosStatus = this.mos?.snapshot();
      const selectedRoID = mosStatus?.selectedRundownId.trim() ?? "";
      const activeRundowns =
        this.mos?.activeRundowns?.() ??
        (selectedRoID
          ? [{ roID: selectedRoID, roSlug: mosStatus?.selectedRundownSlug ?? selectedRoID, stories: mosStatus?.rundownStories ?? [] }]
          : []);

      for (const rundown of activeRundowns) {
        for (const story of rundown.stories) {
          if ((story.items ?? []).length <= 1) {
            continue;
          }
          const warningKey = JSON.stringify([rundown.roID, story.storyID]);
          if (!this.warnedMultipleMosStories.has(warningKey)) {
            this.warnedMultipleMosStories.add(warningKey);
            void this.logger.write(
              "WARN",
              "Story contains multiple MOS objects",
              {
                roID: rundown.roID,
                storyID: story.storyID,
                itemCount: (story.items ?? []).length
              },
              "mos"
            );
          }
        }
        const entries = this.newsroomEntriesFor(rundown.roID, rundown.stories);
        const runtimeIDs = new Set(entries.map((entry) => entry.runtimeID));
        const loadingRundown = mosStatus?.loadingRundownId === rundown.roID;
        if (!loadingRundown) {
          for (const [key, runtime] of this.newsroomRuntime) {
            if (runtime.roID === rundown.roID && !runtimeIDs.has(runtime.runtimeID)) {
              this.releaseOwnership(runtime);
              this.newsroomRuntime.delete(key);
            }
          }
          this.pruneNewsroomPreferences(rundown.roID, runtimeIDs);
        }

        for (const entry of entries) {
          const runtime = this.runtimeForEntry(entry);
          if (!runtime) {
            continue;
          }
          this.reconcileNewsroomRuntimeState(entry, runtime);
          this.publishRuntimeStatus(runtime);
        }
      }

      const selectedRuntimeIDs = new Set(this.newsroomEntries().map((entry) => entry.runtimeID));
      if (this.newsroomSelectedStoryId && !selectedRuntimeIDs.has(this.newsroomSelectedStoryId)) {
        this.newsroomSelectedStoryId = null;
      }
    } finally {
      this.reconciling = false;
    }
  }
  private newsroomStories(): MosRundownStory[] {
    return this.mos?.snapshot().rundownStories ?? [];
  }
  private newsroomEntries(): NewsroomEntry[] {
    return this.newsroomEntriesFor(this.currentNewsroomRundownId(), this.newsroomStories());
  }
  private newsroomEntriesFor(roID: string, stories: MosRundownStory[]): NewsroomEntry[] {
    if (!roID) {
      return [];
    }
    return stories.flatMap((story) =>
      (story.items ?? []).map((item) => ({
        roID,
        runtimeID: `mos-object:${JSON.stringify([roID, story.storyID, item.itemID, item.objID])}`,
        story,
        item
      }))
    );
  }
  private visibleNewsroomEntries(): NewsroomEntry[] {
    return this.newsroomEntries().filter((entry) => this.settings.showSkippedStories || !entry.story.skipped);
  }
  private newsroomItemForEntry(entry: NewsroomEntry): NewsroomRundownItem | null {
    const { story, item: mosItem } = entry;
    if (!story.storyID) {
      return null;
    }

    const runtime = this.runtimeForEntry(entry);
    if (!runtime) {
      return null;
    }

    const clipName = this.newsroomClipName(entry);
    const clip = this.findInventoryClipForNewsroom(clipName);
    const online = Boolean(clip?.online);
    const commandId = clip?.commandId ?? normalizeClipCommandId(clipName);
    const validationWarning =
      (story.items ?? []).length > 1
        ? `Story contains ${(story.items ?? []).length} MOS objects; the operational rule is one object per story.`
        : undefined;
    return {
      runtimeID: entry.runtimeID,
      storyID: story.storyID,
      itemID: mosItem.itemID,
      objID: mosItem.objID,
      storySlug: story.storySlug,
      skipped: story.skipped === true,
      item: story.storyNum,
      clipName,
      commandId,
      online,
      loop: runtime.loop,
      autoCueHold: runtime.autoCueHold,
      loopFeedback:
        runtime.assignedChannel &&
        this.newsroomOwnerByChannel[runtime.assignedChannel] === runtime.runtimeID &&
        this.loops.matches(this.players[runtime.assignedChannel].loadedPath, commandId)
          ? this.loops.feedback(runtime.assignedChannel)
          : undefined,
      assignedChannel: runtime.assignedChannel,
      state: runtime.state,
      validationWarning
    };
  }
  private runtimeForEntry(entry: NewsroomEntry): NewsroomItemRuntime | null {
    const { story, item } = entry;
    const roID = entry.roID;
    if (!roID || !story.storyID) {
      return null;
    }
    const key = this.newsroomRuntimeKey(roID, entry.runtimeID);
    const existing = this.newsroomRuntime.get(key);
    if (existing) {
      return existing;
    }

    const preference = this.mosItemState[roID]?.[entry.runtimeID];
    const runtime: NewsroomItemRuntime = {
      roID,
      runtimeID: entry.runtimeID,
      storyID: story.storyID,
      itemID: item.itemID,
      objID: item.objID,
      loop: preference?.loop ?? false,
      autoCueHold: preference?.autoCueHold ?? false,
      assignedChannel: preference?.assignedChannel ?? null,
      state: "idle"
    };
    this.newsroomRuntime.set(key, runtime);
    return runtime;
  }
  private runtimeForStoryID(storyID: string): NewsroomItemRuntime | null {
    const entry = this.findNewsroomEntry(storyID);
    return entry ? this.runtimeForEntry(entry) : null;
  }
  private currentNewsroomRundownId(): string {
    return this.mos?.snapshot().selectedRundownId.trim() ?? "";
  }
  private newsroomRuntimeKey(roID: string, runtimeID: string): string {
    return JSON.stringify([roID, runtimeID]);
  }
  private persistNewsroomPreference(runtime: NewsroomItemRuntime): void {
    const next: MosItemState = { ...this.mosItemState };
    const stories = { ...(next[runtime.roID] ?? {}) };
    if (runtime.loop || runtime.assignedChannel || runtime.autoCueHold) {
      stories[runtime.runtimeID] = {
        loop: runtime.loop,
        ...(runtime.autoCueHold ? { autoCueHold: true } : {}),
        assignedChannel: runtime.assignedChannel
      };
    } else {
      delete stories[runtime.runtimeID];
    }

    if (Object.keys(stories).length > 0) {
      next[runtime.roID] = stories;
    } else {
      delete next[runtime.roID];
    }
    this.mosItemState = this.storage.saveMosItemState(next);
  }
  private pruneNewsroomPreferences(roID: string, runtimeIDs: Set<string>): void {
    const existing = this.mosItemState[roID];
    if (!existing) {
      return;
    }

    const stories = Object.fromEntries(Object.entries(existing).filter(([runtimeID]) => runtimeIDs.has(runtimeID)));
    if (Object.keys(stories).length === Object.keys(existing).length) {
      return;
    }

    const next: MosItemState = { ...this.mosItemState };
    if (Object.keys(stories).length > 0) {
      next[roID] = stories;
    } else {
      delete next[roID];
    }
    this.mosItemState = this.storage.saveMosItemState(next);
  }
  removeRundown(roID: string): void {
    const next: MosItemState = { ...this.mosItemState };
    delete next[roID];
    this.mosItemState = this.storage.saveMosItemState(next);
    for (const [key, runtime] of this.newsroomRuntime) {
      if (runtime.roID === roID) {
        this.releaseOwnership(runtime);
        this.newsroomRuntime.delete(key);
      }
    }
  }
  private reconcileNewsroomRuntimeState(entry: NewsroomEntry, runtime: NewsroomItemRuntime): void {
    const channel = runtime.assignedChannel;
    const player = channel ? this.players[channel] : null;
    const clipName = this.newsroomClipName(entry);
    const commandId = normalizeClipCommandId(this.findInventoryClipForNewsroom(clipName)?.commandId ?? clipName);
    if (
      channel &&
      this.newsroomOwnerByChannel[channel] === runtime.runtimeID &&
      player?.loadedPath &&
      commandId &&
      commandIdsMatch(commandId, player.loadedPath)
    ) {
      runtime.state = player.state;
      return;
    }

    this.releaseOwnership(runtime);
    runtime.state = "idle";
  }
  private findNewsroomEntry(runtimeID: string): NewsroomEntry | null {
    return (
      this.newsroomEntries().find((entry) => entry.runtimeID === runtimeID) ??
      this.mos
        ?.activeRundowns?.()
        .flatMap((ro) => this.newsroomEntriesFor(ro.roID, ro.stories))
        .find((entry) => entry.runtimeID === runtimeID) ??
      null
    );
  }
  private newsroomClipName(entry: NewsroomEntry): string {
    return this.mos?.getObject(entry.item.objID)?.objSlug || entry.item.objSlug;
  }
  private safeStoryID(value: unknown): string {
    if (typeof value === "string" || typeof value === "number") {
      return String(value).trim();
    }
    if (value && typeof value === "object" && !Array.isArray(value)) {
      const runtimeID = (value as { runtimeID?: unknown }).runtimeID;
      return typeof runtimeID === "string" ? runtimeID.trim() : "";
    }
    return "";
  }
  syncChannelState(channel: ChannelId, state: PlayerState["state"]): void {
    const loadedPath = this.players[channel].loadedPath;
    // A matching clip can also be loaded from Manual or an external operator.
    // Only an explicit operation on this runtime establishes its MOS ownership.
    const ownerID = this.newsroomOwnerByChannel[channel];

    if (!ownerID) {
      return;
    }
    const entry = this.findNewsroomEntry(ownerID);
    const runtime = entry ? this.runtimeForEntry(entry) : null;
    if (!entry || !runtime || runtime.assignedChannel !== channel) {
      this.newsroomOwnerByChannel[channel] = null;
      return;
    }

    if (state === "idle") {
      const stopped = runtime.state !== "idle";
      runtime.state = "idle";
      this.newsroomOwnerByChannel[channel] = null;
      if (stopped) {
        this.publishRuntimeStatus(runtime, "STOP");
      }
      this.publishRuntimeStatus(runtime);
      return;
    }

    const clipName = this.newsroomClipName(entry);
    const commandId = normalizeClipCommandId(this.findInventoryClipForNewsroom(clipName)?.commandId ?? clipName);
    if (!loadedPath || !commandId || !commandIdsMatch(commandId, loadedPath)) {
      const stopped = runtime.state !== "idle";
      runtime.state = "idle";
      this.newsroomOwnerByChannel[channel] = null;
      if (stopped) {
        this.publishRuntimeStatus(runtime, "STOP");
      }
      this.publishRuntimeStatus(runtime);
      return;
    }

    runtime.state = state;
    this.publishRuntimeStatus(runtime);
  }
  releaseChannel(channel: ChannelId): void {
    const ownerID = this.newsroomOwnerByChannel[channel];
    const runtime = [...this.newsroomRuntime.values()].find((entry) => entry.runtimeID === ownerID);
    if (!runtime) return;
    const stopped = runtime.state !== "idle";
    runtime.state = "idle";
    this.releaseOwnership(runtime);
    if (stopped) this.publishRuntimeStatus(runtime, "STOP");
    this.publishRuntimeStatus(runtime);
  }
  private setNewsroomStoryState(storyID: string, state: PlayerState["state"]): void {
    const target = this.runtimeForStoryID(storyID);
    if (!target) {
      return;
    }

    target.state = state;
    const targetChannel = target.assignedChannel;
    let stoppedOwner: NewsroomItemRuntime | undefined;
    if (state !== "idle" && targetChannel) {
      const previousOwnerID = this.newsroomOwnerByChannel[targetChannel];
      if (previousOwnerID && previousOwnerID !== target.runtimeID) {
        const previousOwner = [...this.newsroomRuntime.values()].find((runtime) => runtime.runtimeID === previousOwnerID);
        if (previousOwner && previousOwner.state !== "idle") {
          previousOwner.state = "idle";
          stoppedOwner = previousOwner;
        }
      }
      this.newsroomOwnerByChannel[targetChannel] = target.runtimeID;
    }

    if (state === "idle" && targetChannel && this.newsroomOwnerByChannel[targetChannel] === target.runtimeID) {
      this.newsroomOwnerByChannel[targetChannel] = null;
    }
    // Publishing MOS feedback synchronously notifies observers. The player, item
    // and channel owner must already agree before any old or new status is sent.
    if (stoppedOwner) {
      this.publishRuntimeStatus(stoppedOwner, "STOP");
      this.publishRuntimeStatus(stoppedOwner);
    }
    if (state === "idle") {
      this.publishRuntimeStatus(target, "STOP");
      this.publishRuntimeStatus(target);
    } else {
      this.publishRuntimeStatus(target);
    }
  }
  private publishRuntimeStatus(runtime: NewsroomItemRuntime, forcedStatus?: "NOT READY" | "READY" | "CUE" | "PLAY" | "STOP"): void {
    if (!runtime.itemID || !runtime.objID) {
      return;
    }
    const object = this.mos?.getObject(runtime.objID);
    const status =
      forcedStatus ??
      (runtime.state === "playing"
        ? "PLAY"
        : runtime.state === "cued"
          ? "CUE"
          : object?.objAir === "READY" && object.objDur > 0
            ? "READY"
            : "NOT READY");
    this.mos?.publishItemStatus({
      roID: runtime.roID,
      storyID: runtime.storyID,
      itemID: runtime.itemID,
      objID: runtime.objID,
      status,
      itemChannel: runtime.assignedChannel
    });
  }
  private getNewsroomInhibitReason(item: NewsroomRundownItem | null): string | null {
    if (!item) {
      return "No newsroom story selected";
    }
    if (!item.clipName.trim()) {
      return "Cue/play inhibited: MOS object clip ID is empty";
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
}
