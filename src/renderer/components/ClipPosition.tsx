import { useEffect, useRef, useState, type CSSProperties, type ReactElement } from "react";
import type { ChannelId } from "../../shared/types.js";
import { classNames } from "../utils.js";
import { framesToTimecode } from "../../shared/timecode.js";

export function ClipPosition({
  channel,
  percentage,
  durationFrames = 0,
  frameRate = 25,
  loadedPath = "",
  canSeek = false,
  pending = false
}: {
  channel: ChannelId;
  percentage: number | null;
  durationFrames?: number;
  frameRate?: number;
  loadedPath?: string;
  canSeek?: boolean;
  pending?: boolean;
}): ReactElement {
  const [preview, setPreview] = useState<number | null>(null);
  const dragging = useRef<{ pointer: number; frame: number; path: string } | null>(null);
  const cancel = () => {
    dragging.current = null;
    setPreview(null);
  };
  useEffect(() => {
    dragging.current = null;
    setPreview(null);
  }, [loadedPath, durationFrames, canSeek]);
  const enabled = canSeek && durationFrames > 0 && !pending;
  const shown = preview === null ? percentage : durationFrames > 1 ? (preview / (durationFrames - 1)) * 100 : 0;
  const target = (node: HTMLElement, x: number) => {
    const rect = node.getBoundingClientRect();
    return Math.round(Math.max(0, Math.min(1, (x - rect.left) / Math.max(1, rect.width))) * (durationFrames - 1));
  };
  return (
    <div
      className={classNames("clip-position", shown === null && "unavailable", enabled && "seekable", pending && "seek-pending")}
      role={enabled ? "slider" : "progressbar"}
      tabIndex={enabled ? 0 : undefined}
      aria-busy={pending}
      aria-label={`Channel ${channel} clip position`}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={shown === null ? undefined : Math.round(shown * 100) / 100}
      aria-valuetext={
        preview !== null ? framesToTimecode(preview, frameRate) : shown === null ? "Position unavailable" : `${Math.round(shown)}%`
      }
      title={
        pending
          ? "Waiting for stopped-position confirmation"
          : enabled
            ? "Drag to seek and stop. Escape cancels."
            : "Clip position (read-only; OGP positioning or confirmed duration unavailable)"
      }
      style={{ "--clip-position": `${shown ?? 0}%` } as CSSProperties}
      onPointerDown={(event) => {
        if (!enabled || event.button !== 0) return;
        event.preventDefault();
        event.currentTarget.focus();
        event.currentTarget.setPointerCapture(event.pointerId);
        const frame = target(event.currentTarget, event.clientX);
        dragging.current = { pointer: event.pointerId, frame, path: loadedPath };
        setPreview(frame);
      }}
      onPointerMove={(event) => {
        if (dragging.current?.pointer !== event.pointerId) return;
        const frame = target(event.currentTarget, event.clientX);
        dragging.current.frame = frame;
        setPreview(frame);
      }}
      onPointerUp={(event) => {
        const drag = dragging.current;
        if (!drag || drag.pointer !== event.pointerId) return;
        const frame = target(event.currentTarget, event.clientX);
        cancel();
        if (enabled && drag.path === loadedPath) void window.tria.seekChannel(channel, frame, drag.path);
      }}
      onPointerCancel={cancel}
      onLostPointerCapture={cancel}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.code === "Escape") {
          event.preventDefault();
          cancel();
        } else if (enabled && ["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.code)) {
          event.preventDefault();
          const current = preview ?? Math.round(((percentage ?? 0) / 100) * (durationFrames - 1));
          setPreview(
            event.code === "Home"
              ? 0
              : event.code === "End"
                ? durationFrames - 1
                : Math.max(
                    0,
                    Math.min(durationFrames - 1, current + (event.code === "ArrowRight" ? 1 : -1) * (event.shiftKey ? frameRate : 1))
                  )
          );
        } else if (enabled && event.code === "Enter" && preview !== null) {
          event.preventDefault();
          void window.tria.seekChannel(channel, preview, loadedPath);
          cancel();
        }
      }}
    >
      {preview !== null && <span className="seek-preview">{framesToTimecode(preview, frameRate)} · release to seek/stop</span>}
      <div className="clip-position-track">
        <span className="clip-position-fill" />
        <span className="clip-position-thumb" />
      </div>
    </div>
  );
}
