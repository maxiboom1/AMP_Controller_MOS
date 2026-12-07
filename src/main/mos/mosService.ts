import { createHash, randomUUID } from "node:crypto";
import type {
  AppSettings,
  ChannelId,
  InventoryClip,
  MosActiveRundown,
  MosDebugEntry,
  MosInventorySnapshot,
  MosObjectRecord,
  MosOperationReceipt,
  MosRundownStory,
  MosRundownSummary,
  MosStatus
} from "../../shared/types.js";
import { timecodeToFrames } from "../../shared/timecode.js";
import { isChannelId } from "../../shared/channels.js";
import type { AppLogger } from "../logger.js";
import { MosAckQueue } from "./mosAckQueue.js";
import { MosEndpoint } from "./mosEndpoint.js";
import { MosObjectCatalogService, normalizeClipID, type MosMediaStatePersistence } from "./mosObjectCatalog.js";
import { applyRundownEvent } from "./mosRundownEvents.js";
import {
  hasRundownItemPayload,
  parseRundownListAll,
  parseRundownReplace,
  parseRundownStories,
  parseRundownStorySend
} from "./mosRundownParser.js";
import { rundownCreateRecoveryStories, rundownRecoveryInputs } from "./mosRundownRecovery.js";
import { MosRouter } from "./mosRouter.js";
import {
  buildMosAck,
  buildMosListAll,
  buildMosObj,
  buildRoElementStat,
  buildRoReq,
  buildRoReqAll,
  findRoID,
  getMosMessageBody
} from "./mosXml.js";
import type { MosEndpointName, MosEndpointStatusUpdate } from "./mosTypes.js";

const defaultEndpoint = {
  state: "disconnected" as const,
  lastMessage: ""
};

