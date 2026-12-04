import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import {
  sanitizeInterfacePreferences,
  uiStyleVariables,
  type InterfacePreferenceState,
  type InterfacePreferences,
  type UiStyleValues
} from "../../shared/uiStyles.js";
import type { TableMode } from "../../shared/uiLayout.js";

export function useInterfacePreferences() {
  const [state, setState] = useState<InterfacePreferenceState | null>(null);
  const [preferences, setPreferences] = useState(() => sanitizeInterfacePreferences(null));
  const [status, setStatus] = useState("Loading appearance…");
  const revision = useRef(0);
  const latest = useRef(preferences);
  useEffect(() => {
    let active = true;
    void window.tria
      .getInterfacePreferences()
      .then((saved) => {
        if (!active) return;
        latest.current = sanitizeInterfacePreferences(saved);
        setPreferences(latest.current);
        setState(saved);
        setStatus(saved.error ?? "Saved locally");
      })
      .catch((error: unknown) => {
        if (!active) return;
        const message = `Cannot load appearance: ${String(error)}`;
        setState({ ...latest.current, stylesPath: "", error: message });
        setStatus(message);
      });
    return () => {
      active = false;
    };
  }, []);

  const save = useCallback((next: InterfacePreferences, reset = false) => {
    const current = ++revision.current;
    latest.current = next;
    setPreferences(next);
    setStatus("Saving…");
    const operation = reset ? window.tria.resetInterfacePreferences() : window.tria.saveInterfacePreferences(next);
    void operation
      .then(() => {
        if (revision.current === current) setStatus("Saved locally");
      })
      .catch((error: unknown) => {
        if (revision.current === current) setStatus(`Save failed: ${error instanceof Error ? error.message : String(error)}`);
      });
  }, []);
  const changeMany = useCallback(
    (values: UiStyleValues) => {
      save(sanitizeInterfacePreferences({ ...latest.current, values: { ...latest.current.values, ...values } }));
    },
    [save]
  );
  const change = useCallback((key: string, value: string | number) => changeMany({ [key]: value }), [changeMany]);
  const resizeColumn = useCallback(
    (mode: TableMode, id: string, width: number) => {
      save(
        sanitizeInterfacePreferences({
          ...latest.current,
          columnWidths: { ...latest.current.columnWidths, [mode]: { ...latest.current.columnWidths[mode], [id]: width } }
        })
      );
    },
    [save]
  );
  return {
    state,
    values: preferences.values,
    columnWidths: preferences.columnWidths,
    status,
    style: useMemo(() => uiStyleVariables(preferences.values) as CSSProperties, [preferences.values]),
    change,
    changeMany,
    resizeColumn,
    reset: () => save(sanitizeInterfacePreferences(null), true),
    retry: () => save(latest.current)
  };
}
