import { UI_FACTORY_VALUES } from "./uiFactoryValues.js";
import { factoryColumnWidths, sanitizeColumnWidths, type ColumnWidths } from "./uiLayout.js";
// The effective catalog is the single source of release defaults.
interface StyleBase {
  key: string;
  group: string;
  label: string;
  variable: string;
}
interface NumberStyle extends StyleBase {
  kind: "number";
  default: number;
  min: number;
  max: number;
  step: number;
  unit: string;
}
interface ColorStyle extends StyleBase {
  kind: "color";
  default: string;
  transparent?: boolean;
}
interface ChoiceStyle extends StyleBase {
  kind: "choice";
  default: number;
  options: number[];
}
export type UiStyleControl = NumberStyle | ColorStyle | ChoiceStyle;
const number = (group: string, key: string, label: string, value: number, min: number, max: number, unit = "px"): NumberStyle => ({
  group,
  key,
  label,
  variable: `--ui-${key}`,
  kind: "number",
  default: value,
  min,
  max,
  step: 1,
  unit
});
const color = (group: string, key: string, label: string, value: string): ColorStyle => ({
  group,
  key,
  label,
  variable: `--ui-${key}`,
  kind: "color",
  default: value
});
const weight = (group: string, key: string, label: string, value: number): ChoiceStyle => ({
  group,
  key,
  label,
  variable: `--ui-${key}`,
  kind: "choice",
  default: value,
  options: [300, 400, 500, 600, 700]
});

const legacyControls: readonly UiStyleControl[] = [
  number("Layout", "channel-width", "Channels width", 320, 280, 440),
  number("Layout", "source-width", "Sidebar width", 208, 160, 300),
  number("Layout", "divider-width", "Pane divider", 2, 0, 6),
  color("Layout", "divider-color", "Pane divider color", "#191a24"),
  color("Layout", "background", "Workspace background", "#212121"),
  color("Layout", "text", "Default text", "#eeeeee"),
  number("Top bar", "top-height", "Height", 38, 34, 64),
  color("Top bar", "top-background", "Background", "#1a1a1a"),
  color("Top bar", "top-color", "App name color", "#eeeeee"),
  color("Top bar", "top-border", "Bottom divider", "#343434"),
  number("Top bar", "top-size", "App name size", 12, 10, 20),
  number("Second bar", "section-height", "Height", 36, 34, 60),
  color("Second bar", "section-background", "Background", "#1f1f1f"),
  color("Second bar", "section-color", "Text", "#a5a2a2"),
  color("Second bar", "section-border", "Bottom divider", "#343434"),
  number("Second bar", "section-size", "Text size", 12, 10, 18),
  number("Second bar", "section-padding", "Side padding", 10, 4, 20),
  number("Channel frame", "channel-height", "Preferred height", 224, 200, 360),
  number("Channel frame", "channel-padding", "Padding", 10, 4, 20),
  number("Channel frame", "channel-gap", "Section gap", 16, 4, 24),
  color("Channel frame", "channel-background", "Idle / cued background", "#131816"),
  color("Channel frame", "channel-playing", "Playing background", "#26332e"),
  color("Channel frame", "channel-border", "Channel divider", "#191a24"),
  number("Channel heading", "channel-head-height", "Height", 24, 20, 40),
  number("Channel heading", "channel-letter-size", "Letter size", 20, 14, 32),
  weight("Channel heading", "channel-letter-weight", "Letter weight", 400),
  color("Channel heading", "channel-letter-color", "Letter color", "#ffffff"),
  number("Clip name", "clip-size", "Text size", 16, 10, 24),
  color("Clip name", "clip-color", "Text color", "#eeeeee"),
  number("Timecodes", "time-size", "Maximum value size", 15, 10, 22),
  weight("Timecodes", "time-weight", "Value weight", 400),
  number("Timecodes", "time-label-size", "Label size", 11, 8, 16),
  color("Timecodes", "time-color", "Value color", "#4bb83f"),
  color("Timecodes", "time-label-color", "Label color", "#b7b6bd"),
  color("Timecodes", "time-background", "Background", "#1a1a1a"),
  number("Timecodes", "time-opacity", "Background opacity", 25, 0, 100, "%"),
  color("Timecodes", "time-border", "Border", "#45434a"),
  number("Timecodes", "time-padding-x", "Horizontal padding", 8, 2, 16),
  number("Timecodes", "time-padding-y", "Vertical padding", 5, 0, 12),
  number("Timecodes", "time-radius", "Corner radius", 4, 0, 16),
  number("Timecodes", "time-gap", "TC / REM gap", 8, 2, 20),
  color("Position rail", "slider-track", "Track", "#636169"),
  color("Position rail", "slider-fill", "Fill", "#257954"),
  color("Position rail", "slider-thumb", "Thumb", "#eeeeee"),
  number("Position rail", "slider-height", "Track height", 4, 2, 12),
  number("Position rail", "slider-thumb-size", "Thumb size", 13, 6, 24),
  number("Position rail", "slider-area-height", "Block height", 25, 24, 48),
  number("Transport buttons", "button-width", "Width", 33, 28, 52),
  number("Transport buttons", "button-height", "Height", 26, 24, 42),
  number("Transport buttons", "button-gap", "Gap", 4, 2, 12),
  color("Transport buttons", "button-background", "Background", "#25252a"),
  color("Transport buttons", "button-color", "Icon color", "#d5d5d5"),
  color("Transport buttons", "button-primary", "Inactive Play background", "#257954"),
  color("Transport buttons", "button-border", "Border", "#3a3a3a"),
  number("Transport buttons", "button-radius", "Corner radius", 4, 0, 12),
  color("Transport buttons", "button-eject", "Eject color", "#dc8383"),
  number("Playlist / Newsroom", "list-height", "Row height", 42, 34, 64),
  color("Playlist / Newsroom", "list-background", "Background", "#212121"),
  color("Playlist / Newsroom", "list-color", "Text", "#eeeeee"),
  number("Playlist / Newsroom", "list-size", "Text size", 12, 10, 18),
  number("Playlist / Newsroom", "list-clip-size", "Clip name size", 12, 10, 20),
  color("Playlist / Newsroom", "list-border", "Row separator", "#1d1d25"),
  color("Playlist / Newsroom", "list-selection", "Selected background", "#1d3a37"),
  color("Playlist / Newsroom", "list-selection-border", "Selected outline", "#008e63"),
  number("Sidebar", "source-height", "Row height", 34, 28, 56),
  color("Sidebar", "source-background", "Background", "#1a1a1a"),
  color("Sidebar", "source-color", "Text", "#eeeeee"),
  color("Sidebar", "source-clip-color", "Inventory clip text", "#d7d7d7"),
  number("Sidebar", "source-size", "Text size", 12, 10, 18),
  color("Sidebar", "source-selection", "Selected background", "#1d3a37"),
  number("Footer", "footer-height", "Minimum height", 26, 22, 44),
  color("Footer", "footer-background", "Background", "#1a1a1a"),
  color("Footer", "footer-color", "Text", "#9a9a9f"),
  color("Footer", "footer-border", "Top divider", "#343434"),
  number("Footer", "footer-size", "Text size", 11, 9, 16)
];

