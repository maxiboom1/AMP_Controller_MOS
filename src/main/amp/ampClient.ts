import { EventEmitter } from "node:events";
import net from "node:net";
import type { AppSettings, ChannelId, ConnectionState } from "../../shared/types.js";
import type { AppLogger } from "../logger.js";
import { AMP, ampGreeting, parseAmpMessages } from "./ampProtocol.js";
import type { AmpParsedMessage } from "../../shared/types.js";

const CHANNELS: Array<{ channel: ChannelId; ampChannel: string; vtrNumber: number }> = [
  { channel: "A", ampChannel: "Vtr1", vtrNumber: 1 },
  { channel: "B", ampChannel: "Vtr2", vtrNumber: 2 },
  { channel: "C", ampChannel: "Vtr3", vtrNumber: 3 },
  { channel: "D", ampChannel: "Vtr4", vtrNumber: 4 }
];

export interface AmpCommandContext {
  scope?: string;
  generation?: number;
  command?: string;
}

/** A delayed enumeration response must not complete a transport/duration request. */
function matchesResponse(active: AmpCommandContext, code: string): boolean {
  if (code === AMP.NAK || code === AMP.ERROR) return true;
  const command = active.command?.slice(8, 12).toLowerCase();
  if (command === "a214" || command === "a115") return code === AMP.ID_RETURN || code === AMP.NO_MORE_ID;
  if (command === "a217") return code === AMP.ID_DURATION_RETURN || code === AMP.ID_DURATION_NOT_FOUND_RETURN;
  if (command === "a016") return code === AMP.ID_LOADED_RETURN || code === AMP.NO_ID_LOADED_RETURN;
  if (command === "6120") return code.startsWith("7") && code.endsWith("20");
  if (command === "610c") return ["7404", "740a", "740b", "740c"].includes(code);
  return code === AMP.ACK;
}

interface ChannelRuntime {
  channel: ChannelId;
  ampChannel: string;
  vtrNumber: number;
  state: ConnectionState;
  socket: net.Socket | null;
  buffer: string;
  lastMessage: string;
  queue: Array<{ command: string; label: string; dedupeKey?: string } & AmpCommandContext>;
  active?: AmpCommandContext;
  busy: boolean;
  responseTimer: NodeJS.Timeout | null;
}

export interface AmpClientEvents {
  status: [summary: ReturnType<AmpClient["getSummary"]>];
  message: [channel: ChannelId, message: AmpParsedMessage, context?: AmpCommandContext];
  timeout: [channel: ChannelId, context?: AmpCommandContext];
}

export declare interface AmpClient {
  on<U extends keyof AmpClientEvents>(event: U, listener: (...args: AmpClientEvents[U]) => void): this;
  emit<U extends keyof AmpClientEvents>(event: U, ...args: AmpClientEvents[U]): boolean;
}

export class AmpClient extends EventEmitter {
  private channels = new Map<ChannelId, ChannelRuntime>();
  private settings: AppSettings | null = null;

  constructor(private logger: AppLogger) {
    super();
    for (const channel of CHANNELS) {
      this.channels.set(channel.channel, {
        ...channel,
        state: "disconnected",
        socket: null,
        buffer: "",
        lastMessage: "",
        queue: [],
        busy: false,
        responseTimer: null
      });
    }
  }

  connect(settings: AppSettings): void {
    this.settings = settings;
    for (const runtime of this.channels.values()) {
      this.connectChannel(runtime);
    }
  }

  disconnect(): void {
    for (const runtime of this.channels.values()) {
      runtime.socket?.removeAllListeners();
      runtime.socket?.destroy();
      runtime.socket = null;
      runtime.state = "disconnected";
      runtime.lastMessage = "Disconnected";
      runtime.buffer = "";
      runtime.queue = [];
      runtime.busy = false;
      runtime.active = undefined;
      this.clearResponseTimer(runtime);
    }
    this.emit("status", this.getSummary());
  }

  send(channel: ChannelId, command: string, label = command.trim(), options: { dedupeKey?: string } & AmpCommandContext = {}): boolean {
    const runtime = this.channels.get(channel);
    if (!runtime?.socket || runtime.state !== "connected") {
      void this.logger.write("WARN", `TX skipped, channel ${channel} not connected`, { label }, "amp");
      return false;
    }

    if (options.dedupeKey) {
      runtime.queue = runtime.queue.filter((queued) => queued.dedupeKey !== options.dedupeKey);
    }

    runtime.queue.push({ command, label, ...options });
    this.drainQueue(runtime);
    return true;
  }

  cancelInventory(): void {
    for (const runtime of this.channels.values()) runtime.queue = runtime.queue.filter((item) => item.scope !== "inventory");
  }

  cancelDurations(): void {
    for (const runtime of this.channels.values()) runtime.queue = runtime.queue.filter((item) => item.scope !== "duration");
  }

  cancelLoop(channel: ChannelId): void {
    const runtime = this.channels.get(channel);
    if (runtime) runtime.queue = runtime.queue.filter((item) => item.scope !== "loop" && item.scope !== "loop-cue");
  }

  queueSize(channel: ChannelId): number {
    const runtime = this.channels.get(channel);
    return runtime ? runtime.queue.length + (runtime.busy ? 1 : 0) : 0;
  }

