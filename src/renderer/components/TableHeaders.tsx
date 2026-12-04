import { createContext, useContext, useMemo, type CSSProperties, type ReactElement, type ReactNode } from "react";
import {
  emptyColumnWidths,
  TABLE_COLUMNS,
  fitTableColumns,
  minimumTableWidth,
  resizeColumnPair,
  type ColumnWidths,
  type TableMode
} from "../../shared/uiLayout.js";
import { ResizeGrip } from "./ResizeGrip.js";

export const InterfaceLayoutContext = createContext<{
  widths: ColumnWidths;
  available: number;
  resize: (mode: TableMode, widths: Record<string, number>) => void;
}>({ widths: emptyColumnWidths(), available: minimumTableWidth("newsroom"), resize: () => {} });
export function FittedTable({
  mode,
  className,
  label,
  children
}: {
  mode: TableMode;
  className: string;
  label?: string;
  children: ReactNode;
}): ReactElement {
  const { widths, available } = useContext(InterfaceLayoutContext);
  const fitted = useMemo(() => fitTableColumns(mode, widths, available), [mode, widths, available]);
  // Percent tracks stay inside the table even before a window resize is rendered.
  const template = TABLE_COLUMNS[mode].map((column) => `${(fitted[column.id] / Math.max(1, available)) * 100}%`).join(" ");
  return (
    <table className={className} aria-label={label} style={{ "--table-columns": template } as CSSProperties}>
      <TableHeaders mode={mode} fitted={fitted} />
      {children}
    </table>
  );
}
function TableHeaders({ mode, fitted }: { mode: TableMode; fitted: Record<string, number> }): ReactElement {
  const { resize } = useContext(InterfaceLayoutContext);
  return (
    <thead>
      <tr>
        {TABLE_COLUMNS[mode].map((column, index, columns) => (
          <th key={column.id}>
            <span>{column.label}</span>
            {column.resizable && columns[index + 1]?.resizable && (
              <ResizeGrip
                className="column-resizer"
                label={`Resize ${mode} ${column.label} column`}
                value={fitted[column.id]}
                min={column.min}
                max={fitted[column.id] + fitted[columns[index + 1].id] - columns[index + 1].min}
                onChange={(width) => resize(mode, resizeColumnPair(mode, fitted, column.id, width))}
              />
            )}
          </th>
        ))}
      </tr>
    </thead>
  );
}
