import { CHANNELS } from "../shared/channels.js";
import type { ChannelId, LoopFeedback, RepeatMode } from "../shared/types.js";
import type { AmpClient, AmpCommandContext } from "./amp/ampClient.js";
import { AMP } from "./amp/ampProtocol.js";
import type { ChannelRepeatUpdate } from "./opengear/repeat.js";

interface LoopChannel {
  loaded: string;
  confirmed: boolean;
  amp: RepeatMode | null;
  ogp: { clipPath: string; repeat: RepeatMode | null } | null;
  generation: number;
  pending?: { enabled: boolean; acknowledged: boolean; timer: NodeJS.Timeout };
  cue?: { enabled: boolean; timer: NodeJS.Timeout; poll: NodeJS.Timeout; loaded: boolean; ready: boolean };
  published?: LoopFeedback;
}

export class LoopController {
  private channels = Object.fromEntries(
    CHANNELS.map((channel) => [channel, { loaded: "", confirmed: false, amp: null, ogp: null, generation: 0 }])
  ) as Record<ChannelId, LoopChannel>;
  private ogpConnected = false;
  constructor(
    private amp: Pick<AmpClient, "send" | "isConnected" | "cancelLoop">,
    private folder: () => string,
    private requestRepeat: (channel: ChannelId) => void,
    private changed: (channel: ChannelId, feedback: LoopFeedback) => void,
    private notify: (level: "info" | "warn", text: string) => void
  ) {}

