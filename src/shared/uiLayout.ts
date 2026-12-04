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
    { id: "state", label: "Cue/Play", min: 68, width: 68, resizable: true },
    { id: "channel", label: "Ch", min: 36, width: 36, resizable: true },
    { id: "remove", label: "", min: 44, width: 44 }
  ],
  newsroom: [
    { id: "item", label: "Item", min: 48, width: 48, resizable: true },
    { id: "story", label: "Story", min: 64, flex: 0.65, resizable: true },
    { id: "clip", label: "Clip name", min: 120, flex: 2, resizable: true },
    { id: "loop", label: "Loop", min: 44, width: 44, resizable: true },
    { id: "state", label: "Cue/Play", min: 68, width: 68, resizable: true },
    { id: "channel", label: "Ch", min: 36, width: 36, resizable: true }
  ]
};
export function emptyColumnWidths(): ColumnWidths {
  return { manual: {}, newsroom: {} };
}
export function sanitizeColumnWidths(input: unknown): ColumnWidths {
  const result = emptyColumnWidths();
  if (!input || typeof input !== "object") return result;
  for (const mode of ["manual", "newsroom"] as const) {
    const values = (input as Record<string, unknown>)[mode];
    if (!values || typeof values !== "object") continue;
    for (const column of TABLE_COLUMNS[mode]) {
      const value = (values as Record<string, unknown>)[column.id];
      if (column.resizable && typeof value === "number" && Number.isInteger(value) && value >= column.min && value <= 2000)
        result[mode][column.id] = value;
    }
  }
  return result;
}
export function tableLayout(mode: TableMode, widths: ColumnWidths) {
  return {
    template: TABLE_COLUMNS[mode]
      .map((column) =>
        widths[mode][column.id] !== undefined
          ? `${widths[mode][column.id]}px`
          : column.flex
            ? `minmax(${column.min}px, ${column.flex}fr)`
            : `${column.width}px`
      )
      .join(" "),
    minWidth: TABLE_COLUMNS[mode].reduce((total, column) => total + (widths[mode][column.id] ?? column.width ?? column.min), 0)
  };
}
export function clampPaneWidths(channel: number, source: number, viewport: number): { channel: number; source: number } {
  const available = Math.max(440, viewport - 320);
  source = Math.max(160, Math.min(source, available - 280));
  channel = Math.max(280, Math.min(channel, available - source));
  return { channel, source };
}
