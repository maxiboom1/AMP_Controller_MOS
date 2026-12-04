import { copyFile, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { constants } from "node:fs";
import { join } from "node:path";
import { migrateLegacyStyles, sanitizeInterfacePreferences, type InterfacePreferenceState } from "../shared/uiStyles.js";

// Dedicated UI preferences; never touches playlists, MOS or playback configuration.
export class InterfacePreferences {
  readonly stylesPath: string;
  private preferences = sanitizeInterfacePreferences(null);
  private error: string | null = null;
  private pending = false;
  private writing: Promise<void> | null = null;

  constructor(private readonly directory: string) {
    this.stylesPath = join(directory, "ui-style-overrides.json");
  }

  async initialize(): Promise<void> {
    try {
      const saved = JSON.parse(await readFile(this.stylesPath, "utf8"));
      if (![1, 2].includes(saved?.schemaVersion) || !saved.values || typeof saved.values !== "object" || Array.isArray(saved.values))
        throw new Error("Expected a supported schemaVersion and a values object");
      if (saved.schemaVersion === 1) {
        try {
          await copyFile(this.stylesPath, `${this.stylesPath}.v1-backup`, constants.COPYFILE_EXCL);
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
        }
        await this.save({ values: migrateLegacyStyles(saved.values), columnWidths: {} });
      } else this.preferences = sanitizeInterfacePreferences(saved);
    } catch (error) {
      if (!isMissing(error)) this.error = `Cannot load saved styling: ${message(error)}`;
    }
  }

  state(): InterfacePreferenceState {
    return {
      ...sanitizeInterfacePreferences(this.preferences),
      stylesPath: this.stylesPath,
      error: this.error
    };
  }

  async save(input: unknown): Promise<void> {
    this.preferences = sanitizeInterfacePreferences(input);
    this.pending = true;
    this.writing ??= this.drain();
    await this.writing;
    if (this.error) throw new Error(this.error);
  }

  async flush(): Promise<void> {
    await this.writing;
  }

  async reset(): Promise<void> {
    await this.save({});
  }

  private async drain(): Promise<void> {
    // Coalesce slider events; a single ordered writer always finishes with the latest values.
    await new Promise((resolve) => setTimeout(resolve, 30));
    try {
      while (this.pending) {
        this.pending = false;
        const text = JSON.stringify({ schemaVersion: 2, ...this.preferences }, null, 2) + "\n";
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
