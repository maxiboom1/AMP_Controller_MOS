import { EventEmitter } from "node:events";
import type { OpenGearStatus } from "../../shared/types.js";
import type { OpenGearClient } from "./client.js";
import type { ChannelRepeatUpdate } from "./repeat.js";

/** Owns the OGP session and hands inventory over only after a validated full list. */
export class OpenGearInventoryFeed extends EventEmitter {
  active = false;
  source: "none" | "amp" | "opengear" = "none";
  paths: string[] | null = null;
  status: OpenGearStatus = { state: "disconnected", ready: false, endpoint: "", lastInventoryAt: null };
  private initialWait: NodeJS.Timeout | null = null;

  constructor(private client: OpenGearClient) {
    super();
    client.on("inventory", (paths: string[]) => {
      if (!this.active) return;
      this.clearWait();
      this.paths = paths;
      this.source = "opengear";
      this.emit("inventory", paths);
    });
    client.on("repeat", (update: ChannelRepeatUpdate) => {
      if (this.active) this.emit("repeat", update);
    });
    client.on("status", (status: OpenGearStatus) => {
      if (!this.active && status.state !== "disconnected") return;
      this.status = { ...status };
      if (this.active && (status.state === "error" || status.state === "disconnected")) this.fallback();
      this.emit("status");
    });
  }

  connect(host: string): void {
    this.clearWait();
    this.active = true;
    this.source = "none";
    this.paths = null;
    this.initialWait = setTimeout(() => this.fallback(), 5000);
    this.client.connect(host);
  }

  disconnect(): void {
    this.active = false;
    this.clearWait();
    this.paths = null;
    this.source = "none";
    this.client.disconnect();
  }

  requestInventory(): void {
    this.client.requestInventory();
  }

  private fallback(): void {
    this.clearWait();
    if (!this.active || this.source === "amp") return;
    this.source = "amp";
    this.emit("fallback");
  }

  private clearWait(): void {
    if (this.initialWait) clearTimeout(this.initialWait);
    this.initialWait = null;
  }
}
