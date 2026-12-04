import { useEffect, useRef, useState, type CSSProperties } from "react";
import { sanitizeUiStyles, uiStyleVariables, type DeveloperStyleState, type UiStyleValues } from "../../shared/uiStyles.js";

export function useDeveloperStyles() {
  const [state, setState] = useState<DeveloperStyleState | null>(null);
  const [values, setValues] = useState<UiStyleValues>({});
  const [status, setStatus] = useState("Saved locally");
  const revision = useRef(0);
  const latestValues = useRef(values);

  useEffect(() => {
    let active = true;
    void window.tria
      .getDeveloperStyles()
      .then((saved) => {
        if (!active) return;
        const validated = sanitizeUiStyles(saved.values);
        latestValues.current = validated;
        setValues(validated);
        setState(saved);
        setStatus(saved.error ?? "Saved locally");
      })
      .catch((error: unknown) => {
        // Startup should remain usable even if the developer preference IPC fails.
        console.error("Cannot load local styling", error);
      });
    return () => {
      active = false;
    };
  }, []);

  function save(next: UiStyleValues): void {
    if (!state?.enabled) return;
    const current = ++revision.current;
    latestValues.current = next;
    setValues(next);
    setStatus("Saving…");
    void window.tria
      .saveDeveloperStyles(next)
      .then(() => {
        if (revision.current === current) setStatus("Saved locally");
      })
      .catch((error: unknown) => {
        if (revision.current === current) setStatus(`Save failed: ${error instanceof Error ? error.message : String(error)}`);
      });
  }

  return {
    state,
    values,
    status,
    style: uiStyleVariables(values) as CSSProperties,
    change: (key: string, value: string | number) => save(sanitizeUiStyles({ ...latestValues.current, [key]: value })),
    reset: () => save({}),
    retry: () => save(latestValues.current)
  };
}
