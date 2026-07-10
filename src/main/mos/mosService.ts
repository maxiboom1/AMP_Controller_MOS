import type { AppSettings, MosDebugEntry, MosStatus } from "../../shared/types.js";
import type { AppLogger } from "../logger.js";
import { MosEndpoint } from "./mosEndpoint.js";
import { applyRundownEvent } from "./mosRundownEvents.js";
import { parseRundownListAll, parseRundownStories } from "./mosRundownParser.js";
import { MosRouter } from "./mosRouter.js";
import { buildRoReq, buildRoReqAll } from "./mosXml.js";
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

  updateSettings(settings: AppSettings): void {
    const wasConnected = this.connected;
    if (wasConnected) {
      this.disconnect();
    }
    this.settings = settings;
    this.endpoints = this.createEndpoints();
    if (wasConnected && this.settings.mos.enabled) {
      this.connect();
    }
  }

  connect(): void {
    if (!this.settings.mos.enabled) {
      this.status.lastError = "MOS is disabled in Newsroom settings";
      this.notify();
      return;
    }

    this.connected = true;
    this.pendingAutoRundownRequest = true;
    this.status.lastError = "";
    for (const endpoint of Object.values(this.endpoints)) {
      endpoint.start();
    }
    void this.logger.write("INFO", "MOS service started", this.settings.mos);
    this.notify();
  }

  disconnect(): void {
    this.connected = false;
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

    const messageID = this.messageID++;
    const rawXml = buildRoReq(this.settings.mos, safeRoID, messageID);
    const { endpointName, sent } = this.sendOnRundownSocket(rawXml);
    const rundown = this.status.availableRundowns.find((entry) => entry.roID === safeRoID);

    this.status.loadingRundownId = sent ? safeRoID : "";
    this.status.selectedRundownId = safeRoID;
    this.status.selectedRundownSlug = rundown?.roSlug ?? this.status.selectedRundownSlug;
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

  shutdown(): void {
    this.disconnect();
  }

  snapshot(): MosStatus {
    return {
      mediaClient: { ...this.status.mediaClient },
      mediaListener: { ...this.status.mediaListener },
      rundownClient: { ...this.status.rundownClient },
      rundownListener: { ...this.status.rundownListener },
      lastReceivedType: this.status.lastReceivedType,
      lastAck: this.status.lastAck,
      lastError: this.status.lastError,
      debugLog: [...this.status.debugLog],
      availableRundowns: [...this.status.availableRundowns],
      selectedRundownId: this.status.selectedRundownId,
      selectedRundownSlug: this.status.selectedRundownSlug,
      rundownStories: [...this.status.rundownStories],
      loadingRundownId: this.status.loadingRundownId,
      lastRundownError: this.status.lastRundownError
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
          if (result.ackSent && result.roID) {
            this.status.lastAck = `${result.roID} (${source.name})`;
          }
          if (result.error) {
            this.status.lastError = result.error;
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
    if (messageType === "roListAll") {
      const result = parseRundownListAll(parsed);
      this.status.availableRundowns = result.rundowns;
      this.status.lastRundownError = result.error;
      void this.logger.write("INFO", `MOS roListAll parsed: ${result.rundowns.length} rundowns`);
      return;
    }

    if (messageType === "roList") {
      const result = parseRundownStories(parsed);
      if (!result.isRoList) {
        return;
      }
      this.status.selectedRundownId = result.roID || this.status.loadingRundownId || this.status.selectedRundownId;
      this.status.selectedRundownSlug = result.roSlug || this.rundownSlugFor(this.status.selectedRundownId);
      this.status.rundownStories = result.stories;
      this.status.loadingRundownId = "";
      this.status.lastRundownError = result.error;
      void this.logger.write("INFO", `MOS roList parsed: ${result.stories.length} stories`, {
        roID: this.status.selectedRundownId,
        roSlug: this.status.selectedRundownSlug
      });
      return;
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
      void this.logger.write("INFO", `MOS ${messageType} updated rundown state`, { description: result.description });
    }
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
