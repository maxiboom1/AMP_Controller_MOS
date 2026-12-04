import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { sanitizeUiStyles, type DeveloperStyleState, type UiStyleValues } from "../shared/uiStyles.js";

// Dedicated local developer files; never touches playlists, MOS or playback configuration.
export class DeveloperStyles {
  readonly configPath: string;
  readonly stylesPath: string;
  private enabled = false;
  private values: UiStyleValues = {};
  private error: string | null = null;
  private pending = false;
  private writing: Promise<void> | null = null;

  constructor(private readonly directory: string) {
    this.configPath = join(directory, "developer-tools.json");
    this.stylesPath = join(directory, "ui-style-overrides.json");
  }

  async initialize(): Promise<void> {
    try {
      const config = JSON.parse(await readFile(this.configPath, "utf8"));
      this.enabled = config?.devmode === true;
    } catch (error) {
      if (!isMissing(error)) this.error = `Cannot read developer config: ${message(error)}`;
    }
    try {
      const saved = JSON.parse(await readFile(this.stylesPath, "utf8"));
      if (saved?.schemaVersion !== 1 || !saved.values || typeof saved.values !== "object" || Array.isArray(saved.values))
        throw new Error("Expected schemaVersion 1 and a values object");
      this.values = sanitizeUiStyles(saved.values);
    } catch (error) {
      if (!isMissing(error)) this.error = `Cannot load saved styling: ${message(error)}`;
    }
  }

  state(): DeveloperStyleState {
    return {
      enabled: this.enabled,
      values: { ...this.values },
      configPath: this.configPath,
      stylesPath: this.stylesPath,
      error: this.error
    };
  }

  async save(input: unknown): Promise<void> {
    if (!this.enabled) throw new Error("Developer style editing is disabled. Set devmode to true and restart.");
    this.values = sanitizeUiStyles(input);
    this.pending = true;
    this.writing ??= this.drain();
    await this.writing;
    if (this.error) throw new Error(this.error);
  }

  async flush(): Promise<void> {
    await this.writing;
  }

  private async drain(): Promise<void> {
    // Coalesce slider events; a single ordered writer always finishes with the latest values.
    await new Promise((resolve) => setTimeout(resolve, 30));
    try {
      while (this.pending) {
        this.pending = false;
        const text = JSON.stringify({ schemaVersion: 1, values: this.values }, null, 2) + "\n";
        try {
          await mkdir(this.directory, { recursive: true });
          await writeFile(`${this.stylesPath}.tmp`, text, "utf8");
          await rename(`${this.stylesPath}.tmp`, this.stylesPath);
          this.error = null;
        } catch (error) {
          this.error = `Cannot save styling: ${message(error)}`;
        }
      }
    } finally {
      this.writing = null;
    }
  }
}

function isMissing(error: unknown): boolean {
  return (error as NodeJS.ErrnoException)?.code === "ENOENT";
}
function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
