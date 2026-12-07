import { useEffect, useRef, type CSSProperties, type ReactElement } from "react";
import type { ChannelId } from "../../shared/types.js";
import { classNames } from "../utils.js";
import { framesToTimecode } from "../../shared/timecode.js";
import { useSeekPreview } from "../hooks/useSeekPreview.js";

export function ClipPosition({
  channel,
  percentage,
  durationFrames = 0,
  frameRate = 25,
  loadedPath = "",
  canSeek = false,
  pending = false,
  connected = true,
  revision = 0
}: {
  channel: ChannelId;
  percentage: number | null;
  durationFrames?: number;
  frameRate?: number;
  loadedPath?: string;
  canSeek?: boolean;
  pending?: boolean;
  connected?: boolean;
  revision?: number;
}): ReactElement {
  const seeking = useSeekPreview({ channel, loadedPath, durationFrames, connected, canSeek, pending, percentage, revision });
  const dragging = useRef<{ pointer: number; frame: number; path: string } | null>(null);
  const cancel = () => {
    dragging.current = null;
    seeking.cancelPreview();
  };
  useEffect(() => {
    dragging.current = null;
  }, [loadedPath, durationFrames, connected, canSeek]);
  const enabled = seeking.enabled;
  const shown = seeking.target === null ? percentage : durationFrames > 0 ? (seeking.target / durationFrames) * 100 : 0;
  const target = (node: HTMLElement, x: number) => {
    const rect = node.getBoundingClientRect();
    return Math.round(Math.max(0, Math.min(1, (x - rect.left) / Math.max(1, rect.width))) * (durationFrames - 1));
  };
  return (
    <div
      className={classNames("clip-position", shown === null && "unavailable", enabled && "seekable", seeking.busy && "seek-pending")}
      role={enabled ? "slider" : "progressbar"}
      tabIndex={enabled ? 0 : undefined}
      aria-busy={seeking.busy}
      aria-label={`Channel ${channel} clip position`}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={shown === null ? undefined : Math.round(shown * 100) / 100}
      aria-valuetext={
        seeking.target !== null
          ? framesToTimecode(seeking.target, frameRate)
          : shown === null
            ? "Position unavailable"
            : `${Math.round(shown)}%`
      }
      title={
        seeking.error ??
        (seeking.busy
          ? "Waiting for stopped-position confirmation"
          : enabled
            ? "Drag to seek and stop. Escape cancels."
            : "Clip position (read-only; OGP positioning or confirmed duration unavailable)")
      }
      style={{ "--clip-position": `${shown ?? 0}%` } as CSSProperties}
      onPointerDown={(event) => {
        if (!enabled || event.button !== 0) return;
        event.preventDefault();
        event.currentTarget.focus();
        event.currentTarget.setPointerCapture(event.pointerId);
        const frame = target(event.currentTarget, event.clientX);
        dragging.current = { pointer: event.pointerId, frame, path: loadedPath };
        seeking.previewAt(frame);
      }}
      onPointerMove={(event) => {
        if (dragging.current?.pointer !== event.pointerId) return;
        if (!enabled) return cancel();
        const frame = target(event.currentTarget, event.clientX);
        dragging.current.frame = frame;
        seeking.previewAt(frame);
      }}
      onPointerUp={(event) => {
        const drag = dragging.current;
        if (!drag || drag.pointer !== event.pointerId) return;
        const frame = target(event.currentTarget, event.clientX);
        dragging.current = null;
        if (enabled && drag.path === loadedPath) seeking.submit(frame, drag.path);
        else seeking.cancelPreview();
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
          const current = seeking.preview ?? Math.round(((percentage ?? 0) / 100) * durationFrames);
          seeking.previewAt(
            event.code === "Home"
              ? 0
              : event.code === "End"
                ? durationFrames - 1
                : Math.max(
                    0,
                    Math.min(durationFrames - 1, current + (event.code === "ArrowRight" ? 1 : -1) * (event.shiftKey ? frameRate : 1))
                  )
          );
        } else if (enabled && event.code === "Enter" && seeking.preview !== null) {
          event.preventDefault();
          seeking.submit(seeking.preview, loadedPath);
        }
      }}
    >
      {seeking.target !== null && (
        <span className="seek-preview">
          {framesToTimecode(seeking.target, frameRate)} · {seeking.busy ? "waiting for confirmation" : "release to seek/stop"}
        </span>
      )}
      <div className="clip-position-track">
        <span className="clip-position-fill" />
        <span className="clip-position-thumb" />
      </div>
    </div>
  );
}