export class MosService {
  private status: MosStatus = {
    mediaClient: { ...defaultEndpoint },
    mediaListener: { ...defaultEndpoint },
    rundownClient: { ...defaultEndpoint },
    rundownListener: { ...defaultEndpoint },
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
  private endpoints: Record<MosEndpointName, MosEndpoint>;
  private router: MosRouter;
  private statusListeners = new Set<() => void>();
  private rundownStoryCache = new Map<string, { roSlug: string; stories: MosRundownStory[] }>();
  private messageID = 1;
  private connected = false;
  private closing = false;
  private availabilitySuspended = false;
  private availabilityPreparation: Promise<void> | null = null;
  private pendingAutoRundownRequest = false;
  private catalog: MosObjectCatalogService;
  private mediaQueue: MosAckQueue;
  private rundownQueue: MosAckQueue;
  private publishedElementState = new Map<string, string>();
  private inventorySnapshot: MosInventorySnapshot = { loading: false, complete: false, clips: [], frameRate: 25 };
  private durationNeededListeners = new Set<(commandId: string) => void>();
  private requestedDurations = new Set<string>();
  private deletionMessageObjIDs = new Map<string, string>();
  private objectMessageKeys = new Map<string, string>();
  private recoveryError = "";
  private pendingRecoveryObjects = new Set<string>();

  constructor(
    private settings: AppSettings,
    private logger: AppLogger,
    catalogPersistence?: MosMediaStatePersistence
  ) {
    this.catalog = new MosObjectCatalogService(catalogPersistence);
    this.router = new MosRouter(logger, {
      settings: () => this.settings.mos,
      nextMessageID: () => this.messageID++,
      recordDebug: (entry) => this.recordDebug(entry)
    });
    this.endpoints = this.createEndpoints();
    this.mediaQueue = new MosAckQueue(
      (rawXml) => this.sendOnMediaSocket(rawXml).sent,
      Math.max(1000, this.settings.mos.reconnectMs),
      3,
      (message) => this.queueFailed("media", message.messageType, message.messageID)
    );
    this.rundownQueue = new MosAckQueue(
      (rawXml) => this.sendOnRundownSocket(rawXml).sent,
      Math.max(1000, this.settings.mos.reconnectMs),
      3,
      (message) => this.queueFailed("rundown", message.messageType, message.messageID)
    );
    this.status.objects = this.catalog.all();
  }

  onStatus(listener: () => void): () => void {
    this.statusListeners.add(listener);
    return () => this.statusListeners.delete(listener);
  }

  onDurationNeeded(listener: (commandId: string) => void): () => void {
    this.durationNeededListeners.add(listener);
    return () => this.durationNeededListeners.delete(listener);
  }

  updateInventorySnapshot(snapshot: MosInventorySnapshot): void {
    this.inventorySnapshot = {
      loading: snapshot.loading,
      complete: snapshot.complete,
      clips: snapshot.clips.map((clip) => ({ ...clip })),
      frameRate: Math.max(1, snapshot.frameRate)
    };
    if (!snapshot.complete || this.availabilitySuspended) {
      return;
    }
    for (const object of this.catalog.active()) {
      const media = this.resolveMediaState(object.objSlug, object.objTB);
      const updated = this.catalog.setMediaState(object.objID, media.objAir, media.objDur);
      if (updated) {
        this.publishObject(updated);
      }
    }
    this.status.objects = this.catalog.all();
    this.notify();
  }

  activeRundowns(): MosActiveRundown[] {
    return this.status.availableRundowns.flatMap((rundown) => {
      const cached = rundown.online ? this.rundownStoryCache.get(rundown.roID) : null;
      return cached ? [{ roID: rundown.roID, roSlug: cached.roSlug || rundown.roSlug, stories: [...cached.stories] }] : [];
    });
  }

  updateSettings(settings: AppSettings): void {
    const wasConnected = this.connected;
    if (wasConnected) {
      this.disconnect();
    }
    this.settings = settings;
    this.endpoints = this.createEndpoints();
    if (wasConnected) {
      this.connect();
    }
  }

  connect(): void {
    if (this.connected && this.closing) return;
    this.closing = false;
    this.availabilitySuspended = false;
    this.availabilityPreparation = null;
    this.publishedElementState.clear();
    if (this.inventorySnapshot.complete && !this.inventorySnapshot.loading) {
      this.updateInventorySnapshot(this.inventorySnapshot);
    } else {
      for (const object of this.catalog.active()) {
        this.catalog.setMediaState(object.objID, "NOTREADY", object.objDur);
      }
    }
    this.connected = true;
    this.pendingAutoRundownRequest = true;
    this.status.lastError = "";
    this.status.lastRundownReceivedType = "";
    this.status.lastRundownReceivedAt = "";
    for (const endpoint of Object.values(this.endpoints)) {
      endpoint.start();
    }
    void this.logger.write("INFO", "MOS service started", this.settings.mos, "mos");
    this.notify();
  }

  disconnect(): void {
    this.connected = false;
    this.status.lastRundownReceivedType = "";
    this.status.lastRundownReceivedAt = "";
    for (const endpoint of Object.values(this.endpoints)) {
      endpoint.stop();
    }
    this.mediaQueue.setWritable(false);
    this.rundownQueue.setWritable(false);
    this.mediaQueue.clear();
    this.rundownQueue.clear();
    this.objectMessageKeys.clear();
    this.deletionMessageObjIDs.clear();
    void this.logger.write("INFO", "MOS service stopped", undefined, "mos");
    this.notify();
  }

  requestRundowns(): boolean {
    const messageID = this.messageID++;
    const rawXml = buildRoReqAll(this.settings.mos, messageID);
    const { endpointName: sentEndpoint, sent } = this.sendOnRundownSocket(rawXml);
    void this.logger.write(
      sent ? "TX" : "WARN",
      "MOS roReqAll request",
      {
        endpoint: sentEndpoint,
        messageID,
        sent
      },
      "mos"
    );
    this.recordDebug({
      direction: "TX",
      endpoint: sentEndpoint,
      messageType: "roReqAll",
      messageID: String(messageID),
      roID: null,
      rawXml
    });
    if (!sent) {
      this.status.lastError = "roReqAll failed: no active rundown socket";
      this.status.lastRundownError = this.status.lastError;
    } else {
      this.status.lastRundownError = "";
    }
    this.notify();
    return sent;
  }

  loadRundown(roID: string): boolean {
    const safeRoID = roID.trim();
    if (!safeRoID) {
      this.status.lastRundownError = "Cannot load rundown: missing roID";
      this.notify();
      return false;
    }

    const rundown = this.status.availableRundowns.find((entry) => entry.roID === safeRoID);
    if (rundown && !rundown.online) {
      return this.restoreOfflineRundown(safeRoID, rundown.roSlug);
    }

    this.cacheSelectedRundown();
    const cached = this.rundownStoryCache.get(safeRoID);
    const messageID = this.messageID++;
    const rawXml = buildRoReq(this.settings.mos, safeRoID, messageID);
    const { endpointName, sent } = this.sendOnRundownSocket(rawXml);

    this.status.loadingRundownId = sent ? safeRoID : "";
    this.status.selectedRundownId = safeRoID;
    this.status.selectedRundownSlug = cached?.roSlug || rundown?.roSlug || safeRoID;
    this.status.rundownStories = cached ? [...cached.stories] : [];
    this.status.lastRundownError = sent ? "" : "roReq failed: no active rundown socket";
    this.recordDebug({
      direction: "TX",
      endpoint: endpointName,
      messageType: "roReq",
      messageID: String(messageID),
      roID: safeRoID,
      rawXml
    });
    void this.logger.write(
      sent ? "TX" : "WARN",
      "MOS roReq request",
      {
        endpoint: endpointName,
        messageID,
        roID: safeRoID,
        sent
      },
      "mos"
    );
    this.notify();
    return sent;
  }

  removeOfflineRundown(roID: string): boolean {
    const safeRoID = roID.trim();
    const rundown = this.status.availableRundowns.find((entry) => entry.roID === safeRoID);
    if (!safeRoID || !rundown) {
      this.status.lastRundownError = "Cannot remove rundown: missing offline rundown";
      this.notify();
      return false;
    }
    if (rundown.online) {
      this.status.lastRundownError = "Cannot remove rundown while it is online";
      this.notify();
      return false;
    }

    this.status.availableRundowns = this.status.availableRundowns.filter((entry) => entry.roID !== safeRoID);
    this.rundownStoryCache.delete(safeRoID);
    if (this.status.selectedRundownId === safeRoID) {
      this.status.selectedRundownId = "";
      this.status.selectedRundownSlug = "";
      this.status.rundownStories = [];
      this.status.loadingRundownId = "";
    }
    this.status.lastRundownError = "";
    this.notify();
    return true;
  }

  publishItemStatus(input: {
    roID: string;
    storyID: string;
    itemID: string;
    objID: string;
    status: "NOT READY" | "READY" | "CUE" | "PLAY" | "STOP";
    itemChannel: ChannelId | null;
  }): boolean {
    if (this.closing && input.status !== "NOT READY") return false;
    if (!input.roID || !input.storyID || !input.itemID || !input.objID) {
      return false;
    }
    const stateKey = JSON.stringify([input.roID, input.storyID, input.itemID, input.objID]);
    const state = JSON.stringify([input.status, input.itemChannel ?? ""]);
    if (this.publishedElementState.get(stateKey) === state) {
      return false;
    }
    this.publishedElementState.set(stateKey, state);
    const messageID = String(this.messageID++);
    const rawXml = buildRoElementStat(this.settings.mos, input, messageID);
    const queued = this.rundownQueue.enqueue({
      messageID,
      messageType: "roElementStat",
      rawXml,
      dedupeKey: `roElementStat:${stateKey}`
    });
    if (queued) {
      this.recordDebug({
        direction: "TX",
        endpoint: this.preferredRundownEndpointName(),
        messageType: "roElementStat",
        messageID,
        roID: input.roID,
        rawXml
      });
      void this.logger.write(
        "TX",
        `MOS roElementStat ${input.status}`,
        { messageID, roID: input.roID, storyID: input.storyID, itemID: input.itemID, objID: input.objID, rawXml },
        "mos"
      );
    }
    return queued;
  }

  reconcileInventory(clips: InventoryClip[], frameRate: number): void {
    this.updateInventorySnapshot({ loading: false, complete: true, clips, frameRate });
  }

  getObject(objID: string): MosObjectRecord | null {
    return this.catalog.get(objID);
  }

  private resolveMediaState(objSlug: string, objTB: number): { objAir: "READY" | "NOTREADY"; objDur: number } {
    if (!this.inventorySnapshot.complete || this.inventorySnapshot.loading) return { objAir: "NOTREADY", objDur: 0 };
    const normalized = normalizeClipID(objSlug);
    const clip = this.inventorySnapshot.clips.find((candidate) =>
      [candidate.commandId, candidate.name, candidate.fullPath, `${candidate.folder}/${candidate.name}`].some(
        (value) => normalizeClipID(value) === normalized
      )
    );
    const frames = clip?.duration ? timecodeToFrames(clip.duration, this.inventorySnapshot.frameRate) : null;
    if (clip?.online && frames !== null && frames > 0) {
      this.requestedDurations.delete(normalized);
      return {
        objAir: "READY",
        objDur: Math.round((frames * objTB) / this.inventorySnapshot.frameRate)
      };
    }
    if (clip?.online && !clip.duration && !this.requestedDurations.has(normalized)) {
      this.requestedDurations.add(normalized);
      const requestedSnapshot = this.inventorySnapshot;
      for (const listener of this.durationNeededListeners) {
        listener(clip.commandId || clip.name);
      }
      // A synchronous duration provider may already have published fresh inventory.
      if (requestedSnapshot !== this.inventorySnapshot) return this.resolveMediaState(objSlug, objTB);
    }
    return { objAir: "NOTREADY", objDur: 0 };
  }

  prepareForShutdown(): Promise<void> {
    return this.prepareForDisconnect();
  }

  prepareForDisconnect(): Promise<void> {
    if (this.availabilityPreparation) return this.availabilityPreparation;
    this.closing = true;
    this.availabilitySuspended = true;
    this.availabilityPreparation = this.sendUnavailableStatuses();
    return this.availabilityPreparation;
  }

  private async sendUnavailableStatuses(): Promise<void> {
    const updates = new Map<string, Parameters<MosService["publishItemStatus"]>[0]>();
    for (const rundown of this.activeRundowns()) {
      for (const story of rundown.stories) {
        for (const item of story.items ?? []) {
          if (
            !story.storyID ||
            !item.itemID ||
            !item.objID ||
            item.mosID.trim().toLowerCase() !== this.settings.mos.mosID.trim().toLowerCase()
          )
            continue;
          const key = JSON.stringify([rundown.roID, story.storyID, item.itemID, item.objID]);
          const previous = this.publishedElementState.get(key);
          const channel: unknown = previous ? JSON.parse(previous)[1] : null;
          updates.set(key, {
            roID: rundown.roID,
            storyID: story.storyID,
            itemID: item.itemID,
            objID: item.objID,
            status: "NOT READY",
            itemChannel: isChannelId(channel) ? channel : null
          });
        }
      }
    }
    // Discard obsolete publications on both ports; final availability wins.
    this.rundownQueue.clear();
    this.mediaQueue.clear();
    this.objectMessageKeys.clear();
    this.deletionMessageObjIDs.clear();
    this.publishedElementState.clear();
    const objects = this.catalog.active();
    const skippedItems = this.connected && this.hasWritableRundownSocket() ? 0 : updates.size;
    const skippedObjects = this.connected && this.hasWritableMediaSocket() ? 0 : objects.length;
    for (const object of objects) {
      const unavailable = this.catalog.setMediaState(object.objID, "NOTREADY", object.objDur) ?? object;
      if (this.connected && this.hasWritableMediaSocket()) this.publishObject(unavailable);
    }
    this.status.objects = this.catalog.all();
    if (this.connected && this.hasWritableRundownSocket()) {
      for (const update of updates.values()) this.publishItemStatus(update);
    }
    const deadline = Date.now() + 2000;
    const remaining = (queue: MosAckQueue): number => {
      const state = queue.snapshot();
      return state.pending + (state.inFlight ? 1 : 0);
    };
    while (
      Date.now() < deadline &&
      ((remaining(this.rundownQueue) && this.hasWritableRundownSocket()) || (remaining(this.mediaQueue) && this.hasWritableMediaSocket()))
    ) {
      await new Promise<void>((resolve) => setTimeout(resolve, 20));
    }
    const undelivered = skippedItems + skippedObjects + remaining(this.rundownQueue) + remaining(this.mediaQueue);
    void this.logger.write(
      undelivered ? "WARN" : "INFO",
      "MOS final availability updates",
      { items: updates.size, objects: objects.length, remaining: undelivered, skippedItems, skippedObjects },
      "mos"
    );
  }

  shutdown(): void {
    this.disconnect();
    this.mediaQueue.clear();
    this.rundownQueue.clear();
  }

  snapshot(): MosStatus {
    return {
      mediaClient: { ...this.status.mediaClient },
      mediaListener: { ...this.status.mediaListener },
      rundownClient: { ...this.status.rundownClient },
      rundownListener: { ...this.status.rundownListener },
      lastReceivedType: this.status.lastReceivedType,
      lastRundownReceivedType: this.status.lastRundownReceivedType,
      lastRundownReceivedAt: this.status.lastRundownReceivedAt,
      lastAck: this.status.lastAck,
      lastError: this.status.lastError,
      debugLog: [...this.status.debugLog],
      availableRundowns: [...this.status.availableRundowns],
      selectedRundownId: this.status.selectedRundownId,
      selectedRundownSlug: this.status.selectedRundownSlug,
      rundownStories: [...this.status.rundownStories],
      loadingRundownId: this.status.loadingRundownId,
      lastRundownError: this.status.lastRundownError,
      objects: this.catalog.all()
    };
  }

  private createEndpoints(): Record<MosEndpointName, MosEndpoint> {
    const endpoints: Record<MosEndpointName, MosEndpoint> = {
      mediaClient: new MosEndpoint({ name: "mediaClient", role: "client", portKind: "media", settings: () => this.settings.mos }),
      mediaListener: new MosEndpoint({ name: "mediaListener", role: "listener", portKind: "media", settings: () => this.settings.mos }),
      rundownClient: new MosEndpoint({ name: "rundownClient", role: "client", portKind: "rundown", settings: () => this.settings.mos }),
      rundownListener: new MosEndpoint({
        name: "rundownListener",
        role: "listener",
        portKind: "rundown",
        settings: () => this.settings.mos
      })
    };

    for (const endpoint of Object.values(endpoints)) {
      endpoint.on("status", (update) => this.applyEndpointStatus(update));
      endpoint.on("message", (rawXml, source) => {
        void this.router.route(rawXml, source).then((result) => {
          this.status.lastReceivedType = result.messageType;
          if (source.name === "rundownClient" || source.name === "rundownListener") {
            this.status.lastRundownReceivedType = result.messageType;
            this.status.lastRundownReceivedAt = new Date().toISOString();
          }
          if (result.ackSent && result.roID) {
            this.status.lastAck = `${result.roID} (${source.name})`;
          }
          if (result.error) {
            this.status.lastError = result.error;
          } else {
            this.clearTransientError();
          }
          if (result.messageType === "roAck") {
            this.rundownQueue.acknowledge(result.messageID);
          }
          if (result.messageType === "mosAck") {
            this.handleMediaAcknowledgement(result.messageID);
          }
          this.applyMediaPayload(result.messageType, result.messageID, result.parsed, source);
          this.applyRundownPayload(result.messageType, result.parsed);
          this.notify();
        });
      });
    }

    return endpoints;
  }

  private applyEndpointStatus(update: MosEndpointStatusUpdate): void {
    const previousState = this.status[update.name].state;
    this.status[update.name] = {
      state: update.state,
      lastMessage: update.lastMessage
    };
    if (update.state === "error") {
      this.status.lastError = `${update.name}: ${update.lastMessage}`;
    } else if (update.state === "connected") {
      this.clearTransientError();
    }
    if (
      update.state === "connected" &&
      previousState !== "connected" &&
      (update.name === "rundownClient" || update.name === "rundownListener")
    ) {
      this.publishedElementState.clear();
    }
    this.mediaQueue.setWritable(this.hasWritableMediaSocket());
    this.rundownQueue.setWritable(this.hasWritableRundownSocket());
    if (
      update.state === "connected" &&
      previousState !== "connected" &&
      (update.name === "mediaClient" || update.name === "mediaListener")
    ) {
      this.replayPendingDeletions();
      if (!this.availabilitySuspended) {
        for (const object of this.catalog.active()) this.publishObject(object);
      }
    }
    this.tryAutoRequestRundowns();
    this.notify();
  }

  private applyRundownPayload(messageType: string, parsed: unknown): void {
    if (messageType === "roListAll") {
      const result = parseRundownListAll(parsed);
      this.status.availableRundowns = mergeRundowns(this.status.availableRundowns, result.rundowns);
      this.status.lastRundownError = result.error;
      void this.logger.write("INFO", `MOS roListAll parsed: ${result.rundowns.length} rundowns`, undefined, "mos");
      return;
    }

    if (messageType === "roList" || messageType === "roReplace") {
      const result =
        messageType === "roList"
          ? parseRundownStories(parsed, this.settings.mos.mosID)
          : parseRundownReplace(parsed, this.settings.mos.mosID);
      if (!result.isFullRundown) {
        return;
      }
      if (result.error) {
        this.status.lastRundownError = result.error;
        void this.logger.write("WARN", `MOS ${messageType} could not replace rundown state`, { error: result.error }, "mos");
        return;
      }

      const roSlug = result.roSlug || this.rundownSlugFor(result.roID) || result.roID;
      this.status.availableRundowns = mergeRundowns(this.status.availableRundowns, [
        {
          roID: result.roID,
          roSlug,
          receivedAt: new Date().toISOString(),
          online: true
        }
      ]);
      this.rundownStoryCache.set(result.roID, {
        roSlug,
        stories: [...result.stories]
      });

      const selectedRundown = this.status.availableRundowns.find((rundown) => rundown.roID === this.status.selectedRundownId);
      const shouldSelect =
        !this.status.selectedRundownId ||
        selectedRundown?.online === false ||
        this.status.selectedRundownId === result.roID ||
        this.status.loadingRundownId === result.roID;
      if (shouldSelect) {
        this.status.selectedRundownId = result.roID;
        this.status.selectedRundownSlug = roSlug;
        this.status.rundownStories = [...result.stories];
        this.status.loadingRundownId = "";
        this.publishedElementState.clear();
      }

      this.status.lastRundownError = "";
      this.recoverRundownObjects(result.roID, result.stories);
      void this.logger.write(
        "INFO",
        `MOS ${messageType} parsed: ${result.stories.length} stories`,
        {
          roID: result.roID,
          roSlug,
          selected: shouldSelect
        },
        "mos"
      );
      return;
    }

    if (messageType === "roStorySend") {
      const storySend = parseRundownStorySend(parsed, this.settings.mos.mosID);
      if (storySend.error) {
        this.status.lastRundownError = storySend.error;
        void this.logger.write("WARN", "MOS roStorySend could not update rundown state", { error: storySend.error }, "mos");
        return;
      }
      if (storySend.isStorySend && storySend.story && storySend.roID !== this.status.selectedRundownId) {
        this.cacheStory(storySend.roID, storySend.story);
        this.recoverRundownObjects(storySend.roID, this.rundownStoryCache.get(storySend.roID)?.stories ?? []);
        void this.logger.write(
          "INFO",
          "MOS roStorySend updated cached rundown",
          {
            roID: storySend.roID,
            storyID: storySend.story.storyID
          },
          "mos"
        );
        return;
      }
    }

    const eventRoID = findRoID(parsed) ?? "";
    const cached = eventRoID && eventRoID !== this.status.selectedRundownId ? this.rundownStoryCache.get(eventRoID) : null;
    if (cached) {
      const cachedResult = applyRundownEvent(
        {
          availableRundowns: this.status.availableRundowns,
          selectedRundownId: eventRoID,
          selectedRundownSlug: cached.roSlug,
          rundownStories: cached.stories,
          loadingRundownId: ""
        },
        messageType,
        parsed,
        undefined,
        this.settings.mos.mosID
      );
      if (cachedResult.applied && !cachedResult.error) {
        this.status.availableRundowns = cachedResult.availableRundowns;
        this.rundownStoryCache.set(eventRoID, {
          roSlug: cachedResult.selectedRundownSlug || cached.roSlug,
          stories: [...cachedResult.rundownStories]
        });
        this.status.lastRundownError = "";
        if (messageType !== "roDelete") {
          this.recoverRundownObjects(
            eventRoID,
            messageType === "roCreate" ? rundownCreateRecoveryStories(parsed, this.settings.mos.mosID) : cachedResult.rundownStories
          );
        }
        return;
      }
    }

    const result = applyRundownEvent(
      {
        availableRundowns: this.status.availableRundowns,
        selectedRundownId: this.status.selectedRundownId,
        selectedRundownSlug: this.status.selectedRundownSlug,
        rundownStories: this.status.rundownStories,
        loadingRundownId: this.status.loadingRundownId
      },
      messageType,
      parsed,
      undefined,
      this.settings.mos.mosID
    );

    if (result.error) {
      this.status.lastRundownError = result.error;
      void this.logger.write("WARN", `MOS ${messageType} could not update rundown state`, { error: result.error }, "mos");
      return;
    }

    if (result.applied) {
      this.status.availableRundowns = result.availableRundowns;
      this.status.selectedRundownId = result.selectedRundownId;
      this.status.selectedRundownSlug = result.selectedRundownSlug;
      this.status.rundownStories = result.rundownStories;
      this.status.loadingRundownId = result.loadingRundownId;
      this.status.lastRundownError = "";
      this.cacheSelectedRundown();
      if (messageType !== "roDelete") {
        this.recoverRundownObjects(
          eventRoID,
          messageType === "roCreate" ? rundownCreateRecoveryStories(parsed, this.settings.mos.mosID) : result.rundownStories
        );
      }
      void this.logger.write("INFO", `MOS ${messageType} updated rundown state`, { description: result.description }, "mos");
    }
  }

  private recoverRundownObjects(roID: string, stories: MosRundownStory[]): void {
    if (!roID || this.closing) return;
    try {
      const { added, skipped } = this.catalog.recoverMissing(rundownRecoveryInputs(stories, this.settings.mos.mosID));
      this.status.objects = this.catalog.all();
      for (const object of added) this.pendingRecoveryObjects.add(object.objID);
      if (skipped.length) void this.logger.write("WARN", "MOS rundown object recovery skipped references", { roID, skipped }, "mos");
      // The whole seed batch is durable and the rundown is committed before any
      // duration callback or synchronous status observer can see these references.
      for (const objID of this.pendingRecoveryObjects) {
        const object = this.catalog.get(objID);
        if (!object || object.deleted) {
          this.pendingRecoveryObjects.delete(objID);
          continue;
        }
        if (this.availabilitySuspended) break;
        const media = this.resolveMediaState(object.objSlug, object.objTB);
        if (this.availabilitySuspended) break;
        this.catalog.setMediaState(object.objID, media.objAir, media.objDur);
        this.status.objects = this.catalog.all();
        const current = this.catalog.get(object.objID);
        if (current) this.publishObject(current);
        this.pendingRecoveryObjects.delete(objID);
      }
      this.recoveryError = "";
      this.clearTransientError();
      if (added.length) void this.logger.write("INFO", "MOS objects recovered from rundown", { roID, count: added.length }, "mos");
    } catch (error) {
      this.recoveryError = `MOS object recovery failed: ${error instanceof Error ? error.message : String(error)}`;
      this.status.lastError = this.recoveryError;
      void this.logger.write("ERROR", this.recoveryError, { roID }, "mos");
    }
  }

  private restoreOfflineRundown(roID: string, roSlug: string): boolean {
    const cached = this.rundownStoryCache.get(roID);
    this.status.selectedRundownId = roID;
    this.status.selectedRundownSlug = cached?.roSlug || roSlug || roID;
    this.status.loadingRundownId = "";
    this.status.rundownStories = cached ? [...cached.stories] : [];
    this.status.lastRundownError = cached ? "" : "Offline rundown has no cached stories";
    void this.logger.write(
      cached ? "INFO" : "WARN",
      cached ? "MOS offline rundown restored from cache" : "MOS offline rundown cache missing",
      {
        roID,
        roSlug: this.status.selectedRundownSlug,
        stories: this.status.rundownStories.length
      },
      "mos"
    );
    this.notify();
    return Boolean(cached);
  }

  private cacheSelectedRundown(): void {
    if (!this.status.selectedRundownId) {
      return;
    }

    this.rundownStoryCache.set(this.status.selectedRundownId, {
      roSlug: this.status.selectedRundownSlug || this.rundownSlugFor(this.status.selectedRundownId) || this.status.selectedRundownId,
      stories: [...this.status.rundownStories]
    });
  }

  private cacheStory(roID: string, story: MosRundownStory): void {
    const cached = this.rundownStoryCache.get(roID);
    const stories = cached ? [...cached.stories] : [];
    const index = stories.findIndex((entry) => entry.storyID === story.storyID);
    if (index >= 0) {
      const raw = recordValue(story.raw);
      if (raw && !hasRundownItemPayload(raw)) story = { ...story, items: stories[index].items };
      stories[index] = story;
    } else {
      stories.push(story);
    }
    this.rundownStoryCache.set(roID, {
      roSlug: cached?.roSlug || this.rundownSlugFor(roID) || roID,
      stories
    });
  }

  private tryAutoRequestRundowns(): void {
    if (!this.pendingAutoRundownRequest || !this.connected || !this.hasWritableRundownSocket()) {
      return;
    }
    this.pendingAutoRundownRequest = false;
    this.requestRundowns();
  }

  private hasWritableRundownSocket(): boolean {
    return this.endpoints.rundownClient.canSend() || this.endpoints.rundownListener.canSend();
  }

  private hasWritableMediaSocket(): boolean {
    return this.endpoints.mediaClient.canSend() || this.endpoints.mediaListener.canSend();
  }

  private sendOnRundownSocket(rawXml: string): { endpointName: MosEndpointName; sent: boolean } {
    if (this.endpoints.rundownClient.canSend()) {
      return {
        endpointName: this.endpoints.rundownClient.name,
        sent: this.endpoints.rundownClient.send(rawXml)
      };
    }
    if (this.endpoints.rundownListener.canSend()) {
      return {
        endpointName: this.endpoints.rundownListener.name,
        sent: this.endpoints.rundownListener.send(rawXml)
      };
    }
    return {
      endpointName: "rundownClient",
      sent: false
    };
  }

  private sendOnMediaSocket(rawXml: string): { endpointName: MosEndpointName; sent: boolean } {
    if (this.endpoints.mediaClient.canSend()) {
      return { endpointName: this.endpoints.mediaClient.name, sent: this.endpoints.mediaClient.send(rawXml) };
    }
    if (this.endpoints.mediaListener.canSend()) {
      return { endpointName: this.endpoints.mediaListener.name, sent: this.endpoints.mediaListener.send(rawXml) };
    }
    return { endpointName: "mediaClient", sent: false };
  }

  private preferredRundownEndpointName(): MosEndpointName {
    return this.endpoints.rundownClient.canSend() ? "rundownClient" : "rundownListener";
  }

  private applyMediaPayload(messageType: string, incomingMessageID: string, parsed: unknown, source: MosEndpoint): void {
    if (this.closing) {
      if (messageType === "mosObjCreate" || messageType === "mosReqObjAction") {
        this.sendMediaAck(source, incomingMessageID, false, "MOS disconnect in progress; retry after reconnect");
      }
      return;
    }
    if (messageType === "mosReqAll") {
      const messageID = String(this.messageID++);
      const rawXml = buildMosListAll(this.settings.mos, this.catalog.active(), messageID);
      this.mediaQueue.enqueue({ messageID, messageType: "mosListAll", rawXml, dedupeKey: "mosListAll" });
      return;
    }
    if (messageType !== "mosObjCreate" && messageType !== "mosReqObjAction") {
      return;
    }

    const body = getMosMessageBody(parsed, messageType);
    const action =
      messageType === "mosObjCreate"
        ? "CREATE"
        : (fieldValue(body, "action") || fieldValue(body, "objAction") || fieldValue(body, "operation")).toUpperCase();
    const nested = recordValue(body?.mosObj) ?? recordValue(body?.obj) ?? body;
    const objID = fieldValue(body, "objID") || fieldValue(nested, "objID");
    const objSlug =
      fieldValue(body, "objSlug") || fieldValue(nested, "objSlug") || fieldValue(body, "objName") || fieldValue(nested, "objName");
    const user = fieldValue(body, "username") || fieldValue(body, "createdBy") || fieldValue(nested, "createdBy");
    const payloadHash = createHash("sha256")
      .update(JSON.stringify({ action, objID, objSlug: normalizeClipID(objSlug), user }))
      .digest("hex");
    const requestKey = incomingMessageID
      ? `${this.settings.mos.ncsID}:${this.settings.mos.mosID}:${incomingMessageID}`
      : `payload:${payloadHash}`;
    const previousReceipt = this.catalog.getReceipt(requestKey);
    if (previousReceipt) {
      if (previousReceipt.payloadHash !== payloadHash) {
        this.sendMediaAck(source, incomingMessageID, false, "Message ID was reused with a different object request", objID);
        return;
      }
      this.sendMediaAck(source, incomingMessageID, previousReceipt.accepted, previousReceipt.description, previousReceipt.objID || objID);
      const replayObject = previousReceipt.objID ? this.catalog.get(previousReceipt.objID) : null;
      if (previousReceipt.accepted && replayObject) {
        this.publishObject(replayObject);
      }
      return;
    }

    try {
      if (action !== "CREATE" && action !== "UPDATE" && action !== "DELETE") {
        throw new Error(`Unsupported MOS object action: ${action || "(missing)"}`);
      }
      const receiptObjID = action === "CREATE" ? `ABSMOS-${randomUUID()}` : objID;
      const receipt = this.operationReceipt(requestKey, payloadHash, action, true, receiptObjID, receiptObjID);
      let object: MosObjectRecord;
      if (action === "CREATE") {
        object = this.catalog.create(objSlug, user, 50, this.resolveMediaState(objSlug, 50), receipt);
      } else if (action === "UPDATE") {
        object = this.catalog.update(objID, objSlug, user, this.resolveMediaState(objSlug, this.catalog.get(objID)?.objTB ?? 50), receipt);
      } else {
        object = this.catalog.delete(objID, user, receipt);
      }
      this.sendMediaAck(source, incomingMessageID, true, object.objID, object.objID);
      this.publishObject(object);
      this.status.objects = this.catalog.all();
      this.clearTransientError();
    } catch (error) {
      const description = error instanceof Error ? error.message : "MOS object request failed";
      if (action === "CREATE" || action === "UPDATE" || action === "DELETE") {
        this.catalog.recordReceipt(this.operationReceipt(requestKey, payloadHash, action, false, description, objID));
      }
      this.sendMediaAck(source, incomingMessageID, false, description, objID);
      void this.logger.write(
        "WARN",
        "MOS object request rejected",
        { messageType, incomingMessageID, action, objID, objSlug, description },
        "mos"
      );
    }
  }

  private publishObject(object: MosObjectRecord): void {
    const publicationKey = `${object.objID}:${object.objRev}:${object.status}`;
    if (this.objectMessageKeys.has(publicationKey)) {
      return;
    }
    const messageID = String(this.messageID++);
    const rawXml = buildMosObj(this.settings.mos, object, messageID);
    this.mediaQueue.enqueue({
      messageID,
      messageType: "mosObj",
      rawXml,
      dedupeKey: `mosObj:${object.objID}:${object.objRev}:${object.status}`
    });
    if (object.deleted) {
      this.deletionMessageObjIDs.set(messageID, object.objID);
    }
    this.objectMessageKeys.set(publicationKey, messageID);
    this.recordDebug({
      direction: "TX",
      endpoint: this.endpoints.mediaClient.canSend() ? "mediaClient" : "mediaListener",
      messageType: "mosObj",
      messageID,
      roID: null,
      rawXml
    });
    void this.logger.write("TX", `MOS mosObj ${object.status}`, { messageID, objID: object.objID, objSlug: object.objSlug, rawXml }, "mos");
  }

  private sendMediaAck(source: MosEndpoint, incomingMessageID: string, accepted: boolean, description: string, objID?: string): void {
    const ack = buildMosAck(this.settings.mos, incomingMessageID || this.messageID++, accepted, description, objID || undefined);
    const sent = source.send(ack);
    void this.logger.write(
      accepted ? "TX" : "WARN",
      accepted ? "MOS mosAck ACK" : "MOS mosAck NACK",
      { endpoint: source.name, messageID: incomingMessageID, accepted, description, objID, sent, rawXml: ack },
      "mos"
    );
    this.recordDebug({
      direction: "TX",
      endpoint: source.name,
      messageType: "mosAck",
      messageID: incomingMessageID,
      roID: null,
      rawXml: ack
    });
  }

  private operationReceipt(
    requestKey: string,
    payloadHash: string,
    action: "CREATE" | "UPDATE" | "DELETE",
    accepted: boolean,
    description: string,
    objID: string
  ): MosOperationReceipt {
    const createdAt = new Date();
    return {
      requestKey,
      payloadHash,
      action,
      accepted,
      description,
      objID,
      createdAt: createdAt.toISOString(),
      expiresAt: new Date(createdAt.getTime() + 30 * 24 * 60 * 60 * 1000).toISOString()
    };
  }

  private replayPendingDeletions(): void {
    const alreadyQueued = new Set(this.deletionMessageObjIDs.values());
    for (const object of this.catalog.all()) {
      if (object.deleted && !alreadyQueued.has(object.objID)) {
        this.publishObject(object);
      }
    }
  }

  private handleMediaAcknowledgement(messageID: string): boolean {
    const deletedObjID = this.deletionMessageObjIDs.get(messageID);
    if (!this.mediaQueue.acknowledge(messageID)) {
      return false;
    }
    this.clearObjectMessage(messageID);
    if (deletedObjID) {
      this.catalog.compactDeleted(deletedObjID);
      this.status.objects = this.catalog.all();
    }
    return true;
  }

  private queueFailed(port: string, messageType: string, messageID: string): void {
    this.clearObjectMessage(messageID);
    this.status.lastError = `${port} ${messageType} ${messageID} was not acknowledged after 3 attempts`;
    void this.logger.write("ERROR", "MOS outbound message exhausted retries", { port, messageType, messageID }, "mos");
    this.notify();
  }

  private clearObjectMessage(messageID: string): void {
    this.deletionMessageObjIDs.delete(messageID);
    for (const [key, value] of this.objectMessageKeys) {
      if (value === messageID) {
        this.objectMessageKeys.delete(key);
      }
    }
  }

  private clearTransientError(): void {
    if (Object.values(this.status).some((value) => isEndpointError(value))) {
      return;
    }
    this.status.lastError = this.recoveryError;
  }

  private rundownSlugFor(roID: string): string {
    return this.status.availableRundowns.find((entry) => entry.roID === roID)?.roSlug ?? "";
  }

  private notify(): void {
    for (const listener of this.statusListeners) {
      listener();
    }
  }

  private recordDebug(entry: Omit<MosDebugEntry, "id" | "at">): void {
    this.status.debugLog = [
      ...this.status.debugLog,
      {
        ...entry,
        id: `${Date.now()}-${this.status.debugLog.length}-${entry.direction}-${entry.messageType}`,
        at: new Date().toISOString()
      }
    ].slice(-200);
    this.notify();
  }
}

function mergeRundowns(previous: MosRundownSummary[], incoming: MosRundownSummary[]): MosRundownSummary[] {
  const next = [...previous];
  for (const rundown of incoming) {
    const index = next.findIndex((entry) => entry.roID === rundown.roID);
    if (index < 0) {
      next.push(rundown);
    } else {
      next[index] = { ...next[index], ...rundown, online: true };
    }
  }
  return next;
}

function stringValue(value: unknown): string {
  return typeof value === "string" || typeof value === "number" || typeof value === "boolean" ? String(value).trim() : "";
}

function fieldValue(record: Record<string, unknown> | null, key: string): string {
  return stringValue(record?.[key]) || stringValue(record?.[`@_${key}`]);
}

function isEndpointError(value: unknown): boolean {
  return Boolean(value && typeof value === "object" && "state" in value && (value as { state?: unknown }).state === "error");
}

function recordValue(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}
