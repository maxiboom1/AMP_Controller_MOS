import type { AppSettings, ChannelId, MosDebugEntry, MosRundownStory, MosRundownSummary, MosStatus } from "../../shared/types.js";
import type { AppLogger } from "../logger.js";
import { shareEqual } from "../../shared/appUpdates.js";
import { MosEndpoint } from "./mosEndpoint.js";
import { applyRundownEvent } from "./mosRundownEvents.js";
import { parseRundownListAll, parseRundownReplace, parseRundownStories, parseRundownStorySend } from "./mosRundownParser.js";
import { MosRouter } from "./mosRouter.js";
import { buildRoReq, buildRoReqAll, buildRoStoryReplace } from "./mosXml.js";
import type { MosEndpointName, MosEndpointStatusUpdate } from "./mosTypes.js";

const defaultEndpoint = {
  state: "disconnected" as const,
  lastMessage: ""
};

export class MosService {
  private cachedSnapshot: MosStatus | null = null;
  private previousSnapshot: MosStatus | undefined;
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
    lastRundownError: ""
  };
  private endpoints: Record<MosEndpointName, MosEndpoint>;
  private router: MosRouter;
  private statusListeners = new Set<() => void>();
  private roAckListeners = new Set<(ack: { messageID: string; roID: string | null }) => void>();
  private rundownStoryCache = new Map<string, { roSlug: string; stories: MosRundownStory[] }>();
  private messageID = 1;
  private connected = false;
  private pendingAutoRundownRequest = false;

  constructor(
    private settings: AppSettings,
    private logger: AppLogger
  ) {
    this.router = new MosRouter(logger, {
      settings: () => this.settings.mos,
      nextMessageID: () => this.messageID++,
      recordDebug: (entry) => this.recordDebug(entry)
    });
    this.endpoints = this.createEndpoints();
  }

  onStatus(listener: () => void): () => void {
    this.statusListeners.add(listener);
    return () => this.statusListeners.delete(listener);
  }

  onRoAck(listener: (ack: { messageID: string; roID: string | null }) => void): () => void {
    this.roAckListeners.add(listener);
    return () => this.roAckListeners.delete(listener);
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
    this.connected = true;
    this.pendingAutoRundownRequest = true;
    this.status.lastError = "";
    this.status.lastRundownReceivedType = "";
    this.status.lastRundownReceivedAt = "";
    for (const endpoint of Object.values(this.endpoints)) {
      endpoint.start();
    }
    void this.logger.write("INFO", "MOS service started", this.settings.mos);
    this.notify();
  }

  disconnect(): void {
    this.connected = false;
    this.status.lastRundownReceivedType = "";
    this.status.lastRundownReceivedAt = "";
    for (const endpoint of Object.values(this.endpoints)) {
      endpoint.stop();
    }
    void this.logger.write("INFO", "MOS service stopped");
    this.notify();
  }

  requestRundowns(): boolean {
    const messageID = this.messageID++;
    const rawXml = buildRoReqAll(this.settings.mos, messageID);
    const { endpointName: sentEndpoint, sent } = this.sendOnRundownSocket(rawXml);
    void this.logger.write(sent ? "TX" : "WARN", "MOS roReqAll request", {
      endpoint: sentEndpoint,
      messageID,
      sent
    });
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
    void this.logger.write(sent ? "TX" : "WARN", "MOS roReq request", {
      endpoint: endpointName,
      messageID,
      roID: safeRoID,
      sent
    });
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

  replaceStoryChannel(story: MosRundownStory, channel: ChannelId): { sent: boolean; messageID: string; roID: string } {
    const roID = this.status.selectedRundownId.trim();
    if (!roID || !story.storyID) {
      this.status.lastError = "roStoryReplace failed: missing rundown or story";
      this.status.lastRundownError = this.status.lastError;
      this.notify();
      return { sent: false, messageID: "", roID };
    }

    const messageID = this.messageID++;
    const rawXml = buildRoStoryReplace(this.settings.mos, roID, story, channel, messageID);
    const { endpointName, sent } = this.sendOnRundownSocket(rawXml);
    this.recordDebug({
      direction: "TX",
      endpoint: endpointName,
      messageType: "roStoryReplace",
      messageID: String(messageID),
      roID,
      rawXml
    });
    void this.logger.write(sent ? "TX" : "WARN", "MOS roStoryReplace channel sync", {
      endpoint: endpointName,
      messageID,
      roID,
      storyID: story.storyID,
      channel,
      sent
    });
    if (!sent) {
      this.status.lastError = "roStoryReplace failed: no active rundown socket";
      this.status.lastRundownError = this.status.lastError;
    } else {
      this.status.lastRundownError = "";
    }
    this.notify();
    return { sent, messageID: String(messageID), roID };
  }

  shutdown(): void {
    this.disconnect();
  }

  snapshot(): MosStatus {
    if (this.cachedSnapshot) return this.cachedSnapshot;
    this.cachedSnapshot = shareEqual(this.previousSnapshot, {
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
      lastRundownError: this.status.lastRundownError
    });
    this.previousSnapshot = this.cachedSnapshot;
    return this.cachedSnapshot;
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
          }
          if (result.messageType === "roAck") {
            this.notifyRoAck({ messageID: result.messageID, roID: result.roID });
          }
          this.applyRundownPayload(result.messageType, result.parsed);
          this.notify();
        });
      });
    }

    return endpoints;
  }

  private applyEndpointStatus(update: MosEndpointStatusUpdate): void {
    this.status[update.name] = {
      state: update.state,
      lastMessage: update.lastMessage
    };
    if (update.state === "error") {
      this.status.lastError = `${update.name}: ${update.lastMessage}`;
    }
    this.tryAutoRequestRundowns();
    this.notify();
  }

  private applyRundownPayload(messageType: string, parsed: unknown): void {
    this.cachedSnapshot = null;
    if (messageType === "roListAll") {
      const result = parseRundownListAll(parsed);
      this.status.availableRundowns = mergeRundowns(this.status.availableRundowns, result.rundowns);
      this.status.lastRundownError = result.error;
      void this.logger.write("INFO", `MOS roListAll parsed: ${result.rundowns.length} rundowns`);
      return;
    }

    if (messageType === "roList" || messageType === "roReplace") {
      const result = messageType === "roList" ? parseRundownStories(parsed) : parseRundownReplace(parsed);
      if (!result.isFullRundown) {
        return;
      }
      if (result.error) {
        this.status.lastRundownError = result.error;
        void this.logger.write("WARN", `MOS ${messageType} could not replace rundown state`, { error: result.error });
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

      const shouldSelect =
        messageType === "roList" || this.status.selectedRundownId === result.roID || this.status.loadingRundownId === result.roID;
      if (shouldSelect) {
        this.status.selectedRundownId = result.roID;
        this.status.selectedRundownSlug = roSlug;
        this.status.rundownStories = [...result.stories];
        this.status.loadingRundownId = "";
      }

      this.status.lastRundownError = "";
      void this.logger.write("INFO", `MOS ${messageType} parsed: ${result.stories.length} stories`, {
        roID: result.roID,
        roSlug,
        selected: shouldSelect
      });
      return;
    }

    if (messageType === "roStorySend") {
      const storySend = parseRundownStorySend(parsed);
      if (storySend.error) {
        this.status.lastRundownError = storySend.error;
        void this.logger.write("WARN", "MOS roStorySend could not update rundown state", { error: storySend.error });
        return;
      }
      if (storySend.isStorySend && storySend.story && storySend.roID !== this.status.selectedRundownId) {
        this.cacheStory(storySend.roID, storySend.story);
        void this.logger.write("INFO", "MOS roStorySend updated cached rundown", {
          roID: storySend.roID,
          storyID: storySend.story.storyID
        });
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
      parsed
    );

    if (result.error) {
      this.status.lastRundownError = result.error;
      void this.logger.write("WARN", `MOS ${messageType} could not update rundown state`, { error: result.error });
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
      void this.logger.write("INFO", `MOS ${messageType} updated rundown state`, { description: result.description });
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
      }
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

  private rundownSlugFor(roID: string): string {
    return this.status.availableRundowns.find((entry) => entry.roID === roID)?.roSlug ?? "";
  }

  private notify(): void {
    this.cachedSnapshot = null;
    for (const listener of this.statusListeners) {
      listener();
    }
  }

  private notifyRoAck(ack: { messageID: string; roID: string | null }): void {
    for (const listener of this.roAckListeners) {
      listener(ack);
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
