export type ChannelId = "A" | "B" | "C" | "D";

export type ConnectionState = "disconnected" | "connecting" | "connected" | "error";

export type CuePlayState = "idle" | "cued" | "playing";

export type RepeatMode = 0 | 1 | 2 | 3 | 4;
export interface LoopFeedback {
  repeatMode: RepeatMode | null;
  loopSource: "opengear" | "amp" | "unknown";
  loopPending: boolean;
  loopTarget: boolean | null;
}

export type LoggingLevel = "normal" | "debug";

export interface ShortcutSettings {
  play: string;
  cue: string;
  loop: string;
  assignA: string;
  assignB: string;
  assignC: string;
  assignD: string;
}

export interface MosSettings {
  enabled: boolean;
  mosID: string;
  ncsID: string;
  octopusIp: string;
  localHost: string;
  mediaPort: number;
  rundownPort: number;
  reconnectMs: number;
  replyToHeartbeats: boolean;
}

export interface AppSettings {
  triaIp: string;
  port: number;
  shortcuts: ShortcutSettings;
  workingFolder: string;
  showEmptyStories: boolean;
  showSkippedStories: boolean;
  transportPollMs: number;
  frameRate: number;
  shortClipThresholdSeconds: number;
  tallyEnabled: boolean;
  tallyPort: number;
  tallyChannelIds: Record<ChannelId, number>;
  onAirGuardEnabled: boolean;
  loggingLevel: LoggingLevel;
  mos: MosSettings;
}

export interface InventoryClip {
  id: string;
  name: string;
  folder: string;
  fullPath: string;
  commandId: string;
  online: boolean;
  duration?: string;
}

export interface InventoryFolder {
  id: string;
  name: string;
  path: string;
}

export interface PlaylistItem {
  id: string;
  clipName: string;
  folder: string;
  fullPath: string;
  commandId: string;
  online: boolean;
  duration?: string;
  loop: boolean;
  assignedChannel: ChannelId | null;
  state: CuePlayState;
  /** Runtime display only; never persisted as an operator preference. */
  loopFeedback?: LoopFeedback;
}

export interface PlayerState extends LoopFeedback {
  channel: ChannelId;
  ampChannel: string;
  connection: ConnectionState;
  currentClip: string;
  loadedPath: string;
  loop: boolean;
  commandedLoop: boolean;
  reportedLoop: boolean | null;
  state: CuePlayState;
  timecode: string;
  remaining: string;
  lastMessage: string;
  onAir: boolean;
}

export interface PersistedState {
  playlist: PlaylistItem[];
  selectedItemId: string | null;
  selectedFolder: string;
}

export interface NewsroomOperatorPreference {
  loop: boolean;
  operatorChannel: ChannelId | null;
}

export type NewsroomOperatorState = Record<string, Record<string, NewsroomOperatorPreference>>;

export interface StatusMessage {
  level: "info" | "warn" | "error";
  text: string;
  at: string;
  details?: string;
}

export interface TslIncomingMessage {
  at: string;
  sourceId: number;
  channel: ChannelId;
  state: "on-air" | "off-air";
  kind: "update" | "sync-message";
  text: string;
}

export interface TallyRuntimeState {
  enabled: boolean;
  listening: boolean;
  clientCount: number;
  port: number;
  lastMessage: string;
  recentMessages: TslIncomingMessage[];
}

export interface MosEndpointState {
  state: ConnectionState;
  lastMessage: string;
}

export interface MosDebugEntry {
  id: string;
  at: string;
  direction: "RX" | "TX";
  endpoint: string;
  messageType: string;
  messageID: string;
  roID: string | null;
  rawXml: string;
}

export interface MosRundownSummary {
  roID: string;
  roSlug: string;
  receivedAt: string;
  online: boolean;
}

export interface MosRundownStory {
  storyID: string;
  storySlug: string;
  storyNum: string;
  skipped: boolean;
  mosVtrChannel?: string;
  mosClipName?: string;
  metadataColumns?: Record<string, string>;
  raw: unknown;
}

export interface NewsroomRundownItem {
  storyID: string;
  storySlug: string;
  skipped: boolean;
  item: string;
  clipName: string;
  commandId: string;
  online: boolean;
  loop: boolean;
  assignedChannel: ChannelId | null;
  newsroomChannel: ChannelId | null;
  operatorChannel: ChannelId | null;
  pendingNewsroomChannel?: ChannelId;
  channelSynced: boolean;
  channelSyncState: "idle" | "syncing" | "error";
  state: CuePlayState;
  loopFeedback?: LoopFeedback;
}

export interface NewsroomRuntimeSnapshot {
  selectedStoryId: string | null;
  items: NewsroomRundownItem[];
}

