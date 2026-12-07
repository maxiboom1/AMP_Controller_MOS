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
export type LoggingLevel = "off" | "normal" | "debug";

export interface ShortcutSettings {
  play: string;
  cue: string;
  loop: string;
  assignA: string;
  assignB: string;
  assignC: string;
  assignD: string;
  channelPlayA: string;
  channelPlayB: string;
  channelPlayC: string;
  channelPlayD: string;
  autoOff: string;
}

export interface OperatorSettings {
  autoCueOnEnd: boolean;
  autoCueDelaySeconds: number;
  colorPlayingItems: boolean;
  playingItemColor: string;
}
export interface ListContext {
  mode: "manual" | "newsroom";
  roID: string;
}
export interface AutoAssignRequest extends ListContext {
  token: string;
  channels: ChannelId[];
  fillEmptyOnly: boolean;
  skipCued: boolean;
  skipPlaying: boolean;
  excludeText: string;
  startFromSelected?: boolean;
  selectedItemId?: string | null;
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
  operator: OperatorSettings;
  workingFolder: string;
  showSkippedStories: boolean;
  transportPollMs: number;
  frameRate: number;
  shortClipThresholdSeconds: number;
  tallyEnabled: boolean;
  tallyPort: number;
  tallyChannelIds: Record<ChannelId, number>;
  onAirGuardEnabled: boolean;
  loggingLevel: LoggingLevel;
  ampLoggingLevel: ProtocolLoggingLevel;
  mosLoggingLevel: ProtocolLoggingLevel;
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
  autoCueHold?: boolean;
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
  /** Confirmed loaded clip's cached duration; runtime display only. */
  clipDuration?: string | null;
  lastMessage: string;
  onAir: boolean;
  gang?: boolean;
  seekAvailable?: boolean;
  seekPending?: boolean;
  /** Snapshot revision carrying this channel's last confirmed seek; runtime only. */
  seekRevision?: number;
}

export interface PersistedState {
  playlist: PlaylistItem[];
  selectedItemId: string | null;
  selectedFolder: string;
}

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
  items: MosRundownItem[];
  raw: unknown;
}
export interface NewsroomRundownItem {
  runtimeID: string;
  storyID: string;
  itemID: string;
  objID: string;
  storySlug: string;
  skipped: boolean;
  item: string;
  clipName: string;
  commandId: string;
  online: boolean;
  loop: boolean;
  autoCueHold?: boolean;
  assignedChannel: ChannelId | null;
  state: CuePlayState;
  validationWarning?: string;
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
  objects: MosObjectRecord[];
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
  mos?: Partial<Omit<MosStatus, "debugLog" | "availableRundowns" | "rundownStories" | "objects">> & {
    objects?: CollectionUpdate<MosObjectRecord>;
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

export type SeekResult =
  | { ok: true; channel: ChannelId; loadedPath: string; frame: number; revision: number }
  | { ok: false; message: string };

export interface AppApi {
  setListContext: (context: ListContext) => Promise<void>;
  autoAssign: (request: AutoAssignRequest) => Promise<void>;
  setAutoCueHold: (mode: ListContext["mode"], id: string, enabled: boolean) => Promise<void>;
  setGang: (channel: ChannelId, enabled: boolean) => Promise<void>;
  seekChannel: (channel: ChannelId, frame: number, loadedPath: string) => Promise<SeekResult>;
  getInterfacePreferences: () => Promise<import("./uiStyles.js").InterfacePreferenceState>;
  saveInterfacePreferences: (values: import("./uiStyles.js").InterfacePreferences) => Promise<void>;
  resetInterfacePreferences: () => Promise<void>;
  getSnapshot: () => Promise<AppSnapshot>;
  saveSettings: (settings: AppSettings) => Promise<void>;
  connect: () => Promise<void>;
  disconnect: () => Promise<void>;
  connectMos: () => Promise<void>;
  disconnectMos: () => Promise<void>;
  requestMosRundowns: () => Promise<void>;
  loadMosRundown: (roID: string) => Promise<void>;
  removeOfflineMosRundown: (roID: string) => Promise<void>;
  selectNewsroomStory: (storyID: NewsroomItemTarget | string) => Promise<void>;
  cueNewsroomStory: (target: NewsroomItemTarget) => Promise<void>;
  playNewsroomStory: (target: NewsroomItemTarget) => Promise<void>;
  setNewsroomStoryLoop: (target: NewsroomItemTarget, enabled: boolean) => Promise<void>;
  assignNewsroomStoryChannel: (target: NewsroomItemTarget, channel: ChannelId) => Promise<void>;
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

export type ProtocolLoggingLevel = LoggingLevel;
export interface MosItemPreference {
  loop: boolean;
  autoCueHold?: boolean;
  assignedChannel: ChannelId | null;
}
export type MosItemState = Record<string, Record<string, MosItemPreference>>;
export interface MosRundownItem {
  itemID: string;
  itemSlug: string;
  objID: string;
  objSlug: string;
  mosID: string;
  raw: unknown;
}
export type MosObjectAirStatus = "READY" | "NOTREADY";
export type MosObjectChangeStatus = "NEW" | "UPDATED" | "DELETED";
export interface MosObjectRecord {
  objID: string;
  objSlug: string;
  objType: "VIDEO";
  objTB: number;
  objRev: number;
  objDur: number;
  objAir: MosObjectAirStatus;
  status: MosObjectChangeStatus;
  createdBy: string;
  created: string;
  changedBy: string;
  changed: string;
  deleted: boolean;
}
export type MosObjectCatalog = Record<string, MosObjectRecord>;
export type MosObjectAction = "CREATE" | "UPDATE" | "DELETE";
export interface MosOperationReceipt {
  requestKey: string;
  payloadHash: string;
  action: MosObjectAction;
  accepted: boolean;
  description: string;
  objID: string;
  createdAt: string;
  expiresAt: string;
}
export interface MosMediaState {
  schemaVersion: 2;
  objects: MosObjectCatalog;
  receipts: Record<string, MosOperationReceipt>;
}
export interface MosInventorySnapshot {
  loading: boolean;
  complete: boolean;
  clips: InventoryClip[];
  frameRate: number;
}
export interface MosActiveRundown {
  roID: string;
  roSlug: string;
  stories: MosRundownStory[];
}
export interface NewsroomItemTarget {
  runtimeID: string;
  storyID: string;
  itemID: string;
  objID: string;
}