export const LEGACY_STYLE_DEFAULTS = Object.fromEntries(legacyControls.map((control) => [control.key, control.default]));
export const SEPARATORS = [
  { width: "divider-width", color: "divider-color" },
  { width: "top-border-width", color: "top-border" },
  { width: "section-border-width", color: "section-border" },
  { width: "channel-border-width", color: "channel-border" },
  { width: "list-border-width", color: "list-border" },
  { width: "source-border-width", color: "source-border" },
  { width: "column-border-width", color: "column-border" },
  { width: "settings-border-width", color: "settings-border" },
  { width: "footer-border-width", color: "footer-border" }
] as const;
const indicator = "Channel status indicator";
const addedControls: UiStyleControl[] = [
  color("Transport buttons", "button-active-background", "Active transport BG", "#257954"),
  color("Timecodes", "time-playing-background", "Playing TC BG", "#16492b"),
  color("Timecodes", "time-playing-color", "Playing TC color", "#75ff63"),
  number("Top bar", "top-border-width", "Bottom divider thickness", 1, 0, 6),
  number("Second bar", "section-border-width", "Bottom divider thickness", 1, 0, 6),
  number("Channel frame", "channel-border-width", "Divider thickness", 2, 0, 6),
  number("Playlist / Newsroom", "list-border-width", "Row separator thickness", 1, 0, 6),
  number("Playlist / Newsroom", "column-border-width", "Column separator thickness", 1, 0, 6),
  color("Playlist / Newsroom", "column-border", "Column separator color", "#3d3d3d"),
  number("Sidebar", "source-border-width", "Row separator thickness", 1, 0, 6),
  color("Sidebar", "source-border", "Row separator color", "#252525"),
  number("Settings", "settings-border-width", "Separator thickness", 1, 0, 6),
  color("Settings", "settings-border", "Separator color", "#303030"),
  number("Footer", "footer-border-width", "Top divider thickness", 1, 0, 6),
  number(indicator, "status-height", "Height", 28, 22, 44),
  number(indicator, "status-min-width", "Minimum width", 84, 64, 150),
  number(indicator, "status-size", "Text size", 14, 10, 22),
  weight(indicator, "status-weight", "Text weight", 600),
  number(indicator, "status-padding", "Horizontal padding", 8, 2, 20),
  number(indicator, "status-gap", "Gap after letter", 8, 2, 24),
  number(indicator, "status-radius", "Corner radius", 4, 0, 16),
  number(indicator, "status-border-width", "Border thickness", 1, 0, 4),
  color(indicator, "status-playing-fill", "Playing background", "#257954"),
  color(indicator, "status-playing-text", "Playing text", "#ffffff"),
  color(indicator, "status-playing-border", "Playing border", "#2e9668"),
  color(indicator, "status-cued-fill", "Cued background", "#d4b03c"),
  color(indicator, "status-cued-text", "Cued text", "#1a1a1a"),
  color(indicator, "status-cued-border", "Cued border", "#f1c84b"),
  { ...color(indicator, "status-idle-fill", "Idle background", "transparent"), transparent: true },
  color(indicator, "status-idle-text", "Idle text", "#eeeeee"),
  color(indicator, "status-idle-border", "Idle border", "#818085")
];
export const UI_STYLE_CONTROLS: readonly UiStyleControl[] = [...legacyControls, ...addedControls].map(
  (control) =>
    ({
      ...control,
      ...(control.key === "channel-width" || control.key === "source-width" ? { max: 2000 } : {}),
      default: UI_FACTORY_VALUES[control.key] ?? control.default
    }) as UiStyleControl
);
export const FACTORY_STYLE_VALUES: UiStyleValues = Object.fromEntries(UI_STYLE_CONTROLS.map((control) => [control.key, control.default]));
export type UiStyleValues = Record<string, string | number>;
export interface InterfacePreferences {
  values: UiStyleValues;
  columnWidths: ColumnWidths;
}
export interface InterfacePreferenceState extends InterfacePreferences {
  stylesPath: string;
  error: string | null;
}