export interface MosStatus {
  mediaClient: MosEndpointState;
  mediaListener: MosEndpointState;
  rundownClient: MosEndpointState;
  rundownListener: MosEndpointState;
  lastReceivedType: string;
  lastRundownReceivedType: string;
  lastRundownReceivedAt: string;
  lastAck: string;
  lastError: string;
  debugLog: MosDebugEntry[];
  availableRundowns: MosRundownSummary[];
  selectedRundownId: string;
  selectedRundownSlug: string;
  rundownStories: MosRundownStory[];
  loadingRundownId: string;
  lastRundownError: string;
}

export interface AppSnapshot {
  revision: number;
  connectionRequested: boolean;
  openGear: OpenGearStatus;
  appVersion: string;
  settings: AppSettings;
  state: PersistedState;
  inventory: {
    folders: InventoryFolder[];
    clips: InventoryClip[];
    selectedFolder: string;
    loading: boolean;
    source: "opengear" | "amp" | "none";
    stale: boolean;
  };
  players: Record<ChannelId, PlayerState>;
  tally: TallyRuntimeState;
  mos: MosStatus;
  newsroom: NewsroomRuntimeSnapshot;
  status: StatusMessage;
}

export interface OpenGearStatus {
  state: ConnectionState;
  ready: boolean;
  endpoint: string;
  lastInventoryAt: string | null;
}

export interface CollectionUpdate<T> {
  upsert: T[];
  remove: string[];
  order?: string[];
}

export interface AppUpdate {
  revision: number;
  sections: Partial<Omit<AppSnapshot, "revision" | "inventory" | "state" | "newsroom" | "players" | "mos">>;
  mos?: Partial<Omit<MosStatus, "debugLog" | "availableRundowns" | "rundownStories">> & {
    debugLog?: CollectionUpdate<MosDebugEntry>;
    availableRundowns?: CollectionUpdate<MosRundownSummary>;
    rundownStories?: CollectionUpdate<MosRundownStory>;
  };
  players?: Partial<Record<ChannelId, PlayerState>>;
  inventory?: Partial<Omit<AppSnapshot["inventory"], "clips">> & { clips?: CollectionUpdate<InventoryClip> };
  state?: Partial<Omit<PersistedState, "playlist">> & { playlist?: CollectionUpdate<PlaylistItem> };
  newsroom?: { selectedStoryId?: string | null; items?: CollectionUpdate<NewsroomRundownItem> };
}

export interface AmpConnectionSummary {
  channel: ChannelId;
  ampChannel: string;
  state: ConnectionState;
  lastMessage: string;
}

export interface AmpParsedMessage {
  code: string;
  kind: "ack" | "nak" | "error" | "complete" | "payload";
  length?: number;
  payloadHex?: string;
  raw: string;
}

export interface AppApi {
  getSnapshot: () => Promise<AppSnapshot>;
  saveSettings: (settings: AppSettings) => Promise<void>;
  connect: () => Promise<void>;
  disconnect: () => Promise<void>;
  connectMos: () => Promise<void>;
  disconnectMos: () => Promise<void>;
  requestMosRundowns: () => Promise<void>;
  loadMosRundown: (roID: string) => Promise<void>;
  removeOfflineMosRundown: (roID: string) => Promise<void>;
  selectNewsroomStory: (storyID: string) => Promise<void>;
  cueNewsroomStory: (storyID: string) => Promise<void>;
  playNewsroomStory: (storyID: string) => Promise<void>;
  setNewsroomStoryLoop: (storyID: string, enabled: boolean) => Promise<void>;
  assignNewsroomStoryChannel: (storyID: string, channel: ChannelId) => Promise<void>;
  syncNewsroomStoryChannel: (storyID: string) => Promise<void>;
  refreshInventory: () => Promise<void>;
  setInventoryFolder: (folder: string) => Promise<void>;
  selectPlaylistItem: (itemId: string) => Promise<void>;
  saveState: (state: PersistedState) => Promise<void>;
  cueItem: (itemId: string) => Promise<void>;
  playItem: (itemId: string) => Promise<void>;
  playChannel: (channel: ChannelId) => Promise<void>;
  pauseChannel: (channel: ChannelId) => Promise<void>;
  ejectChannel: (channel: ChannelId) => Promise<void>;
  setLoop: (itemId: string, enabled: boolean) => Promise<void>;
  setChannelLoop: (channel: ChannelId, enabled: boolean) => Promise<void>;
  notify: (text: string) => Promise<void>;
  clearTallyMessages: () => Promise<void>;
  openLogsFolder: () => Promise<string>;
  onUpdate: (callback: (update: AppUpdate) => void) => () => void;
  onMenuAction: (callback: (action: "settings") => void) => () => void;
}
