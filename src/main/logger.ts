import { app, shell } from "electron";
import { appendFile, mkdir } from "node:fs/promises";
import { join } from "node:path";
import type { LoggingLevel } from "../shared/types.js";

export class AppLogger {
  private logDir = "";
  private level: LoggingLevel = "normal";
  private pending: Array<{ file: string; line: string; resolve: () => void }> = [];
  private timer: NodeJS.Timeout | null = null;
  private writing: Promise<void> = Promise.resolve();

  get isDebug(): boolean {
    return this.level === "debug";
  }

  async init(): Promise<void> {
    this.logDir = join(app.getPath("userData"), "logs");
    await mkdir(this.logDir, { recursive: true });
  }

  get directory(): string {
    return this.logDir;
  }

  setLevel(level: LoggingLevel): void {
    this.level = level;
  }

  async write(level: "INFO" | "WARN" | "ERROR" | "TX" | "RX", message: string, data?: unknown): Promise<void> {
    if (!this.logDir) {
      return;
    }
    if ((level === "TX" || level === "RX") && this.level !== "debug") {
      return;
    }

    const date = new Date();
    const day = date.toISOString().slice(0, 10);
    const line = JSON.stringify({
      at: date.toISOString(),
      level,
      message,
      data: message.startsWith("opengear.") && !this.isDebug ? undefined : data
    });

    return new Promise<void>((resolve) => {
      this.pending.push({ file: join(this.logDir, `${day}.log`), line: `${line}\n`, resolve });
      if (!this.timer)
        this.timer = setTimeout(() => {
          void this.flush();
        }, 50);
    });
  }

  async flush(): Promise<void> {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const batch = this.pending.splice(0);
    this.writing = this.writing.then(async () => {
      const files = new Map<string, string[]>();
      for (const entry of batch) {
        const lines = files.get(entry.file) ?? [];
        lines.push(entry.line);
        files.set(entry.file, lines);
      }
      try {
        for (const [file, lines] of files) await appendFile(file, lines.join(""), "utf8");
      } catch (error) {
        // Logging failure must not reject unobserved promises or stop playback.
        console.error("Log write failed", error);
      } finally {
        batch.forEach((entry) => entry.resolve());
      }
    });
    await this.writing;
    if (this.pending.length) await this.flush();
  }

  async openFolder(): Promise<string> {
    await shell.openPath(this.logDir);
    return this.logDir;
  }
}
