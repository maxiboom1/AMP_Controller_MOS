import type { ChannelId } from "../../shared/types.js";
import { positionClipMatches, type PositionFeedback } from "./position.js";

interface Feedback extends PositionFeedback {
  serial: number;
  clipSerial: number;
  speedSerial: number;
  positionSerial: number;
}
interface Pending {
  clip: string;
  target: number;
  stage: "stop" | "position";
  barrier: number;
  resolve(): void;
  reject(error: Error): void;
  timer: ReturnType<typeof setTimeout>;
}
export interface SeekWire {
  write(channel: ChannelId, field: "speed" | "position", value: number): void;
  read(channel: ChannelId): void;
  changed(): void;
  refreshMetadata?(channel: ChannelId): void;
}
/** One bounded transaction per channel; a write/ACK alone never completes a seek. */
export class OpenGearSeek {
  private feedback = new Map<ChannelId, Feedback>();
  private pending = new Map<ChannelId, Pending>();
  private serial = 0;
  constructor(private wire: SeekWire) {}
  busy(channel: ChannelId): boolean {
    return this.pending.has(channel);
  }
  available(channel: ChannelId, clip: string, durationFrames: number): boolean {
    const f = this.feedback.get(channel);
    return (
      !this.busy(channel) &&
      !!f &&
      positionClipMatches(f.clipPath ?? "", clip) &&
      f.writablePosition === true &&
      f.writableSpeed === true &&
      this.units(f, durationFrames) !== null
    );
  }
  private units(f: Feedback, duration: number): number | null {
    // The bundled Channel.updateChannelPositionParam advertises native clip length
    // as Position.max; remaining is max - position - 1. Native counts can be fields.
    const maximum = f.maximum;
    if (!Number.isSafeInteger(duration) || duration <= 0 || typeof maximum !== "number" || !Number.isSafeInteger(maximum) || maximum <= 0)
      return null;
    if (maximum === duration) return 1;
    // AMP reports whole display frames. At two native units/frame an odd clip
    // length can round down or up by half a frame (e.g. 2065 units / 1032 frames).
    // Accept only these exact integer roundings, never an approximate ratio.
    return Math.floor(maximum / 2) === duration || Math.ceil(maximum / 2) === duration ? 2 : null;
  }
  seek(channel: ChannelId, clip: string, frame: number, duration: number): Promise<void> {
    if (!Number.isSafeInteger(frame) || frame < 0 || frame >= duration || !this.available(channel, clip, duration))
      return Promise.reject(new Error("OGP positioning is unavailable for the current clip/timebase"));
    const target = frame * this.units(this.feedback.get(channel)!, duration)!;
    if (!Number.isSafeInteger(target) || target >= this.feedback.get(channel)!.maximum!)
      return Promise.reject(new Error("Seek target is outside native clip bounds"));
    return new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => this.cancel(channel, "OGP seek confirmation timed out; playback was not resumed"), 2000);
      this.pending.set(channel, { clip, target, stage: "stop", barrier: this.serial, resolve, reject, timer });
      this.wire.changed();
      try {
        this.wire.write(channel, "speed", 0);
        this.wire.read(channel);
      } catch (error) {
        this.cancel(channel, String(error));
      }
    });
  }
  update(update: PositionFeedback): void {
    const previous = this.feedback.get(update.channel);
    const clipChanged =
      update.clipPath !== undefined && previous?.clipPath !== undefined && !positionClipMatches(update.clipPath, previous.clipPath);
    const serial = ++this.serial;
    const f: Feedback = {
      ...(clipChanged ? {} : previous),
      ...update,
      serial,
      clipSerial: update.clipPath !== undefined ? serial : (previous?.clipSerial ?? 0),
      speedSerial: update.speed !== undefined ? serial : (previous?.speedSerial ?? 0),
      positionSerial: update.position !== undefined ? serial : (previous?.positionSerial ?? 0)
    };
    this.feedback.set(update.channel, f);
    if (
      previous?.clipPath !== f.clipPath ||
      previous?.maximum !== f.maximum ||
      previous?.writablePosition !== f.writablePosition ||
      previous?.writableSpeed !== f.writableSpeed
    )
      this.wire.changed();
    if (
      (clipChanged || previous?.clipPath === undefined) &&
      update.clipPath !== undefined &&
      (update.maximum === undefined || update.writablePosition === undefined || update.writableSpeed === undefined)
    ) {
      this.wire.refreshMetadata?.(update.channel);
    }
    const pending = this.pending.get(update.channel);
    if (!pending) return;
    if (update.clipPath !== undefined && !positionClipMatches(update.clipPath, pending.clip))
      return this.cancel(update.channel, "Loaded clip changed during seek");
    if (typeof f.maximum !== "number" || !Number.isSafeInteger(f.maximum) || f.maximum <= 0 || pending.target >= f.maximum)
      return this.cancel(update.channel, "Seek target is outside native clip bounds after length update");
    if (f.clipSerial <= pending.barrier || f.speedSerial <= pending.barrier || f.speed !== 0) return;
    if (pending.stage === "stop") {
      pending.stage = "position";
      pending.barrier = serial;
      try {
        this.wire.write(update.channel, "position", pending.target);
        this.wire.read(update.channel);
      } catch (error) {
        this.cancel(update.channel, String(error));
      }
    } else if (f.positionSerial > pending.barrier && f.position === pending.target) {
      this.pending.delete(update.channel);
      clearTimeout(pending.timer);
      this.wire.changed();
      pending.resolve();
    }
  }
  cancel(channel: ChannelId, reason = "Seek cancelled"): void {
    const pending = this.pending.get(channel);
    if (!pending) return;
    this.pending.delete(channel);
    clearTimeout(pending.timer);
    this.wire.changed();
    pending.reject(new Error(reason));
  }
  reset(): void {
    for (const channel of this.pending.keys()) this.cancel(channel, "OGP disconnected during seek");
    this.feedback.clear();
  }
}
