import { LoopButton } from "./LoopButton.js";
import { Link, Pause, Play, SkipBack } from "lucide-react";
import { memo } from "react";
import type { ReactElement } from "react";
import type { PlayerState, ChannelId } from "../../shared/types.js";
import { clipProgress } from "../../shared/clipProgress.js";
import { ClipPosition } from "./ClipPosition.js";
import { ChannelStatusIndicator } from "./ChannelStatusIndicator.js";
import { useSmoothedTimecode } from "../hooks/useSmoothedTimecodes.js";
import { classNames, timeText } from "../utils.js";
import { timecodeToFrames } from "../../shared/timecode.js";

function EjectIcon({ size = 17 }: { size?: number }): ReactElement {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M12 5 4.5 14h15L12 5Z" fill="currentColor" />
      <path d="M5 18.5h14" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
    </svg>
  );
}

export const PlayerPanel = memo(function PlayerPanel({
  player,
  channel,
  frameRate
}: {
  player: PlayerState;
  channel: ChannelId;
  frameRate: number;
}): ReactElement {
  const timecodes = useSmoothedTimecode(player, frameRate);
  const online = player.connection === "connected";
  const hasClip = Boolean(player.currentClip);
  const progress = online && hasClip ? clipProgress(timecodes.timecode, player.clipDuration, frameRate) : null;

  return (
    <article className={classNames("player-panel", online && "online", player.state)} aria-label={`Channel ${channel}`}>
      <div className="player-head">
        <div className="player-title">
          <span
            className={classNames("player-channel", player.onAir && "on-air")}
            aria-label={player.onAir ? `Channel ${channel} is on-air` : undefined}
            title={player.onAir ? `Channel ${channel} is on-air` : undefined}
          >
            {channel}
          </span>
          <ChannelStatusIndicator player={player} />
        </div>
        <span className={classNames("conn-dot", player.connection)} role="img" aria-label={player.connection} title={player.connection} />
      </div>

      <div className="player-content">
        <div className="loaded-clip" title={hasClip ? player.currentClip : undefined}>
          {hasClip ? player.currentClip : "No clip"}
        </div>
        <div className="timecodes">
          <div>
            <span>TC</span>
            <strong>{hasClip ? timeText(timecodes.timecode) : "--:--:--:--"}</strong>
          </div>
          <div>
            <span>REM</span>
            <strong>{hasClip ? timeText(timecodes.remaining) : "--:--:--:--"}</strong>
          </div>
        </div>
        <ClipPosition
          channel={channel}
          percentage={progress}
          durationFrames={timecodeToFrames(player.clipDuration ?? "", frameRate) ?? 0}
          frameRate={frameRate}
          loadedPath={player.loadedPath}
          canSeek={online && player.seekAvailable}
          pending={player.seekPending}
          connected={online}
          revision={player.seekRevision ?? 0}
        />
      </div>

      <div className="player-controls">
        <button
          className="icon-button"
          title={`Rewind to Start ${channel} (stop/cue)`}
          aria-label={`Rewind to Start ${channel}`}
          disabled={!online || !hasClip || !player.seekAvailable || player.seekPending}
          onClick={() => void window.tria.seekChannel(channel, 0, player.loadedPath)}
        >
          <SkipBack size={17} />
        </button>
        <button
          className={classNames("icon-button primary", online && hasClip && player.state === "playing" && "transport-active")}
          title={`Play ${channel}`}
          onClick={() => void window.tria.playChannel(channel)}
        >
          <Play size={17} />
        </button>
        <button
          className={classNames("icon-button", online && hasClip && player.state === "cued" && "transport-active")}
          title="Pause"
          onClick={() => void window.tria.pauseChannel(channel)}
        >
          <Pause size={17} />
        </button>
        <LoopButton
          player
          preference={player.loop}
          feedback={player}
          label={`channel ${channel}`}
          onChange={(enabled) => void window.tria.setChannelLoop(channel, enabled)}
        />
        <button className="icon-button danger" title="Eject" onClick={() => void window.tria.ejectChannel(channel)}>
          <EjectIcon size={17} />
        </button>
        <button
          className={classNames("icon-button", "gang-toggle", player.gang && "active")}
          aria-label={`Gang ${channel}`}
          aria-pressed={player.gang === true}
          title="Gang: channel Play buttons/shortcuts only"
          onClick={() => void window.tria.setGang(channel, !player.gang)}
        >
          <Link size={17} />
        </button>
      </div>
    </article>
  );
});
