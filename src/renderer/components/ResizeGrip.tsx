import { useLayoutEffect, useRef, useState, type ReactElement } from "react";

export function ResizeGrip({
  label,
  value,
  min,
  max,
  onChange,
  className = "",
  direction = 1
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
  className?: string;
  direction?: number;
}): ReactElement {
  const drag = useRef<{ pointer: number; x: number; width: number } | null>(null);
  const handle = useRef<HTMLSpanElement>(null);
  const [measured, setMeasured] = useState(value);
  const column = className.includes("column-resizer");
  useLayoutEffect(() => {
    if (!column || !handle.current?.parentElement) return;
    const parent = handle.current.parentElement;
    const measure = () => setMeasured(Math.round(parent.getBoundingClientRect().width));
    const observer = new ResizeObserver(measure);
    observer.observe(parent);
    measure();
    return () => observer.disconnect();
  }, [column]);
  const clamp = (width: number) => Math.round(Math.max(min, Math.min(max, width)));
  return (
    <span
      ref={handle}
      className={`resize-grip ${className}`}
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={Math.max(min, max)}
      aria-valuenow={Math.round(column ? measured : value)}
      tabIndex={0}
      onClick={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
        event.preventDefault();
        const actual = column ? event.currentTarget.parentElement!.getBoundingClientRect().width : value;
        onChange(clamp(actual + (event.key === "ArrowRight" ? 1 : -1) * direction * (event.shiftKey ? 20 : 5)));
      }}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.stopPropagation();
        const actual = className.includes("column-resizer") ? event.currentTarget.parentElement!.getBoundingClientRect().width : value;
        drag.current = { pointer: event.pointerId, x: event.clientX, width: actual };
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event) => {
        const start = drag.current;
        if (start?.pointer === event.pointerId) onChange(clamp(start.width + (event.clientX - start.x) * direction));
      }}
      onPointerUp={(event) => {
        drag.current = null;
        event.currentTarget.blur();
      }}
      onPointerCancel={() => {
        drag.current = null;
      }}
    />
  );
}