export function sanitizeUiStyles(input: unknown, includeDefaults = false): UiStyleValues {
  if (!input || typeof input !== "object" || Array.isArray(input)) return {};
  const source = input as Record<string, unknown>;
  const result: UiStyleValues = {};
  for (const control of UI_STYLE_CONTROLS) {
    const value = source[control.key];
    if (control.kind === "color") {
      if (
        typeof value === "string" &&
        (/^#[\da-f]{6}$/i.test(value) || (control.transparent && value === "transparent")) &&
        (includeDefaults || value.toLowerCase() !== control.default)
      )
        result[control.key] = value.toLowerCase();
    } else if (typeof value === "number" && Number.isFinite(value)) {
      const valid =
        control.kind === "choice"
          ? control.options.includes(value)
          : value >= control.min && value <= control.max && Number.isInteger(value);
      if (valid && (includeDefaults || value !== control.default)) result[control.key] = value;
    }
  }
  return result;
}

export function uiStyleVariables(input: UiStyleValues): Record<string, string> {
  const values = sanitizeUiStyles(input);
  const variables: Record<string, string> = {};
  for (const control of UI_STYLE_CONTROLS) {
    const value = values[control.key] ?? control.default;
    variables[control.variable] = `${value}${control.kind === "number" ? control.unit : ""}`;
  }
  const bg = String(values["time-background"] ?? FACTORY_STYLE_VALUES["time-background"]);
  const rgb = [1, 3, 5].map((offset) => parseInt(bg.slice(offset, offset + 2), 16));
  variables["--ui-time-background-alpha"] =
    `rgba(${rgb.join(", ")}, ${Number(values["time-opacity"] ?? FACTORY_STYLE_VALUES["time-opacity"]) / 100})`;
  return variables;
}

export function sanitizeInterfacePreferences(input: unknown): InterfacePreferences {
  const source = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const factory = factoryColumnWidths(),
    widths = sanitizeColumnWidths(source.columnWidths);
  return {
    values: sanitizeUiStyles(source.values),
    columnWidths: { manual: { ...factory.manual, ...widths.manual }, newsroom: { ...factory.newsroom, ...widths.newsroom } }
  };
}
export function migrateLegacyStyles(input: unknown): UiStyleValues {
  const accepted = sanitizeUiStyles(input, true);
  const resolved = { ...LEGACY_STYLE_DEFAULTS };
  for (const key of Object.keys(resolved)) if (accepted[key] !== undefined) resolved[key] = accepted[key];
  return sanitizeUiStyles(resolved);
}
