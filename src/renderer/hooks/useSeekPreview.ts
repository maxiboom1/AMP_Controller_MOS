import { useEffect, useRef, useState } from "react";
import type { ChannelId } from "../../shared/types.js";
import { isSeekResult } from "../../shared/seekResult.js";

interface SubmittedTarget {
  frame: number;
  path: string;
  operation: number;
  expires: number;
  confirmedRevision: number | null;
}

/** The visual target survives pending capability changes and out-of-order IPC delivery. */
export function useSeekPreview({
  channel,
  loadedPath,
  durationFrames,
  connected,
  canSeek,
  pending,
  percentage,
  revision
}: {
  channel: ChannelId;
  loadedPath: string;
  durationFrames: number;
  connected: boolean;
  canSeek: boolean;
  pending: boolean;
  percentage: number | null;
  revision: number;
}) {
  const [preview, setPreview] = useState<number | null>(null);
  const [submitted, setSubmitted] = useState<SubmittedTarget | null>(null);
  const [error, setError] = useState<string | null>(null);
  const operation = useRef(0);
  const latest = useRef({ loadedPath, connected });
  latest.current = { loadedPath, connected };
  useEffect(() => {
    operation.current++;
    setPreview(null);
    setSubmitted(null);
    setError(null);
    return () => {
      operation.current++;
    };
  }, [loadedPath, durationFrames, connected]);
  useEffect(() => {
    if (!canSeek) setPreview(null);
  }, [canSeek]);
  useEffect(() => {
    if (submitted?.confirmedRevision === null || !submitted || pending || revision < submitted.confirmedRevision) return;
    const actual = percentage === null ? null : (percentage * durationFrames) / 100;
    if (actual !== null && Math.abs(actual - submitted.frame) < 0.51) setSubmitted(null);
  }, [submitted, pending, revision, percentage, durationFrames]);
  useEffect(() => {
    if (!submitted) return;
    const timer = window.setTimeout(
      () => {
        if (operation.current !== submitted.operation) return;
        operation.current++;
        setSubmitted(null);
        const message = `Seek display confirmation on ${channel} timed out; showing actual position`;
        setError(message);
        void window.tria.notify(message).catch(() => {});
      },
      Math.max(0, submitted.expires - Date.now())
    );
    return () => window.clearTimeout(timer);
  }, [submitted, channel]);

  const enabled = connected && canSeek && durationFrames > 0 && !pending && !submitted;
  const submit = (frame: number, path: string) => {
    if (!enabled || path !== latest.current.loadedPath) return;
    const id = ++operation.current;
    const target: SubmittedTarget = { frame, path, operation: id, expires: Date.now() + 2500, confirmedRevision: null };
    setPreview(null);
    setError(null);
    setSubmitted(target);
    const current = () => operation.current === id && latest.current.loadedPath === path && latest.current.connected;
    void window.tria
      .seekChannel(channel, frame, path)
      .then((result: unknown) => {
        if (!current()) return;
        if (!isSeekResult(result)) {
          setSubmitted(null);
          const message = `Seek on ${channel}: invalid confirmation reply; showing actual position`;
          setError(message);
          void window.tria.notify(message).catch(() => {});
          return;
        }
        if (result.ok && result.channel === channel && result.loadedPath === path && result.frame === frame) {
          setSubmitted({ ...target, frame: result.frame, confirmedRevision: result.revision });
        } else {
          setSubmitted(null);
          setError(result.ok ? "Seek confirmation belongs to another clip/channel/target" : result.message);
        }
      })
      .catch((reason: unknown) => {
        if (!current()) return;
        setSubmitted(null);
        const message = `Seek request failed on ${channel}: ${String(reason)}`;
        setError(message);
        void window.tria.notify(message).catch(() => {});
      });
  };
  return {
    preview,
    previewAt: (frame: number) => {
      setError(null);
      setPreview(frame);
    },
    cancelPreview: () => setPreview(null),
    target: submitted?.frame ?? preview,
    busy: pending || submitted !== null,
    enabled,
    error,
    submit
  };
}
