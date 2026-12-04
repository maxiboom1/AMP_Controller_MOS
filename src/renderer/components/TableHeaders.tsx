import { createContext, useContext, useMemo, useState, type CSSProperties, type ReactElement, type ReactNode } from "react";
import { Settings } from "lucide-react";
import { createPortal } from "react-dom";
import type { AppSnapshot } from "../../shared/types.js";
import { AutoAssignDialog } from "./AutoAssignDialog.js";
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
export const AssignmentSnapshotContext = createContext<AppSnapshot | null>(null);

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
  const snapshot = useContext(AssignmentSnapshotContext);
  const [assignment, setAssignment] = useState<AppSnapshot | null>(null);
  return (
    <>
      <thead>
        <tr>
          {TABLE_COLUMNS[mode].map((column, index, columns) => (
            <th key={column.id}>
              <span>{column.label}</span>
              {column.id === "channel" && snapshot && (
                <button
                  className="assignment-gear"
                  aria-label="Auto-assign channels"
                  title="Auto-assign channels"
                  onClick={() => setAssignment(snapshot)}
                >
                  <Settings size={13} />
                </button>
              )}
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
      {assignment &&
        createPortal(
          <AutoAssignDialog
            snapshot={assignment}
            context={{ mode, roID: mode === "newsroom" ? assignment.mos.selectedRundownId : "" }}
            onClose={() => setAssignment(null)}
          />,
          document.body
        )}
    </>
  );
}
