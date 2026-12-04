import { createContext, useContext, type CSSProperties, type ReactElement } from "react";
import { emptyColumnWidths, TABLE_COLUMNS, tableLayout, type ColumnWidths, type TableMode } from "../../shared/uiLayout.js";
import { ResizeGrip } from "./ResizeGrip.js";

export const InterfaceLayoutContext = createContext<{ widths: ColumnWidths; resize: (mode: TableMode, id: string, width: number) => void }>(
  { widths: emptyColumnWidths(), resize: () => {} }
);
export function useTableLayout(mode: TableMode): CSSProperties {
  const { widths } = useContext(InterfaceLayoutContext);
  const layout = tableLayout(mode, widths);
  return { "--table-columns": layout.template, "--table-min-width": `${layout.minWidth}px` } as CSSProperties;
}
export function TableHeaders({ mode }: { mode: TableMode }): ReactElement {
  const { widths, resize } = useContext(InterfaceLayoutContext);
  return (
    <thead>
      <tr>
        {TABLE_COLUMNS[mode].map((column) => (
          <th key={column.id}>
            <span>{column.label}</span>
            {column.resizable && (
              <ResizeGrip
                className="column-resizer"
                label={`Resize ${mode} ${column.label} column`}
                value={widths[mode][column.id] ?? column.width ?? column.min}
                min={column.min}
                max={2000}
                onChange={(width) => resize(mode, column.id, width)}
              />
            )}
          </th>
        ))}
      </tr>
    </thead>
  );
}
