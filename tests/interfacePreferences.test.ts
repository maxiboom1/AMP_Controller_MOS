import { mkdtemp, readFile, writeFile, mkdir, rm, rmdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve, sep } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { InterfacePreferences } from "../src/main/interfacePreferences.js";
import { installInterfacePreferenceIpc } from "../src/main/interfacePreferenceIpc.js";
import {
  FACTORY_STYLE_VALUES,
  LEGACY_STYLE_DEFAULTS,
  migrateLegacyStyles,
  sanitizeUiStyles,
  UI_STYLE_CONTROLS,
  uiStyleVariables
} from "../src/shared/uiStyles.js";
import { UI_FACTORY_VALUES } from "../src/shared/uiFactoryValues.js";
import { clampPaneWidths, sanitizeColumnWidths, fitTableColumns, factoryColumnWidths } from "../src/shared/uiLayout.js";

const ipc = vi.hoisted(() => ({ handle: vi.fn() }));
vi.mock("electron", () => ({ ipcMain: ipc }));
const directories: string[] = [];
async function profile() {
  const directory = await mkdtemp(join(tmpdir(), "amp-style-test-"));
  directories.push(directory);
  return { directory, styles: new InterfacePreferences(directory) };
}
afterEach(async () => {
  for (const directory of directories.splice(0)) {
    if (!resolve(directory).startsWith(resolve(tmpdir()) + sep + "amp-style-test-")) throw new Error("Unexpected cleanup target");
    await rm(directory, { recursive: true, force: true });
  }
  ipc.handle.mockClear();
});
describe("interface preferences", () => {
  it("promotes all captured values and derives TC colors from the factory definition", () => {
    expect(FACTORY_STYLE_VALUES).toEqual(UI_FACTORY_VALUES);
    for (const [key, value] of Object.entries(UI_FACTORY_VALUES)) expect(FACTORY_STYLE_VALUES[key]).toBe(value);
    expect(uiStyleVariables({})["--ui-time-background-alpha"]).toBe("rgba(82, 82, 82, 0.21)");
    expect(FACTORY_STYLE_VALUES).toMatchObject({
      "channel-width": 357,
      "source-width": 263,
      "time-weight": 400,
      "status-height": 27,
      "button-primary": "#000000",
      "button-active-background": "#257954",
      "time-playing-background": "#16492b",
      "time-playing-color": "#75ff63",
      "status-idle-fill": "transparent"
    });
    expect(new Set(UI_STYLE_CONTROLS.map((control) => control.key)).size).toBe(UI_STYLE_CONTROLS.length);
  });
  it("accepts bounded typed values, restricting transparent fill to Idle", () => {
    expect(
      sanitizeUiStyles({
        "time-weight": 500,
        "time-color": "#AABBCC",
        "top-height": 5000,
        "channel-height": NaN,
        "time-size": 12.5,
        "button-background": "red; display:none",
        "slider-position": 60,
        "status-playing-fill": "transparent",
        "status-idle-fill": "#ABCDEF"
      })
    ).toEqual({ "time-weight": 500, "time-color": "#aabbcc", "status-idle-fill": "#abcdef" });
    expect(sanitizeUiStyles(null)).toEqual({});
    expect(sanitizeUiStyles([])).toEqual({});
  });
  it("preserves omitted 4.3 defaults during migration", () => {
    const migrated = migrateLegacyStyles({});
    const resolved = { ...FACTORY_STYLE_VALUES, ...migrated };
    for (const [key, value] of Object.entries(LEGACY_STYLE_DEFAULTS)) expect(resolved[key]).toBe(value);
    expect(uiStyleVariables(migrated)["--ui-time-background-alpha"]).toBe("rgba(26, 26, 26, 0.25)");
    expect(migrateLegacyStyles(UI_FACTORY_VALUES)).toEqual({});
  });
  it("starts without a developer config and leaves playback state untouched", async () => {
    const { directory, styles } = await profile();
    await writeFile(join(directory, "tria-controller.json"), "preserve exact playback state");
    await writeFile(join(directory, "developer-tools.json"), "invalid obsolete config");
    await styles.initialize();
    expect(styles.state()).toMatchObject({ values: {}, columnWidths: factoryColumnWidths(), error: null });
    await styles.save({ values: { "time-weight": 500 } });
    expect(await readFile(join(directory, "tria-controller.json"), "utf8")).toBe("preserve exact playback state");
    expect(await readFile(join(directory, "developer-tools.json"), "utf8")).toBe("invalid obsolete config");
  });
  it("archives v1 before migrating and preserves appearance across restart", async () => {
    const { directory, styles } = await profile();
    const original = JSON.stringify({ schemaVersion: 1, values: { "time-weight": 500 } });
    await writeFile(styles.stylesPath, original);
    await styles.initialize();
    expect(await readFile(`${styles.stylesPath}.v1-backup`, "utf8")).toBe(original);
    expect(JSON.parse(await readFile(styles.stylesPath, "utf8")).schemaVersion).toBe(2);
    const restarted = new InterfacePreferences(directory);
    await restarted.initialize();
    expect(restarted.state().values).toEqual(styles.state().values);
    expect(styles.state().values).toMatchObject({ "channel-width": 320, "time-weight": 500 });
  });
  it("flushes the final rapid edit and persists independent column widths", async () => {
    const { styles, directory } = await profile();
    await styles.initialize();
    const saves = [
      styles.save({ values: { "time-weight": 500 } }),
      styles.save({ values: { "time-weight": 600 }, columnWidths: { newsroom: { story: 200 }, manual: { clip: 500 } } })
    ];
    await styles.flush();
    await Promise.all(saves);
    const restarted = new InterfacePreferences(directory);
    await restarted.initialize();
    expect(restarted.state()).toMatchObject({
      values: { "time-weight": 600 },
      columnWidths: { manual: { clip: 500 }, newsroom: { story: 200 } }
    });
  });
  it("permanently resets styles and widths without deleting other files", async () => {
    const { styles, directory } = await profile();
    await styles.initialize();
    await writeFile(join(directory, "catalog.json"), "untouched");
    await styles.save({ values: { "time-color": "#123456" }, columnWidths: { manual: { clip: 500 } } });
    await styles.reset();
    expect(JSON.parse(await readFile(styles.stylesPath, "utf8"))).toEqual({
      schemaVersion: 2,
      values: {},
      columnWidths: factoryColumnWidths()
    });
    expect(await readFile(join(directory, "catalog.json"), "utf8")).toBe("untouched");
  });
  it("reports corrupt or unsupported files without rewriting them", async () => {
    for (const text of ["{invalid", '{"schemaVersion":3,"values":{}}', '{"schemaVersion":2,"values":[]}']) {
      const { styles } = await profile();
      await writeFile(styles.stylesPath, text);
      await styles.initialize();
      expect(styles.state()).toMatchObject({ values: {}, error: expect.stringContaining("Cannot load") });
      expect(await readFile(styles.stylesPath, "utf8")).toBe(text);
    }
  });
  it("persists playing colors and restores both captured grids while keeping user resizing independent", async () => {
    const { styles } = await profile();
    await styles.initialize();
    await styles.save({
      values: { "button-active-background": "#123456", "time-playing-background": "#223344", "time-playing-color": "#aabbcc" },
      columnWidths: { manual: { clip: 500 }, newsroom: { story: 220 } }
    });
    await styles.initialize();
    expect(styles.state().values).toEqual({
      "button-active-background": "#123456",
      "time-playing-background": "#223344",
      "time-playing-color": "#aabbcc"
    });
    expect(styles.state().columnWidths.manual.clip).toBe(500);
    expect(styles.state().columnWidths.newsroom.story).toBe(220);
    await styles.reset();
    expect(styles.state().values).toEqual({});
    expect(styles.state().columnWidths).toEqual(factoryColumnWidths());
    const modified = factoryColumnWidths();
    modified.manual.clip = 123;
    expect(factoryColumnWidths().manual.clip).toBe(1026);
  });
  it("surfaces save failure and allows retry", async () => {
    const { styles } = await profile();
    await styles.initialize();
    await mkdir(styles.stylesPath);
    await expect(styles.save({ values: { "time-weight": 500 } })).rejects.toThrow("Cannot save");
    await rmdir(styles.stylesPath);
    await styles.save({ values: { "time-weight": 500 } });
    expect(styles.state().error).toBeNull();
  });
  it("provides get/save/reset IPC without developer gating", async () => {
    const { styles } = await profile();
    await styles.initialize();
    installInterfacePreferenceIpc(styles);
    const handlers = Object.fromEntries(ipc.handle.mock.calls);
    await handlers["interfacePreferences:save"]({}, { values: { "time-weight": 500 } });
    expect(handlers["interfacePreferences:get"]().values).toEqual({ "time-weight": 500 });
    await handlers["interfacePreferences:reset"]();
    expect(styles.state().values).toEqual({});
  });
});
describe("resizable layouts", () => {
  it("validates mode-specific widths and computes aligned column templates", () => {
    const widths = sanitizeColumnWidths({
      manual: { clip: 500, loop: 12, remove: 90 },
      newsroom: { story: 200, clip: Infinity, channel: -1 }
    });
    expect(widths).toEqual({ manual: { clip: 500 }, newsroom: { story: 200 } });
    expect(fitTableColumns("manual", widths, 794).clip).toBe(500);
    expect(fitTableColumns("manual", widths, 716).clip).toBe(422);
    expect(fitTableColumns("newsroom", widths, 800).story).toBeGreaterThanOrEqual(64);
    expect(widths.newsroom.story).toBe(200);
  });
  it("clamps pane sizes while preserving room for the central table", () => {
    expect(clampPaneWidths(332, 300, 1120)).toEqual({ channel: 332, source: 300 });
    const result = clampPaneWidths(900, 900, 1120);
    expect(result.channel).toBeGreaterThanOrEqual(280);
    expect(result.source).toBeGreaterThanOrEqual(160);
    expect(result.channel + result.source).toBeLessThanOrEqual(740);
  });
});
