import { mkdtemp, readFile, writeFile, mkdir, rm, rmdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve, sep } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DeveloperStyles } from "../src/main/developerStyles.js";
import { installDeveloperStyleIpc } from "../src/main/developerStyleIpc.js";
import { sanitizeUiStyles, UI_STYLE_CONTROLS, uiStyleVariables } from "../src/shared/uiStyles.js";

const ipc = vi.hoisted(() => ({ handle: vi.fn() }));
vi.mock("electron", () => ({ ipcMain: ipc }));
const directories: string[] = [];
async function profile(enabled: unknown = true) {
  const directory = await mkdtemp(join(tmpdir(), "amp-style-test-"));
  directories.push(directory);
  if (enabled !== undefined) await writeFile(join(directory, "developer-tools.json"), JSON.stringify({ devmode: enabled }));
  return { directory, styles: new DeveloperStyles(directory) };
}
afterEach(async () => {
  for (const directory of directories.splice(0)) {
    if (!resolve(directory).startsWith(resolve(tmpdir()) + sep + "amp-style-test-")) throw new Error("Unexpected test cleanup target");
    await rm(directory, { recursive: true, force: true });
  }
  ipc.handle.mockClear();
});

describe("developer styling boundaries", () => {
  it("accepts only allowlisted, bounded values and rejects injected CSS, invalid numbers and unknown controls", () => {
    expect(
      sanitizeUiStyles({
        "time-weight": 500,
        "channel-width": 400,
        "time-color": "#AABBCC",
        "top-height": 5000,
        "channel-height": NaN,
        "time-size": 12.5,
        "button-background": "red; display:none",
        "slider-position": 60,
        "clip-name": "unsafe",
        "list-color": "#eeeeee"
      })
    ).toEqual({ "channel-width": 400, "time-weight": 500, "time-color": "#aabbcc" });
    expect(sanitizeUiStyles(null)).toEqual({});
    expect(sanitizeUiStyles([])).toEqual({});
  });
  it("keeps release defaults, including regular TC weight, and derives safe opacity", () => {
    const vars = uiStyleVariables({ "time-background": "#123456", "time-opacity": 50 });
    expect(vars["--ui-time-background-alpha"]).toBe("rgba(18, 52, 86, 0.5)");
    expect(vars["--ui-time-weight"]).toBe("400");
    expect(vars["--ui-channel-width"]).toBe("320px");
    expect(new Set(UI_STYLE_CONTROLS.map((control) => control.key)).size).toBe(UI_STYLE_CONTROLS.length);
  });
  it.each([false, "true", 1, null])("hides the editor and rejects writes when devmode is %s", async (enabled) => {
    const { styles } = await profile(enabled);
    await styles.initialize();
    expect(styles.state().enabled).toBe(false);
    await expect(styles.save({ "time-weight": 500 })).rejects.toThrow("disabled");
    await expect(readFile(styles.stylesPath)).rejects.toMatchObject({ code: "ENOENT" });
  });
  it("uses defaults with missing files without modifying the playback profile", async () => {
    const { directory, styles } = await profile();
    await rm(styles.configPath);
    await writeFile(join(directory, "tria-controller.json"), "preserve exact playback state");
    await styles.initialize();
    expect(styles.state()).toMatchObject({ enabled: false, values: {}, error: null });
    expect(await readFile(join(directory, "tria-controller.json"), "utf8")).toBe("preserve exact playback state");
  });
  it("persists the latest rapid edit, flushes on shutdown and applies it with developer mode off after restart", async () => {
    const { styles, directory } = await profile();
    await styles.initialize();
    const saves = [styles.save({ "time-weight": 500 }), styles.save({ "time-weight": 600, "clip-color": "#abcdef" })];
    await styles.flush();
    await Promise.all(saves);
    expect(JSON.parse(await readFile(styles.stylesPath, "utf8")).values).toEqual({ "time-weight": 600, "clip-color": "#abcdef" });
    await writeFile(styles.configPath, '{"devmode":false}');
    const restarted = new DeveloperStyles(directory);
    await restarted.initialize();
    expect(restarted.state()).toMatchObject({ enabled: false, values: { "time-weight": 600, "clip-color": "#abcdef" } });
    await expect(restarted.save({})).rejects.toThrow("disabled");
  });
  it("resets saved overrides without deleting any unrelated state", async () => {
    const { styles } = await profile();
    await styles.initialize();
    await styles.save({ "time-color": "#123456" });
    await styles.save({});
    expect(JSON.parse(await readFile(styles.stylesPath, "utf8"))).toEqual({ schemaVersion: 1, values: {} });
  });
  it("reports corrupt/unsupported style files while leaving startup and the source file intact", async () => {
    for (const text of ["{invalid", '{"schemaVersion":2,"values":{}}', '{"schemaVersion":1,"values":[]}']) {
      const { styles } = await profile();
      await writeFile(styles.stylesPath, text);
      await styles.initialize();
      expect(styles.state()).toMatchObject({ enabled: true, values: {}, error: expect.stringContaining("Cannot load") });
      expect(await readFile(styles.stylesPath, "utf8")).toBe(text);
    }
  });
  it("fails closed on malformed developer config but still loads valid saved styles", async () => {
    const { styles } = await profile();
    await writeFile(styles.configPath, "invalid");
    await writeFile(styles.stylesPath, '{"schemaVersion":1,"values":{"time-weight":500}}');
    await styles.initialize();
    expect(styles.state()).toMatchObject({ enabled: false, values: { "time-weight": 500 }, error: expect.stringContaining("config") });
  });
  it("surfaces write failure and allows retry after the filesystem becomes writable", async () => {
    const { styles } = await profile();
    await styles.initialize();
    await mkdir(styles.stylesPath);
    await expect(styles.save({ "time-weight": 500 })).rejects.toThrow("Cannot save");
    await rmdir(styles.stylesPath);
    await styles.save({ "time-weight": 500 });
    expect(styles.state().error).toBeNull();
    expect(JSON.parse(await readFile(styles.stylesPath, "utf8")).values["time-weight"]).toBe(500);
  });
  it("enforces the developer gate through IPC as well as hiding the editor", async () => {
    const { styles } = await profile(false);
    await styles.initialize();
    installDeveloperStyleIpc(styles);
    const handlers = Object.fromEntries(ipc.handle.mock.calls);
    expect(handlers["developerStyles:get"]()).toMatchObject({ enabled: false });
    await expect(handlers["developerStyles:save"]({}, { "time-weight": 500 })).rejects.toThrow("disabled");
  });
});
