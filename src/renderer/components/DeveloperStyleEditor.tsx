import { useEffect, useRef, useState, type PointerEvent, type ReactElement } from "react";
import { UI_STYLE_CONTROLS, type DeveloperStyleState, type UiStyleControl, type UiStyleValues } from "../../shared/uiStyles.js";
import "./developerStyleEditor.css";

interface Props {
  state: DeveloperStyleState;
  values: UiStyleValues;
  status: string;
  onChange: (key: string, value: string | number) => void;
  onReset: () => void;
  onRetry: () => void;
}
const groups = [...new Set(UI_STYLE_CONTROLS.map((control) => control.group))];

export function DeveloperStyleEditor({ state, values, status, onChange, onReset, onRetry }: Props): ReactElement | null {
  const [collapsed, setCollapsed] = useState(false);
  const [position, setPosition] = useState({ x: Math.max(8, window.innerWidth - 370), y: 80 });
  const panel = useRef<HTMLElement>(null);
  const drag = useRef<{ pointer: number; x: number; y: number } | null>(null);

  function clamp(x: number, y: number) {
    const bounds = panel.current?.getBoundingClientRect();
    return {
      x: Math.max(8, Math.min(x, window.innerWidth - (bounds?.width ?? 350) - 8)),
      y: Math.max(8, Math.min(y, window.innerHeight - (bounds?.height ?? 40) - 8))
    };
  }
  useEffect(() => {
    const resize = () =>
      setPosition((current) => {
        const next = clamp(current.x, current.y);
        return next.x === current.x && next.y === current.y ? current : next;
      });
    const observer = new ResizeObserver(resize);
    if (panel.current) observer.observe(panel.current);
    resize();
    window.addEventListener("resize", resize);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", resize);
    };
  }, [collapsed]);

  function startDrag(event: PointerEvent<HTMLElement>) {
    if (event.button !== 0 || (event.target as HTMLElement).closest("button")) return;
    drag.current = { pointer: event.pointerId, x: event.clientX - position.x, y: event.clientY - position.y };
    event.currentTarget.setPointerCapture(event.pointerId);
    event.preventDefault();
  }

  if (!state.enabled) return null;
  return (
    <aside
      ref={panel}
      data-developer-style-editor=""
      className="developer-style-editor"
      aria-label="Developer style editor"
      style={{ left: position.x, top: position.y }}
      onKeyDown={(event) => event.stopPropagation()}
      onKeyUp={(event) => event.stopPropagation()}
    >
      <header
        className="style-editor-heading"
        onPointerDown={startDrag}
        onPointerMove={(event) => {
          const current = drag.current;
          if (current?.pointer === event.pointerId) setPosition(clamp(event.clientX - current.x, event.clientY - current.y));
        }}
        onPointerUp={() => {
          drag.current = null;
        }}
        onPointerCancel={() => {
          drag.current = null;
        }}
      >
        <div>
          <strong>Style editor</strong>
          <span>Developer tools · live preview</span>
        </div>
        <button
          type="button"
          aria-label={collapsed ? "Expand style editor" : "Collapse style editor"}
          aria-expanded={!collapsed}
          onClick={() => setCollapsed(!collapsed)}
        >
          {collapsed ? "+" : "−"}
        </button>
      </header>
      {!collapsed && (
        <>
          <div className="style-editor-body">
            {groups.map((group, index) => (
              <details key={group} open={index === 0}>
                <summary>{group}</summary>
                {UI_STYLE_CONTROLS.filter((control) => control.group === group).map((control) => (
                  <StyleControl key={control.key} control={control} value={values[control.key] ?? control.default} onChange={onChange} />
                ))}
              </details>
            ))}
          </div>
          <footer className="style-editor-footer">
            <p role="status" className={status.includes("failed") || status.startsWith("Cannot") ? "style-editor-error" : undefined}>
              {status}
            </p>
            <div>
              <button type="button" onClick={onReset}>
                Reset release defaults
              </button>
              <button type="button" onClick={onRetry}>
                Save again
              </button>
            </div>
            <small title={state.stylesPath}>Saved styling stays active when developer mode is off.</small>
          </footer>
        </>
      )}
    </aside>
  );
}

function StyleControl({
  control,
  value,
  onChange
}: {
  control: UiStyleControl;
  value: string | number;
  onChange: Props["onChange"];
}): ReactElement {
  const id = `style-${control.key}`;
  return (
    <div className="style-editor-control">
      <label htmlFor={id}>{control.label}</label>
      {control.kind === "number" ? (
        <div className="style-editor-range">
          <input
            id={id}
            type="range"
            min={control.min}
            max={control.max}
            step={control.step}
            value={value}
            onChange={(event) => onChange(control.key, Number(event.target.value))}
          />
          <output htmlFor={id}>
            {value}
            {control.unit}
          </output>
        </div>
      ) : control.kind === "choice" ? (
        <select id={id} value={value} onChange={(event) => onChange(control.key, Number(event.target.value))}>
          {control.options.map((option) => (
            <option key={option} value={option}>
              {option}
              {option === 400 ? " · Regular" : ""}
            </option>
          ))}
        </select>
      ) : (
        <div className="style-editor-color">
          <input id={id} type="color" value={value} onChange={(event) => onChange(control.key, event.target.value)} />
          <HexColor
            value={String(value)}
            label={`${control.group}: ${control.label} hex`}
            onChange={(color) => onChange(control.key, color)}
          />
        </div>
      )}
    </div>
  );
}

function HexColor({ value, label, onChange }: { value: string; label: string; onChange: (value: string) => void }): ReactElement {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  return (
    <input
      type="text"
      aria-label={label}
      value={draft}
      maxLength={7}
      spellCheck={false}
      onBlur={() => setDraft(value)}
      onChange={(event) => {
        setDraft(event.target.value);
        if (/^#[\da-f]{6}$/i.test(event.target.value)) onChange(event.target.value);
      }}
    />
  );
}