  getSummary(): Record<ChannelId, { channel: ChannelId; ampChannel: string; state: ConnectionState; lastMessage: string }> {
    const summary = {} as Record<ChannelId, { channel: ChannelId; ampChannel: string; state: ConnectionState; lastMessage: string }>;
    for (const runtime of this.channels.values()) {
      summary[runtime.channel] = {
        channel: runtime.channel,
        ampChannel: runtime.ampChannel,
        state: runtime.state,
        lastMessage: runtime.lastMessage
      };
    }
    return summary;
  }

  isConnected(channel: ChannelId): boolean {
    return this.channels.get(channel)?.state === "connected";
  }

  private connectChannel(runtime: ChannelRuntime): void {
    if (!this.settings) {
      return;
    }

    runtime.socket?.removeAllListeners();
    runtime.socket?.destroy();
    runtime.state = "connecting";
    runtime.lastMessage = `Connecting to ${this.settings.triaIp}:${this.settings.port}`;
    runtime.buffer = "";
    runtime.queue = [];
    runtime.busy = false;
    runtime.active = undefined;
    this.clearResponseTimer(runtime);
    this.emit("status", this.getSummary());

    const socket = net.createConnection({
      host: this.settings.triaIp,
      port: this.settings.port
    });

    runtime.socket = socket;
    socket.setKeepAlive(true, 5000);

    socket.on("connect", () => {
      runtime.state = "connected";
      runtime.lastMessage = "Connected";
      runtime.busy = true;
      runtime.active = { scope: "greeting" };
      runtime.responseTimer = setTimeout(() => {
        if (runtime.socket === socket && runtime.active?.scope === "greeting") socket.destroy(new Error("AMP greeting timeout"));
      }, 1000);
      const greeting = ampGreeting(runtime.vtrNumber);
      socket.write(greeting, "ascii");
      void this.logger.write("TX", `${runtime.channel} greeting`, { command: greeting.replace(/\n/g, "\\n") }, "amp");
      this.emit("status", this.getSummary());
    });

    socket.on("data", (data) => {
      if (runtime.socket !== socket) {
        return;
      }
      const text = data.toString("ascii");
      runtime.buffer += text;
      void this.logger.write("RX", `${runtime.channel} raw`, { text }, "amp");

      const parsed = parseAmpMessages(runtime.buffer);
      runtime.buffer = parsed.rest;

      for (const message of parsed.messages) {
        const context = runtime.active;
        if (!context || !matchesResponse(context, message.code)) {
          // Retired inventory data has no trustworthy request generation.
          if (
            ![AMP.ID_RETURN, AMP.NO_MORE_ID, AMP.ID_DURATION_RETURN, AMP.ID_DURATION_NOT_FOUND_RETURN].some((code) => code === message.code)
          )
            this.emit("message", runtime.channel, message);
          continue;
        }
        this.clearResponseTimer(runtime);
        runtime.active = undefined;
        this.emit("message", runtime.channel, message, context);
      }
      if (!runtime.active) runtime.busy = false;
      this.drainQueue(runtime);
    });

    socket.on("error", (error) => {
      if (runtime.socket !== socket) {
        return;
      }
      runtime.state = "error";
      runtime.lastMessage = error.message;
      runtime.queue = [];
      runtime.busy = false;
      runtime.active = undefined;
      this.clearResponseTimer(runtime);
      void this.logger.write("ERROR", `${runtime.channel} socket error`, { message: error.message }, "amp");
      this.emit("status", this.getSummary());
    });

    socket.on("close", () => {
      if (runtime.socket !== socket) {
        return;
      }
      if (runtime.state !== "error") {
        runtime.state = "disconnected";
      }
      runtime.socket = null;
      runtime.queue = [];
      runtime.busy = false;
      runtime.active = undefined;
      this.clearResponseTimer(runtime);
      if (runtime.lastMessage === "Connected") {
        runtime.lastMessage = "Connection closed";
      }
      this.emit("status", this.getSummary());
    });
  }

  private drainQueue(runtime: ChannelRuntime): void {
    if (runtime.busy || !runtime.socket || runtime.state !== "connected") {
      return;
    }

    const next = runtime.queue.shift();
    if (!next) {
      return;
    }

    runtime.busy = true;
    runtime.active = next;
    runtime.socket.write(next.command, "ascii");
    runtime.lastMessage = `TX ${next.label}`;
    void this.logger.write("TX", `${runtime.channel} ${next.label}`, { command: next.command.replace(/\n/g, "\\n") }, "amp");
    runtime.responseTimer = setTimeout(() => {
      // AMP has no request IDs. Continuing after a timeout could attribute a late
      // reply to a different clip; close this channel to preserve correlation.
      this.emit("timeout", runtime.channel, next);
      runtime.lastMessage = `Timeout waiting for ${next.label}`;
      void this.logger.write("WARN", `${runtime.channel} command timeout`, { label: next.label }, "amp");
      runtime.socket?.destroy(new Error(runtime.lastMessage));
    }, 1000);
  }

  private clearResponseTimer(runtime: ChannelRuntime): void {
    if (runtime.responseTimer) {
      clearTimeout(runtime.responseTimer);
      runtime.responseTimer = null;
    }
  }
}
