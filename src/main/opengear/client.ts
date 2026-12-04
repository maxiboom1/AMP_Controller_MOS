import { EventEmitter } from "node:events";
import net from "node:net";
import type { OpenGearStatus } from "../../shared/types.js";
import type { AppLogger } from "../logger.js";
import { decodeMessage, encodeMessage, inventoryPaths, OpenGearFramer } from "./protocol.js";
import { channelRepeats } from "./repeat.js";
import type { ChannelId } from "../../shared/types.js";
import { CHANNELS } from "../../shared/channels.js";
import { channelPositions } from "./position.js";
import { OpenGearSeek } from "./seek.js";

export const OPEN_GEAR_PORT = 5254;
export class OpenGearClient extends EventEmitter {
  private seeking = new OpenGearSeek({
    write: (channel, field, value) => {
      if (!this.socket || this.socket.destroyed || this.socket.connecting) throw new Error("OGP disconnected");
      // OGP JSON value messages are bidirectional (Ross JsonDeviceLink MSG_TYPE_PARAM_VAL).
      this.send("value", { oid: `mira.channel.${CHANNELS.indexOf(channel)}.${field}`, value, element: false });
    },
    read: (channel) => this.requestPosition(channel),
    changed: () => this.emit("seekChanged"),
    refreshMetadata: () => this.requestPositionMetadata()
  });
  canSeek(channel: ChannelId, clip: string, durationFrames: number): boolean {
    return this.status.state === "connected" && this.seeking.available(channel, clip, durationFrames);
  }
  seekPending(channel: ChannelId): boolean {
    return this.seeking.busy(channel);
  }
  seek(channel: ChannelId, clip: string, frame: number, durationFrames: number): Promise<void> {
    return this.seeking.seek(channel, clip, frame, durationFrames);
  }
  cancelSeek(channel: ChannelId): void {
    this.seeking.cancel(channel);
  }
  private socket: net.Socket | null = null;
  private wanted = false;
  private host = "";
  private generation = 0;
  private reconnect: NodeJS.Timeout | null = null;
  private watchdog: NodeJS.Timeout | null = null;
  private lastReceived = 0;
  private pendingSince = 0;
  private lastRequest = 0;
  private fullReadPending = false;
  private positionMetadataPending = false;
  private status: OpenGearStatus = { state: "disconnected", ready: false, endpoint: "", lastInventoryAt: null };

