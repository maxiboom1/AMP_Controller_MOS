import { AMP_CHANNELS } from "../shared/channels.js";
import type { ChannelId, PlayerState } from "../shared/types.js";

export function defaultPlayerState(channel: ChannelId): PlayerState {
  return {
    channel,
    ampChannel: AMP_CHANNELS[channel],
    connection: "disconnected",
    currentClip: "",
    loadedPath: "",
    loop: false,
    commandedLoop: false,
    reportedLoop: null,
    loopSource: "unknown",
    repeatMode: null,
    loopPending: false,
    loopTarget: null,
    state: "idle",
    timecode: "--:--:--:--",
    remaining: "--:--:--:--",
    lastMessage: "",
    onAir: false
  };
}

export function withCommandedLoop(player: PlayerState, enabled: boolean): PlayerState {
  return {
    ...player,
    commandedLoop: enabled,
    loopPending: true,
    loopTarget: enabled
  };
}

export function withReportedLoop(player: PlayerState, reportedLoop: boolean): PlayerState {
  return {
    ...player,
    reportedLoop,
    loop: reportedLoop,
    repeatMode: reportedLoop ? 1 : 0,
    loopSource: "amp"
  };
}

export function withUnknownLoop(player: PlayerState): PlayerState {
  return {
    ...player,
    loop: false,
    commandedLoop: false,
    reportedLoop: null,
    loopSource: "unknown",
    repeatMode: null,
    loopPending: false,
    loopTarget: null
  };
}
