// The release defaults and editable surface live together. No protocol/state values belong here.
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

export const UI_STYLE_CONTROLS: readonly UiStyleControl[] = [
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
  color("Transport buttons", "button-primary", "Play background", "#257954"),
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

export type UiStyleValues = Record<string, string | number>;
export interface DeveloperStyleState {
  enabled: boolean;
  values: UiStyleValues;
  configPath: string;
  stylesPath: string;
  error: string | null;
}

export function sanitizeUiStyles(input: unknown): UiStyleValues {
  if (!input || typeof input !== "object" || Array.isArray(input)) return {};
  const source = input as Record<string, unknown>;
  const result: UiStyleValues = {};
  for (const control of UI_STYLE_CONTROLS) {
    const value = source[control.key];
    if (control.kind === "color") {
      if (typeof value === "string" && /^#[\da-f]{6}$/i.test(value) && value.toLowerCase() !== control.default)
        result[control.key] = value.toLowerCase();
    } else if (typeof value === "number" && Number.isFinite(value)) {
      const valid =
        control.kind === "choice"
          ? control.options.includes(value)
          : value >= control.min && value <= control.max && Number.isInteger(value);
      if (valid && value !== control.default) result[control.key] = value;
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
  const bg = String(values["time-background"] ?? "#1a1a1a");
  const rgb = [1, 3, 5].map((offset) => parseInt(bg.slice(offset, offset + 2), 16));
  variables["--ui-time-background-alpha"] = `rgba(${rgb.join(", ")}, ${Number(values["time-opacity"] ?? 25) / 100})`;
  return variables;
}
