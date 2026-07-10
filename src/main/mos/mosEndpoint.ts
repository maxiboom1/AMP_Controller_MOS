import { EventEmitter } from "node:events";
import net from "node:net";
import type { MosSettings } from "../../shared/types.js";
import { MosFrameAccumulator } from "./mosFraming.js";
import type { MosEndpointName, MosEndpointRole, MosEndpointStatusUpdate } from "./mosTypes.js";

export interface MosEndpointOptions {
  name: MosEndpointName;
  role: MosEndpointRole;
  portKind: "media" | "rundown";
  settings: () => MosSettings;
}

export interface MosEndpointEvents {
  message: [rawXml: string, endpoint: MosEndpoint];
  status: [update: MosEndpointStatusUpdate];
}

export class MosEndpoint extends EventEmitter {
  private server: net.Server | null = null;
  private socket: net.Socket | null = null;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private stopped = true;
  private frame = new MosFrameAccumulator();

  constructor(private options: MosEndpointOptions) {
    super();
  }

  get name(): MosEndpointName {
    return this.options.name;
  }

  get role(): MosEndpointRole {
    return this.options.role;
  }

  start(): void {
    this.stopped = false;
    if (this.options.role === "client") {
      this.startClient();
      return;
    }
    this.startListener();
  }

  stop(): void {
    this.stopped = true;
    this.clearReconnect();
    this.frame.reset();
    this.socket?.destroy();
    this.socket = null;
    this.server?.close();
    this.server = null;
    this.emitStatus("disconnected", "Stopped");
  }

  send(rawXml: string): boolean {
    if (!this.socket || this.socket.destroyed || !this.socket.writable) {
      this.emitStatus(this.options.role === "listener" && this.server ? "connected" : "disconnected", "Send skipped: no active socket");
      return false;
    }

    this.socket.write(Buffer.from(rawXml, "utf8"));
    return true;
  }

  canSend(): boolean {
    return Boolean(this.socket && !this.socket.destroyed && this.socket.writable);
  }

  on<K extends keyof MosEndpointEvents>(event: K, listener: (...args: MosEndpointEvents[K]) => void): this {
    return super.on(event, listener);
  }

  private startClient(): void {
    this.clearReconnect();
    this.socket?.destroy();
    this.frame.reset();

    const settings = this.options.settings();
    const port = this.port(settings);
    const socket = net.createConnection({ host: settings.octopusIp, port });
    this.socket = socket;
    this.emitStatus("connecting", `Connecting to ${settings.octopusIp}:${port}`);

    socket.on("connect", () => {
      this.emitStatus("connected", `Connected to ${settings.octopusIp}:${port}`);
    });
    socket.on("data", (chunk) => this.handleData(chunk));
    socket.on("close", () => {
      this.socket = null;
      if (this.stopped) {
        this.emitStatus("disconnected", "Closed");
        return;
      }
      this.emitStatus("disconnected", `Closed, reconnecting in ${settings.reconnectMs} ms`);
      this.scheduleReconnect();
    });
    socket.on("error", (error) => {
      this.emitStatus("error", error.message);
    });
  }

  private startListener(): void {
    if (this.server) {
      return;
    }

    const settings = this.options.settings();
    const port = this.port(settings);
    const server = net.createServer((socket) => {
      this.socket?.destroy();
      this.socket = socket;
      this.frame.reset();
      this.emitStatus("connected", `Accepted ${socket.remoteAddress ?? "client"}:${socket.remotePort ?? ""}`);
      socket.on("data", (chunk) => this.handleData(chunk));
      socket.on("close", () => {
        if (this.socket === socket) {
          this.socket = null;
        }
        if (!this.stopped) {
          this.emitStatus("connected", `Listening on ${settings.localHost}:${port}`);
        }
      });
      socket.on("error", (error) => {
        this.emitStatus("error", error.message);
      });
    });

    this.server = server;
    server.listen({ host: settings.localHost, port }, () => {
      this.emitStatus("connected", `Listening on ${settings.localHost}:${port}`);
    });
    server.on("error", (error) => {
      this.emitStatus("error", error.message);
    });
    server.on("close", () => {
      if (!this.stopped) {
        this.emitStatus("disconnected", "Listener closed");
      }
    });
  }

  private handleData(chunk: Buffer): void {
    for (const message of this.frame.push(chunk)) {
      this.emit("message", message, this);
    }
  }

  private scheduleReconnect(): void {
    this.clearReconnect();
    this.reconnectTimer = setTimeout(() => {
      if (!this.stopped) {
        this.startClient();
      }
    }, this.options.settings().reconnectMs);
  }

  private clearReconnect(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private port(settings: MosSettings): number {
    return this.options.portKind === "media" ? settings.mediaPort : settings.rundownPort;
  }

  private emitStatus(state: MosEndpointStatusUpdate["state"], lastMessage: string): void {
    this.emit("status", {
      name: this.options.name,
      state,
      lastMessage
    });
  }
}
