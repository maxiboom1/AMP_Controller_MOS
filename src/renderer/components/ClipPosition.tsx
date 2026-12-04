import type { CSSProperties, ReactElement } from "react";
import type { ChannelId } from "../../shared/types.js";
import { classNames } from "../utils.js";

export function ClipPosition({ channel, percentage }: { channel: ChannelId; percentage: number | null }): ReactElement {
  return (
    <div
      className={classNames("clip-position", percentage === null && "unavailable")}
      role="progressbar"
      aria-label={`Channel ${channel} clip position`}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percentage === null ? undefined : Math.round(percentage * 100) / 100}
      aria-valuetext={percentage === null ? "Position unavailable" : `${Math.round(percentage)}%`}
      title={percentage === null ? "Clip position unavailable" : "Clip position (read-only)"}
      style={{ "--clip-position": `${percentage ?? 0}%` } as CSSProperties}
    >
      <div className="clip-position-track">
        <span className="clip-position-fill" />
        <span className="clip-position-thumb" />
      </div>
    </div>
  );
}
