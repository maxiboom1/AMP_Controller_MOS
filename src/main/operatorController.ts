import type { ChannelId, ListContext, OperatorSettings, PlayerState } from "../shared/types.js";

export interface OperatorItem {
  id: string;
  commandId: string;
  channel: ChannelId | null;
  online: boolean;
  hold: boolean;
  skipped?: boolean;
}
export interface OperatorList extends ListContext {
  items: OperatorItem[];
}
interface Session {
  context: ListContext;
  id: string;
  commandId: string;
  started: boolean;
  playing: boolean;
  statusAt: number;
  positionAt: number;
  frame: number;
  duration: number;
  timer?: ReturnType<typeof setTimeout>;
}
export interface OperatorHost {
  settings(): OperatorSettings;
  list(): OperatorList;
  player(channel: ChannelId): PlayerState;
  owned(channel: ChannelId, item: OperatorItem): boolean;
  cue(item: OperatorItem, context: ListContext): void;
}
const sameContext = (a: ListContext, b: ListContext) => a.mode === b.mode && a.roID === b.roID;

/** Auto-cue is armed by an owned Play operation, then by actual transport feedback. */
export class OperatorController {
  private sessions = new Map<ChannelId, Session>();
  constructor(
    private host: OperatorHost,
    private now = () => Date.now()
  ) {}
  cancel(channel?: ChannelId): void {
    for (const [id, session] of this.sessions)
      if (!channel || channel === id) {
        if (session.timer) clearTimeout(session.timer);
        this.sessions.delete(id);
      }
  }
  play(channel: ChannelId, itemID: string): void {
    this.cancel(channel);
    const list = this.host.list(),
      item = list.items.find((i) => i.id === itemID);
    if (!this.host.settings().autoCueOnEnd || !item || item.hold || !this.host.owned(channel, item)) return;
    this.sessions.set(channel, {
      context: { mode: list.mode, roID: list.roID },
      id: item.id,
      commandId: item.commandId,
      started: false,
      playing: false,
      statusAt: 0,
      positionAt: 0,
      frame: -1,
      duration: 0
    });
  }
  validate(): void {
    for (const [channel, s] of this.sessions) if (!this.valid(channel, s)) this.cancel(channel);
  }
  status(channel: ChannelId, playing: boolean, busy: boolean): void {
    const s = this.sessions.get(channel);
    if (!s) return;
    if (!this.valid(channel, s)) return this.cancel(channel);
    if (s.timer && (playing || busy)) return this.cancel(channel);
    const player = this.host.player(channel);
    if (busy || player.loopPending || player.repeatMode === null) {
      if (s.started) this.cancel(channel);
      return;
    }
    s.statusAt = this.now();
    s.playing = playing;
    if (playing) s.started = true;
    this.evaluate(channel, s);
  }
  position(channel: ChannelId, frame: number, duration: number): void {
    const s = this.sessions.get(channel);
    if (!s) return;
    if (!this.valid(channel, s)) return this.cancel(channel);
    if (s.timer && frame < duration - 1) return this.cancel(channel);
    s.positionAt = this.now();
    s.frame = frame;
    s.duration = duration;
    this.evaluate(channel, s);
  }
  private valid(channel: ChannelId, s: Session): boolean {
    const list = this.host.list(),
      item = list.items.find((i) => i.id === s.id),
      player = this.host.player(channel);
    return (
      this.host.settings().autoCueOnEnd &&
      sameContext(list, s.context) &&
      !!item &&
      item.online &&
      !item.hold &&
      item.channel === channel &&
      item.commandId === s.commandId &&
      this.host.owned(channel, item) &&
      player.connection === "connected" &&
      player.loadedPath === s.commandId &&
      !player.seekPending &&
      (player.repeatMode === 0 || (!s.started && player.repeatMode === null)) &&
      (!s.started || !player.loopPending)
    );
  }
  private evaluate(channel: ChannelId, s: Session): void {
    if (
      !s.started ||
      s.playing ||
      s.timer ||
      s.duration <= 0 ||
      s.frame < s.duration - 1 ||
      this.now() - s.positionAt > 1500 ||
      this.now() - s.statusAt > 1500
    )
      return;
    s.timer = setTimeout(() => {
      if (this.sessions.get(channel) !== s) return;
      if (!this.valid(channel, s) || this.host.player(channel).state === "playing") return this.cancel(channel);
      const list = this.host.list(),
        index = list.items.findIndex((i) => i.id === s.id);
      const next = list.items.slice(index + 1).find((i) => i.channel === channel && i.online && !i.skipped);
      this.cancel(channel);
      if (next) this.host.cue(next, s.context);
    }, this.host.settings().autoCueDelaySeconds * 1000);
  }
}
