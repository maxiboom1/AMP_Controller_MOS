import { useState, type ReactElement } from "react";
import { X } from "lucide-react";
import { CHANNELS } from "../../shared/channels.js";
import type { AppSnapshot, AutoAssignRequest, ListContext } from "../../shared/types.js";
import { assignmentToken, planAssignments } from "../../shared/operator.js";
export function AutoAssignDialog({
  snapshot,
  context,
  onClose
}: {
  snapshot: AppSnapshot;
  context: ListContext;
  onClose(): void;
}): ReactElement {
  const [rows] = useState(() =>
    context.mode === "manual" ? snapshot.state.playlist : snapshot.newsroom.items.map((i) => ({ ...i, id: i.runtimeID }))
  );
  const [request, setRequest] = useState<AutoAssignRequest>(() => ({
    ...context,
    token: assignmentToken(rows),
    channels: [...CHANNELS],
    fillEmptyOnly: false,
    skipCued: true,
    skipPlaying: true,
    excludeText: "",
    startFromSelected: false,
    selectedItemId: context.mode === "manual" ? snapshot.state.selectedItemId : snapshot.newsroom.selectedStoryId
  }));
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const count = request.channels.length ? planAssignments(rows, request).size : 0;
  return (
    <div
      className="modal-backdrop"
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.code === "Escape" && !saving) onClose();
      }}
    >
      <section className="auto-assign-dialog" role="dialog" aria-modal="true" aria-label="Auto-assign channels">
        <div className="modal-head">
          <strong>Auto-assign channels</strong>
          <button className="icon-button" aria-label="Close auto-assign" disabled={saving} onClick={onClose}>
            <X size={17} />
          </button>
        </div>
        <div className="auto-assign-pool">
          {CHANNELS.map((channel) => (
            <label key={channel}>
              <input
                type="checkbox"
                checked={request.channels.includes(channel)}
                onChange={(e) =>
                  setRequest({
                    ...request,
                    channels: e.target.checked ? [...request.channels, channel] : request.channels.filter((c) => c !== channel)
                  })
                }
              />
              {channel}
            </label>
          ))}
        </div>
        {(
          [
            ["fillEmptyOnly", "Fill empty only"],
            ["skipCued", "Skip cued clips"],
            ["skipPlaying", "Skip playing clips"]
          ] as const
        ).map(([key, label]) => (
          <label className="auto-assign-option" key={key}>
            <input type="checkbox" checked={request[key]} onChange={(e) => setRequest({ ...request, [key]: e.target.checked })} />
            {label}
          </label>
        ))}
        <label className="auto-assign-filter">
          Skip clip names containing
          <input
            autoFocus
            maxLength={1000}
            value={request.excludeText}
            onChange={(e) => setRequest({ ...request, excludeText: e.target.value })}
          />
        </label>
        <label className="auto-assign-option">
          <input
            type="checkbox"
            checked={request.startFromSelected === true}
            disabled={!request.selectedItemId}
            onChange={(e) => setRequest({ ...request, startFromSelected: e.target.checked })}
          />
          Start from selected line
        </label>
        {!request.selectedItemId && <p className="helper-text">Select a line first to start assignment from that line.</p>}
        <p className="helper-text">Cycle in A–D order through the selected pool. {count} assignments will change.</p>
        {error && <p role="alert">{error}</p>}
        <div className="auto-assign-actions">
          <button className="text-button" disabled={saving} onClick={onClose}>
            Cancel
          </button>
          <button
            className="text-button primary"
            disabled={saving || !request.channels.length}
            onClick={() => {
              setSaving(true);
              void window.tria.autoAssign(request).then(onClose, (e) => {
                setError(String(e));
                setSaving(false);
              });
            }}
          >
            Apply
          </button>
        </div>
      </section>
    </div>
  );
}
