export type ChannelId = "A" | "B" | "C" | "D";

export type ConnectionState = "disconnected" | "connecting" | "connected" | "error";

export type CuePlayState = "idle" | "cued" | "playing";

export type LoggingLevel = "off" | "normal" | "debug";
export type ProtocolLoggingLevel = LoggingLevel;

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
  showSkippedStories: boolean;
  idChangePollMs: number;
  inventoryFullRefreshMs: number;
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
  assignedChannel: ChannelId | null;
  state: CuePlayState;
}

export interface PlayerState {
  channel: ChannelId;
  ampChannel: string;
  connection: ConnectionState;
  currentClip: string;
  loadedPath: string;
  loop: boolean;
  commandedLoop: boolean;
  reportedLoop: boolean | null;
  loopSource: "commanded" | "reported" | "unknown";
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

export interface MosItemPreference {
  loop: boolean;
  assignedChannel: ChannelId | null;
}

export type MosItemState = Record<string, Record<string, MosItemPreference>>;

export interface StatusMessage {
  level: "info" | "warn" | "error";
  text: string;
  at: string;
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
  assignedChannel: ChannelId | null;
  state: CuePlayState;
  validationWarning?: string;
}

export interface NewsroomItemTarget {
  runtimeID: string;
  storyID: string;
  itemID: string;
  objID: string;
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

export type RepeatMode = 0 | 1 | 2 | 3 | 4;

export interface OpenGearStatus {
  state: ConnectionState;
  ready: boolean;
  endpoint: string;
  lastInventoryAt: string | null;
}

export interface AppSnapshot {
  appVersion: string;
  settings: AppSettings;
  state: PersistedState;
  inventory: {
    folders: InventoryFolder[];
    clips: InventoryClip[];
    selectedFolder: string;
    loading: boolean;
    source?: "none" | "amp" | "opengear";
    stale?: boolean;
  };
  openGear?: OpenGearStatus;
  players: Record<ChannelId, PlayerState>;
  tally: TallyRuntimeState;
  mos: MosStatus;
  newsroom: NewsroomRuntimeSnapshot;
  status: StatusMessage;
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
  saveSettings: (settings: AppSettings) => Promise<AppSnapshot>;
  connect: () => Promise<AppSnapshot>;
  disconnect: () => Promise<AppSnapshot>;
  connectMos: () => Promise<AppSnapshot>;
  disconnectMos: () => Promise<AppSnapshot>;
  requestMosRundowns: () => Promise<AppSnapshot>;
  loadMosRundown: (roID: string) => Promise<AppSnapshot>;
  removeOfflineMosRundown: (roID: string) => Promise<AppSnapshot>;
  selectNewsroomStory: (target: NewsroomItemTarget) => Promise<AppSnapshot>;
  cueNewsroomStory: (target: NewsroomItemTarget) => Promise<AppSnapshot>;
  playNewsroomStory: (target: NewsroomItemTarget) => Promise<AppSnapshot>;
  setNewsroomStoryLoop: (target: NewsroomItemTarget, enabled: boolean) => Promise<AppSnapshot>;
  assignNewsroomStoryChannel: (target: NewsroomItemTarget, channel: ChannelId) => Promise<AppSnapshot>;
  refreshInventory: () => Promise<AppSnapshot>;
  setInventoryFolder: (folder: string) => Promise<AppSnapshot>;
  saveState: (state: PersistedState) => Promise<AppSnapshot>;
  cueItem: (itemId: string) => Promise<AppSnapshot>;
  playItem: (itemId: string) => Promise<AppSnapshot>;
  playChannel: (channel: ChannelId) => Promise<AppSnapshot>;
  pauseChannel: (channel: ChannelId) => Promise<AppSnapshot>;
  ejectChannel: (channel: ChannelId) => Promise<AppSnapshot>;
  setLoop: (itemId: string, enabled: boolean) => Promise<AppSnapshot>;
  setChannelLoop: (channel: ChannelId, enabled: boolean) => Promise<AppSnapshot>;
  notify: (text: string) => Promise<AppSnapshot>;
  clearTallyMessages: () => Promise<AppSnapshot>;
  openLogsFolder: () => Promise<string>;
  onSnapshot: (callback: (snapshot: AppSnapshot) => void) => () => void;
  onMenuAction: (callback: (action: "settings") => void) => () => void;
}
