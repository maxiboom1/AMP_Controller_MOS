import { Circle, Minus, RefreshCcw } from "lucide-react";
import { memo } from "react";
import type { ReactElement } from "react";
import type { AppSnapshot } from "../../shared/types.js";
import { classNames } from "../utils.js";

export const OctopusRundownsPanel = memo(
  function OctopusRundownsPanel({
    snapshot,
    onRefresh,
    onLoadRundown,
    onRemoveOfflineRundown
  }: {
    snapshot: AppSnapshot;
    onRefresh: () => Promise<void>;
    onLoadRundown: (roID: string) => Promise<void>;
    onRemoveOfflineRundown: (roID: string) => Promise<void>;
  }): ReactElement {
    return (
      <section className="inventory-column newsroom-column" aria-label="Octopus rundowns">
        <div className="section-title">
          <span>Octopus Rundowns</span>
          <div className="inventory-actions">
            <button className="icon-button" title="Refresh Octopus rundowns" onClick={() => void onRefresh()}>
              <RefreshCcw size={16} />
            </button>
          </div>
        </div>

        <div className="inventory-body">
          {snapshot.mos.lastRundownError && <div className="newsroom-message error">{snapshot.mos.lastRundownError}</div>}
          <div className="rundown-list">
            {snapshot.mos.availableRundowns.length === 0 ? (
              <div className="newsroom-empty">No Octopus rundowns received</div>
            ) : (
              snapshot.mos.availableRundowns.map((rundown) => {
                const selected = snapshot.mos.selectedRundownId === rundown.roID;
                const loading = snapshot.mos.loadingRundownId === rundown.roID;
                const offline = !rundown.online;
                return (
                  <div
                    key={rundown.roID}
                    className={classNames("rundown-list-item", selected && "selected", offline && "offline")}
                    title={`${rundown.roSlug || rundown.roID}\n${rundown.roID}`}
                  >
                    {offline ? (
                      <button
                        className="rundown-remove-button"
                        title={`Remove offline rundown ${rundown.roSlug || rundown.roID}`}
                        onClick={(event) => {
                          event.stopPropagation();
                          void onRemoveOfflineRundown(rundown.roID);
                        }}
                      >
                        <Minus size={12} />
                      </button>
                    ) : (
                      <Circle size={8} className="clip-dot" />
                    )}
                    <button className="rundown-select-button" onClick={() => void onLoadRundown(rundown.roID)}>
                      <span>{rundown.roSlug || rundown.roID}</span>
                    </button>
                    {loading && <strong>Loading</strong>}
                  </div>
                );
              })
            )}
          </div>
        </div>
      </section>
    );
  },
  (a, b) =>
    a.snapshot.mos === b.snapshot.mos &&
    a.onRefresh === b.onRefresh &&
    a.onLoadRundown === b.onLoadRundown &&
    a.onRemoveOfflineRundown === b.onRemoveOfflineRundown
);