  matches(a: string, b: string): boolean {
    const key = (value: string): string => {
      const path = value.replace(/\\/g, "/").replace(/^V:\//i, "").replace(/^\/+/, "");
      return (path.includes("/") ? path : `${this.folder()}/${path}`).toLowerCase();
    };
    return Boolean(a && b && key(a) === key(b));
  }
  feedback(channel: ChannelId): LoopFeedback {
    const c = this.channels[channel];
    const useOgp = this.ogpConnected && c.ogp?.repeat !== null && c.ogp?.repeat !== undefined && this.matches(c.loaded, c.ogp.clipPath);
    const repeatMode = useOgp ? c.ogp!.repeat : c.confirmed ? c.amp : null;
    return {
      repeatMode,
      loopSource: useOgp ? "opengear" : repeatMode === null ? "unknown" : "amp",
      loopPending: Boolean(c.pending || c.cue),
      loopTarget: c.pending?.enabled ?? c.cue?.enabled ?? null
    };
  }
  matchesReportedClip(channel: ChannelId, path: string): boolean {
    const c = this.channels[channel];
    // A cue may still be waiting for its clip to replace the previous one.
    if (c.cue) return this.matches(path, c.loaded);
    return !this.ogpConnected || !c.ogp || this.matches(path, c.ogp.clipPath);
  }
  isLoadedClipConfirmed(channel: ChannelId, path: string): boolean {
    const c = this.channels[channel];
    return c.confirmed && this.matches(c.loaded, path) && this.matchesReportedClip(channel, path);
  }
  private publish(channel: ChannelId): void {
    const c = this.channels[channel],
      next = this.feedback(channel),
      old = c.published;
    if (old && Object.keys(next).every((key) => old[key as keyof LoopFeedback] === next[key as keyof LoopFeedback])) return;
    c.published = next;
    this.changed(channel, next);
  }
  reset(channel: ChannelId): void {
    const c = this.channels[channel];
    this.cancel(channel);
    c.loaded = "";
    c.confirmed = false;
    c.amp = null;
    c.ogp = null;
    this.publish(channel);
  }
  accepts(channel: ChannelId, context?: AmpCommandContext): boolean {
    return !context?.scope?.startsWith("loop") || context.generation === this.channels[channel].generation;
  }
  private cancel(channel: ChannelId): void {
    const c = this.channels[channel];
    c.generation++;
    if (c.pending) clearTimeout(c.pending.timer);
    if (c.cue) {
      clearTimeout(c.cue.timer);
      clearInterval(c.cue.poll);
    }
    c.pending = undefined;
    c.cue = undefined;
    this.amp.cancelLoop?.(channel);
  }
  disconnect(): void {
    this.ogpConnected = false;
    CHANNELS.forEach((channel) => this.reset(channel));
  }
  openGearConnection(connected: boolean): void {
    if (connected === this.ogpConnected) return;
    this.ogpConnected = connected;
    for (const channel of CHANNELS) {
      this.channels[channel].ogp = null;
      this.publish(channel);
    }
  }
  openGear(update: ChannelRepeatUpdate): void {
    if (!this.ogpConnected) return;
    const c = this.channels[update.channel];
    const previous = c.ogp;
    const clipPath = update.clipPath ?? previous?.clipPath ?? "";
    const changedClip = previous && !this.matches(clipPath, previous.clipPath);
    c.ogp = { clipPath, repeat: update.repeat ?? (changedClip ? null : (previous?.repeat ?? null)) };
    this.confirm(update.channel, true);
    this.publish(update.channel);
  }
  loaded(channel: ChannelId, path: string, context?: AmpCommandContext): boolean {
    const c = this.channels[channel];
    if (c.cue && (context?.scope !== "loop-cue" || context.generation !== c.generation || !this.matches(path, c.loaded))) return false;
    if (!c.cue && !this.matches(path, c.loaded)) {
      this.cancel(channel);
      c.amp = null;
    }
    c.loaded = path;
    c.confirmed = Boolean(path);
    if (c.cue) c.cue.loaded = true;
    this.finishCue(channel);
    this.publish(channel);
    return true;
  }
  status(channel: ChannelId, busy: boolean, enabled: boolean, context?: AmpCommandContext): void {
    const c = this.channels[channel];
    if (c.cue) {
      if (context?.scope === "loop-cue" && context.generation === c.generation) c.cue.ready = !busy;
      this.finishCue(channel);
    } else {
      c.amp = enabled ? 1 : 0;
      this.confirm(channel, context?.scope === "loop" && context.generation === c.generation);
    }
    this.publish(channel);
  }
  cue(channel: ChannelId, path: string, enabled: boolean): void {
    this.reset(channel);
    const c = this.channels[channel];
    c.loaded = path;
    const generation = c.generation;
    const probe = (): void => {
      if (!c.cue || c.generation !== generation) return;
      const context = { scope: "loop-cue", generation };
      this.amp.send(channel, AMP.ID_LOADED_REQUEST, `verify loaded ID ${channel}`, { ...context, dedupeKey: `loop-cue-id-${channel}` });
      this.amp.send(channel, AMP.STATUS_SENSE_ALL, `verify cue ready ${channel}`, { ...context, dedupeKey: `loop-cue-status-${channel}` });
    };
    c.cue = {
      enabled,
      loaded: false,
      ready: false,
      timer: setTimeout(() => {
        if (c.generation !== generation || !c.cue) return;
        this.cancel(channel);
        this.publish(channel);
        this.notify("warn", `Loop not applied on ${channel}: clip load was not confirmed`);
      }, 5000),
      poll: setInterval(probe, 200)
    };
    probe();
    this.publish(channel);
  }
  private finishCue(channel: ChannelId): void {
    const c = this.channels[channel];
    if (!c.cue?.loaded || !c.cue.ready) return;
    const enabled = c.cue.enabled;
    this.cancel(channel);
    this.request(channel, enabled);
  }
  request(channel: ChannelId, enabled: boolean): boolean {
    const c = this.channels[channel];
    if (c.cue) {
      c.cue.enabled = enabled;
      this.publish(channel);
      return true;
    }
    if (!this.amp.isConnected(channel)) {
      this.notify("warn", `Loop not sent: AMP channel ${channel} is disconnected`);
      return false;
    }
    this.cancel(channel);
    const generation = c.generation;
    c.pending = {
      enabled,
      acknowledged: false,
      timer: setTimeout(() => {
        if (c.generation !== generation || !c.pending) return;
        this.cancel(channel);
        this.publish(channel);
        this.notify("warn", `Loop ${enabled ? "on" : "off"} was not confirmed on ${channel}`);
      }, 2000)
    };
    if (
      !this.amp.send(channel, enabled ? AMP.LOOP_ON : AMP.LOOP_OFF, `loop ${channel} ${enabled ? "on" : "off"}`, {
        scope: "loop",
        generation
      })
    ) {
      this.cancel(channel);
      this.publish(channel);
      return false;
    }
    this.publish(channel);
    this.notify("info", `Loop ${enabled ? "on" : "off"} requested on ${channel}`);
    return true;
  }
  response(channel: ChannelId, code: string, context?: AmpCommandContext): void {
    const c = this.channels[channel];
    if (context?.scope !== "loop" || context.generation !== c.generation || !c.pending) return;
    if (code === AMP.NAK || code === AMP.ERROR) {
      this.cancel(channel);
      this.publish(channel);
      this.notify("warn", `Loop command rejected on ${channel}`);
    } else if (code === AMP.ACK) {
      c.pending.acknowledged = true;
      this.requestRepeat(channel);
      this.amp.send(channel, AMP.STATUS_SENSE_ALL, `verify loop ${channel}`, {
        scope: "loop",
        generation: c.generation,
        dedupeKey: `verify-loop-${channel}`
      });
    }
  }
  private confirm(channel: ChannelId, fresh: boolean): void {
    const c = this.channels[channel],
      current = this.feedback(channel);
    if (!fresh || !c.pending?.acknowledged || current.repeatMode !== (c.pending.enabled ? 1 : 0)) return;
    const enabled = c.pending.enabled;
    clearTimeout(c.pending.timer);
    c.pending = undefined;
    this.notify("info", `Loop ${enabled ? "on" : "off"} confirmed on ${channel}`);
  }
}
