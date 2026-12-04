import { useEffect, useRef, useState, type PointerEvent, type ReactElement } from "react";
import {
  FACTORY_STYLE_VALUES,
  SEPARATORS,
  UI_STYLE_CONTROLS,
  type InterfacePreferenceState,
  type UiStyleControl,
  type UiStyleValues
} from "../../shared/uiStyles.js";
import "./developerStyleEditor.css";

interface Props {
  state: InterfacePreferenceState;
  values: UiStyleValues;
  status: string;
  onChange: (key: string, value: string | number) => void;
  onChangeMany: (values: UiStyleValues) => void;
  onClose: () => void;
  onReset: () => void;
  onRetry: () => void;
}
const groups = [...new Set(UI_STYLE_CONTROLS.map((control) => control.group))];

export function InterfaceStyleEditor({ state, values, status, onChange, onChangeMany, onClose, onReset, onRetry }: Props): ReactElement {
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

  return (
    <aside
      ref={panel}
      data-developer-style-editor=""
      className="developer-style-editor"
      aria-label="Interface style editor"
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
          <span>Live preview · automatic saving</span>
        </div>
        <div className="style-editor-window-actions">
          <button
            type="button"
            aria-label={collapsed ? "Expand style editor" : "Collapse style editor"}
            aria-expanded={!collapsed}
            onClick={() => setCollapsed(!collapsed)}
          >
            {collapsed ? "+" : "−"}
          </button>
          <button type="button" aria-label="Close style editor" onClick={onClose}>
            ×
          </button>
        </div>
      </header>
      {!collapsed && (
        <>
          <div className="style-editor-body">
            <SeparatorControls values={values} onChange={onChangeMany} />
            {groups.map((group, index) => (
              <details key={group} open={index === 0}>
                <summary>{group}</summary>
                {group === "Channel frame" && (
                  <p className="style-editor-hint">Four channels share the available height. Spacing adjusts to fit.</p>
                )}
                {UI_STYLE_CONTROLS.filter((control) => control.group === group && control.key !== "channel-height").map((control) => (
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
                Restore factory defaults
              </button>
              {(status.includes("failed") || status.startsWith("Cannot")) && (
                <button type="button" onClick={onRetry}>
                  Retry
                </button>
              )}
            </div>
            <small title={state.stylesPath}>Changes save automatically and stay active when this editor is closed.</small>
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
        <div>
          {control.transparent && (
            <label className="style-editor-match">
              <input
                type="checkbox"
                checked={value === "transparent"}
                onChange={(event) => onChange(control.key, event.target.checked ? "transparent" : "#131816")}
              />
              Match player background
            </label>
          )}
          <div className="style-editor-color">
            <input
              id={id}
              type="color"
              value={value === "transparent" ? "#131816" : value}
              disabled={value === "transparent"}
              onChange={(event) => onChange(control.key, event.target.value)}
            />
            <HexColor
              value={String(value === "transparent" ? "#131816" : value)}
              disabled={value === "transparent"}
              label={`${control.group}: ${control.label} hex`}
              onChange={(color) => onChange(control.key, color)}
            />
          </div>
        </div>
      )}
    </div>
  );
}

function HexColor({
  value,
  label,
  onChange,
  disabled = false
}: {
  value: string;
  label: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}): ReactElement {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  return (
    <input
      type="text"
      disabled={disabled}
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

function SeparatorControls({ values, onChange }: { values: UiStyleValues; onChange: (values: UiStyleValues) => void }): ReactElement {
  const widths = SEPARATORS.map(({ width }) => Number(values[width] ?? FACTORY_STYLE_VALUES[width]));
  const colors = SEPARATORS.map(({ color }) => String(values[color] ?? FACTORY_STYLE_VALUES[color]));
  const mixedWidths = new Set(widths).size > 1,
    mixedColors = new Set(colors).size > 1;
  return (
    <details>
      <summary>Separator line</summary>
      <div className="style-editor-control">
        <label htmlFor="style-all-separator-width">All thicknesses</label>
        <div className="style-editor-range">
          <input
            id="style-all-separator-width"
            type="range"
            min={0}
            max={6}
            step={1}
            value={widths[0]}
            onChange={(event) => onChange(Object.fromEntries(SEPARATORS.map(({ width }) => [width, Number(event.target.value)])))}
          />
          <output>{mixedWidths ? "Mixed" : `${widths[0]}px`}</output>
        </div>
      </div>
      <div className="style-editor-control">
        <label htmlFor="style-all-separator-color">All colors</label>
        <div className="style-editor-color">
          <input
            id="style-all-separator-color"
            type="color"
            value={colors[0]}
            onChange={(event) => onChange(Object.fromEntries(SEPARATORS.map(({ color }) => [color, event.target.value])))}
          />
          <span>{mixedColors ? "Mixed" : colors[0]}</span>
        </div>
      </div>
    </details>
  );
}
