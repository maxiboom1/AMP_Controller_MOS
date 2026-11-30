import { app, shell } from "electron";
import { appendFile, mkdir } from "node:fs/promises";
import { join } from "node:path";
import type { LoggingLevel, ProtocolLoggingLevel } from "../shared/types.js";

export type LogDomain = "app" | "amp" | "mos";

interface LogLevels {
  app: LoggingLevel;
  amp: ProtocolLoggingLevel;
  mos: ProtocolLoggingLevel;
}

export class AppLogger {
  private logDir = "";
  private levels: LogLevels = { app: "normal", amp: "normal", mos: "normal" };

  async init(): Promise<void> {
    this.logDir = join(app.getPath("userData"), "logs");
    await mkdir(this.logDir, { recursive: true });
  }

  get directory(): string {
    return this.logDir;
  }

  get isAmpDebug(): boolean {
    return this.levels.amp === "debug";
  }

  setLevels(levels: LogLevels): void {
    this.levels = { ...levels };
  }

  async write(level: "INFO" | "WARN" | "ERROR" | "TX" | "RX", message: string, data?: unknown, domain: LogDomain = "app"): Promise<void> {
    if (!this.logDir) {
      return;
    }
    const configuredLevel = this.levels[domain];
    if (configuredLevel === "off" || ((level === "TX" || level === "RX") && configuredLevel !== "debug")) {
      return;
    }

    const date = new Date();
    const day = date.toISOString().slice(0, 10);
    const line = JSON.stringify({
      at: date.toISOString(),
      domain,
      level,
      message,
      data
    });

    await appendFile(join(this.logDir, `${day}.log`), `${line}\n`, "utf8");
  }

  async openFolder(): Promise<string> {
    await shell.openPath(this.logDir);
    return this.logDir;
  }
}