  constructor(private logger: AppLogger) {
    super();
  }
  getStatus(): OpenGearStatus {
    return this.status;
  }
  connect(host: string): void {
    this.disconnect(false);
    if (this.host !== host) this.status = { ...this.status, lastInventoryAt: null };
    this.host = host;
    this.wanted = true;
    this.open();
  }
  disconnect(notify = true): void {
    this.positionMetadataPending = false;
    this.seeking.reset();
    if (notify && this.wanted) this.event("opengear.disconnected");
    this.wanted = false;
    this.generation++;
    this.clearTimers();
    this.socket?.destroy();
    this.socket = null;
    if (notify) this.setStatus("disconnected", false);
    else this.status = { ...this.status, state: "disconnected", ready: false };
  }
  requestInventory(): void {
    if (!this.socket || this.socket.connecting || this.fullReadPending) return;
    this.fullReadPending = true;
    this.pendingSince = this.lastRequest = Date.now();
    this.event("opengear.inventory.requested");
    this.send("value-request", { oid: "explorer.raw_clip_list", element: false });
  }
  requestRepeat(channel: ChannelId): void {
    if (!this.socket || this.socket.connecting || this.socket.destroyed) return;
    this.send("value-request", { oid: `mira.channel.${CHANNELS.indexOf(channel)}`, element: false });
  }
  requestPosition(channel: ChannelId): void {
    if (!this.socket || this.socket.connecting || this.socket.destroyed) return;
    // Tria answers the indexed array read; a bare mira.channel.0 request is silent.
    this.send("value-request", { oid: "mira.channel", element: true, index: CHANNELS.indexOf(channel) });
  }
  private requestPositionMetadata(): void {
    if (!this.socket || this.socket.connecting || this.socket.destroyed || this.positionMetadataPending) return;
    this.positionMetadataPending = true;
    // A whole-table descriptor binds each clip ID to its current native length.
    this.send("param-request", { oid: "mira.channel" });
  }
  private open(): void {
    const generation = ++this.generation;
    const framer = new OpenGearFramer();
    let processing = Promise.resolve();
    let queuedBytes = 0;
    this.pendingSince = this.lastReceived = this.lastRequest = Date.now();
    this.fullReadPending = false;
    this.setStatus("connecting", false);
    this.event("opengear.connecting");
    const socket = net.createConnection({ host: this.host, port: OPEN_GEAR_PORT });
    this.socket = socket;
    socket.setKeepAlive(true, 5000);
    socket.on("connect", () => {
      if (generation !== this.generation) return;
      this.event("opengear.connected");
      this.setStatus("connected", false);
      this.pendingSince = this.lastRequest = Date.now();
      this.event("opengear.initializing");
      this.send("handshake", { trusted: false, force: false, detail: "full" });
    });
    socket.on("data", (chunk) => {
      if (generation !== this.generation) return;
      this.lastReceived = Date.now();
      try {
        for (const frame of framer.push(chunk)) {
          queuedBytes += frame.length;
          if (queuedBytes > 64 * 1024 * 1024) throw new Error("OpenGear decode backlog exceeded");
          processing = processing
            .then(async () => {
              if (generation !== this.generation) return;
              const message = await decodeMessage(frame);
              if (generation !== this.generation) return;
              if (this.logger.isDebug) void this.logger.write("RX", "opengear.received", { wireBase64: frame.toString("base64"), message });
              if (!message) return;
              if (message.type === "param" && message.payload?.oid === "mira.channel") this.positionMetadataPending = false;
              for (const update of channelRepeats(message)) this.emit("repeat", update);
              for (const update of channelPositions(message)) this.seeking.update(update);
              const paths = inventoryPaths(message);
              if (paths === "partial") {
                this.requestInventory();
              } else if (paths) {
                this.pendingSince = 0;
                this.fullReadPending = false;
                this.event("opengear.inventory.received");
                this.status = { ...this.status, lastInventoryAt: new Date().toISOString() };
                // Publish inventory before readiness so handover always has a validated baseline.
                this.emit("inventory", paths);
                this.setStatus("connected", true);
              }
            })
            .catch((error: unknown) => {
              if (generation !== this.generation) return;
              this.event(
                "opengear.parse.failed",
                "ERROR",
                this.logger.isDebug ? { error: String(error), wireBase64: frame.toString("base64") } : undefined
              );
              this.fail();
            })
            .finally(() => {
              queuedBytes -= frame.length;
            });
        }
      } catch (error) {
        this.event(
          "opengear.parse.failed",
          "ERROR",
          this.logger.isDebug ? { error: String(error), wireBase64: chunk.toString("base64") } : undefined
        );
        this.fail();
      }
    });
    socket.on("error", (error) => {
      if (generation !== this.generation) return;
      this.event("opengear.connection.failed", "WARN", { error: error.message });
      this.fail();
    });
    socket.on("close", () => {
      if (generation !== this.generation) return;
      this.event("opengear.disconnected", "WARN");
      this.fail();
    });
    this.watchdog = setInterval(() => {
      const now = Date.now();
      if ((this.pendingSince && now - this.pendingSince >= 5000) || now - this.lastReceived >= 15000) {
        this.event("opengear.timeout", "WARN");
        this.fail();
      } else if (this.status.ready && now - this.lastRequest >= 30000) this.requestInventory();
    }, 250);
  }
  private send(type: string, payload: Record<string, unknown>): void {
    const wire = encodeMessage(type, payload);
    if (this.logger.isDebug) void this.logger.write("TX", "opengear.sent", { wire: wire.toString("utf8"), type, payload });
    this.socket?.write(wire);
  }
  private fail(): void {
    this.positionMetadataPending = false;
    this.seeking.reset();
    this.generation++;
    this.clearTimers();
    this.socket?.destroy();
    this.socket = null;
    this.pendingSince = 0;
    this.setStatus("error", false);
    if (this.wanted) this.reconnect = setTimeout(() => this.open(), 5000);
  }
  private clearTimers(): void {
    if (this.reconnect) clearTimeout(this.reconnect);
    if (this.watchdog) clearInterval(this.watchdog);
    this.reconnect = this.watchdog = null;
  }
  private setStatus(state: OpenGearStatus["state"], ready: boolean): void {
    this.status = { ...this.status, state, ready, endpoint: `${this.host}:${OPEN_GEAR_PORT}` };
    this.emit("status", this.status);
  }
  private event(name: string, severity: "INFO" | "WARN" | "ERROR" = "INFO", data?: unknown): void {
    void this.logger.write(severity, name, this.logger.isDebug ? data : undefined);
  }
}
