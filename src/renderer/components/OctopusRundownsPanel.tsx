import { Circle, RefreshCcw } from "lucide-react";
import type { ReactElement } from "react";
import type { AppSnapshot } from "../../shared/types.js";
import { classNames } from "../utils.js";

export function OctopusRundownsPanel({
  snapshot,
  onRefresh,
  onLoadRundown
}: {
  snapshot: AppSnapshot;
  onRefresh: () => Promise<void>;
  onLoadRundown: (roID: string) => Promise<void>;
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
              return (
                <button
                  key={rundown.roID}
                  className={classNames("rundown-list-item", selected && "selected")}
                  title={rundown.roID}
                  onClick={() => void onLoadRundown(rundown.roID)}
                >
                  <Circle size={8} className="clip-dot" />
                  <span>{rundown.roSlug || rundown.roID}</span>
                  {loading && <strong>Loading</strong>}
                </button>
              );
            })
          )}
        </div>
      </div>
    </section>
  );
}
