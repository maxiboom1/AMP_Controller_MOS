import { UI_FACTORY_COLUMN_WIDTHS } from "./uiFactoryValues.js";

export type TableMode = "manual" | "newsroom";
export type ColumnWidths = Record<TableMode, Record<string, number>>;
export interface TableColumn {
  id: string;
  label: string;
  min: number;
  width?: number;
  flex?: number;
  resizable?: boolean;
}
export const TABLE_COLUMNS: Record<TableMode, readonly TableColumn[]> = {
  manual: [
    { id: "drag", label: "", min: 24, width: 24 },
    { id: "clip", label: "Clip", min: 120, flex: 1, resizable: true },
    { id: "loop", label: "Loop", min: 44, width: 44, resizable: true },
    { id: "auto", label: "Auto off", min: 60, width: 60, resizable: true },
    { id: "state", label: "Cue/Play", min: 68, width: 68, resizable: true },
    { id: "channel", label: "Ch", min: 54, width: 54, resizable: true },
    { id: "remove", label: "", min: 44, width: 44 }
  ],
  newsroom: [
    { id: "item", label: "Item", min: 48, width: 48, resizable: true },
    { id: "story", label: "Story", min: 64, flex: 0.65, resizable: true },
    { id: "clip", label: "Clip name", min: 120, flex: 2, resizable: true },
    { id: "loop", label: "Loop", min: 44, width: 44, resizable: true },
    { id: "auto", label: "Auto off", min: 60, width: 60, resizable: true },
    { id: "state", label: "Cue/Play", min: 68, width: 68, resizable: true },
    { id: "channel", label: "Ch", min: 54, width: 54, resizable: true }
  ]
};
export function emptyColumnWidths(): ColumnWidths {
  return { manual: {}, newsroom: {} };
}
export function factoryColumnWidths(): ColumnWidths {
  return { manual: { ...UI_FACTORY_COLUMN_WIDTHS.manual }, newsroom: { ...UI_FACTORY_COLUMN_WIDTHS.newsroom } };
}
export function sanitizeColumnWidths(input: unknown): ColumnWidths {
  const result = emptyColumnWidths();
  if (!input || typeof input !== "object") return result;
  for (const mode of ["manual", "newsroom"] as const) {
    const values = (input as Record<string, unknown>)[mode];
    if (!values || typeof values !== "object") continue;
    for (const column of TABLE_COLUMNS[mode]) {
      const value = (values as Record<string, unknown>)[column.id];
      if (column.resizable && typeof value === "number" && Number.isFinite(value) && value >= column.min - 0.000001 && value <= 16384)
        result[mode][column.id] = Math.max(column.min, value);
    }
  }
  return result;
}
export function minimumTableWidth(mode: TableMode): number {
  return TABLE_COLUMNS[mode].reduce((total, column) => total + column.min, 0);
}
export const MINIMUM_LIST_WIDTH = Math.max(minimumTableWidth("manual"), minimumTableWidth("newsroom"));

// Saved widths are preferences. Rendered columns always occupy exactly the pane.
export function fitTableColumns(mode: TableMode, widths: ColumnWidths, available: number): Record<string, number> {
  const columns = TABLE_COLUMNS[mode],
    space = Math.max(0, available),
    minimum = minimumTableWidth(mode);
  const flexible = columns.reduce((sum, column) => sum + (column.flex ?? 0), 0),
    extra = Math.max(0, space - minimum);
  const result = Object.fromEntries(
    columns.map((column) => [
      column.id,
      Math.max(column.min, widths[mode][column.id] ?? column.width ?? column.min + (extra * (column.flex ?? 0)) / flexible)
    ])
  );
  const total = Object.values(result).reduce((sum, width) => sum + width, 0);
  if (space < minimum) {
    for (const column of columns) result[column.id] = (column.min * space) / minimum;
  } else if (total > space) {
    const slack = total - minimum;
    for (const column of columns) result[column.id] -= ((total - space) * (result[column.id] - column.min)) / slack;
  } else if (total < space) {
    for (const column of columns) result[column.id] += ((space - total) * (column.flex ?? 0)) / flexible;
  }
  const last = columns.at(-1)!;
  result[last.id] += space - Object.values(result).reduce((sum, width) => sum + width, 0);
  return result;
}
export function resizeColumnPair(mode: TableMode, current: Record<string, number>, id: string, requested: number): Record<string, number> {
  const columns = TABLE_COLUMNS[mode],
    index = columns.findIndex((column) => column.id === id);
  const column = columns[index],
    next = columns[index + 1];
  if (!column?.resizable || !next?.resizable) return { ...current };
  const combined = current[id] + current[next.id],
    width = Math.max(column.min, Math.min(combined - next.min, requested));
  return { ...current, [id]: width, [next.id]: combined - width };
}
export function clampPaneWidths(channel: number, source: number, viewport: number): { channel: number; source: number } {
  const available = Math.max(440, viewport - MINIMUM_LIST_WIDTH);
  source = Math.max(160, Math.min(source, available - 280));
  channel = Math.max(280, Math.min(channel, available - source));
  return { channel, source };
}
