import Store from "electron-store";
import type { AppSettings, PersistedState, MosMediaState, MosObjectCatalog, MosItemState } from "../shared/types.js";

import { isChannelId } from "../shared/channels.js";
import { DEFAULT_OPERATOR, operatorSettings, shortcutSettings } from "../shared/operator.js";

export const defaultSettings: AppSettings = {
  operator: DEFAULT_OPERATOR,
  triaIp: "192.168.10.42",
  port: 3811,
  workingFolder: "IMPORTS",
  showSkippedStories: false,
  transportPollMs: 500,
  frameRate: 25,
  shortClipThresholdSeconds: 10,
  tallyEnabled: true,
  tallyPort: 8900,
  tallyChannelIds: {
    A: 6,
    B: 7,
    C: 8,
    D: 9
  },
  onAirGuardEnabled: true,
  loggingLevel: "normal",
  ampLoggingLevel: "normal",
  mosLoggingLevel: "normal",
  mos: {
    enabled: true,
    mosID: "ABSMOS",
    ncsID: "OCTOPUS",
    octopusIp: "192.168.10.13",
    localHost: "192.168.10.154",
    mediaPort: 10640,
    rundownPort: 10641,
    reconnectMs: 5000,
    replyToHeartbeats: true
  },
  shortcuts: {
    play: "Space",
    cue: "Enter",
    loop: "KeyL",
    assignA: "Digit1",
    assignB: "Digit2",
    assignC: "Digit3",
    assignD: "Digit4",
    channelPlayA: "F1",
    channelPlayB: "F2",
    channelPlayC: "F3",
    channelPlayD: "F4",
    autoOff: "KeyO"
  }
};

export const defaultState: PersistedState = {
  playlist: [],
  selectedItemId: null,
  selectedFolder: ""
};

interface StoreShape {
  settings: AppSettings;
  state: PersistedState;
  mosMediaState?: MosMediaState;
  mosObjectCatalog?: MosObjectCatalog;
  mosItemState?: MosItemState;
  newsroomOperatorState?: unknown;
  retiredOctopusWorkflow?: RetiredOctopusRecord[];
}

interface RetiredOctopusRecord {
  archivedAt: string;
  settings?: Record<string, unknown>;
  newsroomOperatorState?: unknown;
}

export class AppStorage {
  private lastStateText = "";
  private pendingState: PersistedState | null = null;
  private stateTimer: NodeJS.Timeout | null = null;
  private store = new Store<StoreShape>({
    name: "tria-controller",
    defaults: {
      settings: defaultSettings,
      state: defaultState
    }
  });

  constructor() {
    const stored = this.store.get("settings") as unknown as Record<string, unknown>;
    const hasEmptyFilter = Object.prototype.hasOwnProperty.call(stored, "showEmptyStories");
    const hasOperatorState = this.store.has("newsroomOperatorState");
    if (!hasEmptyFilter && !hasOperatorState) return;

    const record: RetiredOctopusRecord = {
      archivedAt: new Date().toISOString(),
      ...(hasEmptyFilter ? { settings: { showEmptyStories: stored.showEmptyStories } } : {}),
      ...(hasOperatorState ? { newsroomOperatorState: this.store.get("newsroomOperatorState") } : {})
    };
    // Persist the original retired fields before removing anything. Failure leaves them active on disk.
    const previous = this.store.get("retiredOctopusWorkflow");
    this.store.set("retiredOctopusWorkflow", [...(Array.isArray(previous) ? previous : []), record]);
    if (hasEmptyFilter) {
      const next = { ...stored };
      delete next.showEmptyStories;
      this.store.set("settings", next as unknown as AppSettings);
    }
    if (hasOperatorState) this.store.delete("newsroomOperatorState");
  }

  getMosItemState(): MosItemState {
    return migrateMosItemRuntimeIDs(sanitizeMosItemState(this.store.get("mosItemState")));
  }
  saveMosItemState(state: MosItemState): MosItemState {
    const next = sanitizeMosItemState(state);
    this.store.set("mosItemState", next);
    return next;
  }
  getMosMediaState(): MosMediaState {
    const current = sanitizeMosMediaState(this.store.get("mosMediaState"));
    if (!this.store.has("mosMediaState")) current.objects = sanitizeMosObjectCatalog(this.store.get("mosObjectCatalog"));
    return current;
  }
  saveMosMediaState(state: MosMediaState): MosMediaState {
    const next = sanitizeMosMediaState(state);
    this.store.set("mosMediaState", next);
    return next;
  }
  getSettings(): AppSettings {
    const storedSettings = currentSettings(this.store.get("settings"));
    const storedTallyIds = storedSettings.tallyChannelIds;
    const tallyChannelIds =
      storedTallyIds?.A === 1 && storedTallyIds.B === 2 && storedTallyIds.C === 3 && storedTallyIds.D === 4
        ? defaultSettings.tallyChannelIds
        : {
            ...defaultSettings.tallyChannelIds,
            ...storedTallyIds
          };

    return {
      ...defaultSettings,
      ...storedSettings,
      operator: operatorSettings(storedSettings.operator),
      shortcuts: shortcutSettings(storedSettings.shortcuts ?? {}, defaultSettings.shortcuts),
      mos: {
        ...defaultSettings.mos,
        ...storedSettings.mos,
        enabled: true
      },
      ampLoggingLevel: storedSettings.ampLoggingLevel ?? storedSettings.loggingLevel ?? "normal",
      mosLoggingLevel: storedSettings.mosLoggingLevel ?? storedSettings.loggingLevel ?? "normal",
      tallyChannelIds
    };
  }

  saveSettings(settings: AppSettings): AppSettings {
    settings = currentSettings(settings);
    const tallyPort = Number(settings.tallyPort);
    const mediaPort = Number(settings.mos?.mediaPort);
    const rundownPort = Number(settings.mos?.rundownPort);
    const reconnectMs = Number(settings.mos?.reconnectMs);
    const next: AppSettings = {
      ...defaultSettings,
      ...settings,
      port: Number(settings.port) || defaultSettings.port,
      showSkippedStories: settings.showSkippedStories === true,
      transportPollMs: Math.max(250, Number(settings.transportPollMs) || defaultSettings.transportPollMs),
      frameRate: Math.max(1, Number(settings.frameRate) || defaultSettings.frameRate),
      shortClipThresholdSeconds: Math.max(0, Number(settings.shortClipThresholdSeconds) || 0),
      tallyEnabled: settings.tallyEnabled !== false,
      tallyPort: tallyPort > 0 ? tallyPort : defaultSettings.tallyPort,
      onAirGuardEnabled: settings.onAirGuardEnabled !== false,
      loggingLevel: settings.loggingLevel === "off" || settings.loggingLevel === "debug" ? settings.loggingLevel : "normal",
      ampLoggingLevel: settings.ampLoggingLevel ?? settings.loggingLevel,
      mosLoggingLevel: settings.mosLoggingLevel ?? settings.loggingLevel,
      operator: operatorSettings(settings.operator),
      shortcuts: shortcutSettings(settings.shortcuts ?? {}, defaultSettings.shortcuts),
      mos: {
        ...defaultSettings.mos,
        ...settings.mos,
        enabled: true,
        mosID: settings.mos?.mosID?.trim() || defaultSettings.mos.mosID,
        ncsID: settings.mos?.ncsID?.trim() || defaultSettings.mos.ncsID,
        octopusIp: settings.mos?.octopusIp?.trim() || defaultSettings.mos.octopusIp,
        localHost: settings.mos?.localHost?.trim() || defaultSettings.mos.localHost,
        mediaPort: mediaPort > 0 ? mediaPort : defaultSettings.mos.mediaPort,
        rundownPort: rundownPort > 0 ? rundownPort : defaultSettings.mos.rundownPort,
        reconnectMs: Math.max(1000, reconnectMs || defaultSettings.mos.reconnectMs),
        replyToHeartbeats: settings.mos?.replyToHeartbeats !== false
      },
      tallyChannelIds: {
        A: Math.max(0, Number(settings.tallyChannelIds?.A) || defaultSettings.tallyChannelIds.A),
        B: Math.max(0, Number(settings.tallyChannelIds?.B) || defaultSettings.tallyChannelIds.B),
        C: Math.max(0, Number(settings.tallyChannelIds?.C) || defaultSettings.tallyChannelIds.C),
        D: Math.max(0, Number(settings.tallyChannelIds?.D) || defaultSettings.tallyChannelIds.D)
      }
    };
    this.store.set("settings", next);
    return next;
  }

  getState(): PersistedState {
    if (this.pendingState) return this.pendingState;
    return {
      ...defaultState,
      ...this.store.get("state")
    };
  }

  saveState(state: PersistedState): PersistedState {
    const text = JSON.stringify(state);
    if (text !== this.lastStateText) {
      this.pendingState = state;
      if (this.stateTimer) clearTimeout(this.stateTimer);
      this.stateTimer = setTimeout(() => this.flush(), 150);
      this.lastStateText = text;
    }
    return state;
  }

  flush(): void {
    if (this.stateTimer) clearTimeout(this.stateTimer);
    this.stateTimer = null;
    if (this.pendingState) {
      this.store.set("state", this.pendingState);
      this.pendingState = null;
    }
  }
}

/** Only supported settings cross the storage boundary; retired polling values are ignored. */
function currentSettings(settings: AppSettings): AppSettings {
  return Object.fromEntries(
    Object.keys(defaultSettings)
      .filter((key) => key in settings)
      .map((key) => [key, settings[key as keyof AppSettings]])
  ) as unknown as AppSettings;
}

export function sanitizeMosMediaState(value: unknown): MosMediaState {
  const record = value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  const rawReceipts =
    record.receipts && typeof record.receipts === "object" && !Array.isArray(record.receipts)
      ? (record.receipts as Record<string, unknown>)
      : {};
  const receipts: MosMediaState["receipts"] = {};
  for (const [key, rawReceipt] of Object.entries(rawReceipts)) {
    if (!rawReceipt || typeof rawReceipt !== "object" || Array.isArray(rawReceipt)) {
      continue;
    }
    const receipt = rawReceipt as Partial<MosMediaState["receipts"][string]>;
    const requestKey = String(receipt.requestKey ?? key).trim();
    const payloadHash = String(receipt.payloadHash ?? "").trim();
    const action = receipt.action === "UPDATE" || receipt.action === "DELETE" ? receipt.action : "CREATE";
    const createdAt = String(receipt.createdAt ?? "").trim();
    const expiresAt = String(receipt.expiresAt ?? "").trim();
    if (!requestKey || !payloadHash || !createdAt || !expiresAt) {
      continue;
    }
    receipts[requestKey] = {
      requestKey,
      payloadHash,
      action,
      accepted: receipt.accepted === true,
      description: String(receipt.description ?? ""),
      objID: String(receipt.objID ?? ""),
      createdAt,
      expiresAt
    };
  }
  return {
    schemaVersion: 2,
    objects: sanitizeMosObjectCatalog(record.objects),
    receipts
  };
}
export function sanitizeMosObjectCatalog(value: unknown): MosObjectCatalog {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return {};
  }
  const catalog: MosObjectCatalog = {};
  for (const [key, raw] of Object.entries(value)) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      continue;
    }
    const object = raw as Partial<MosObjectCatalog[string]>;
    const objID = String(object.objID ?? key).trim();
    const objSlug = String(object.objSlug ?? "").trim();
    if (!objID || !objSlug) {
      continue;
    }
    const created = String(object.created ?? new Date(0).toISOString());
    const changed = String(object.changed ?? created);
    catalog[objID] = {
      objID,
      objSlug,
      objType: "VIDEO",
      objTB: Math.max(1, Number(object.objTB) || 50),
      objRev: Math.max(1, Number(object.objRev) || 1),
      objDur: Math.max(0, Math.round(Number(object.objDur) || 0)),
      objAir: object.objAir === "READY" ? "READY" : "NOTREADY",
      status: object.status === "DELETED" ? "DELETED" : object.status === "NEW" ? "NEW" : "UPDATED",
      createdBy: String(object.createdBy ?? ""),
      created,
      changedBy: String(object.changedBy ?? object.createdBy ?? ""),
      changed,
      deleted: object.deleted === true
    };
  }
  return catalog;
}
export function sanitizeMosItemState(value: unknown): MosItemState {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return {};
  }

  const next: MosItemState = {};
  for (const [rawRoID, rawStories] of Object.entries(value)) {
    const roID = rawRoID.trim();
    if (!roID || !rawStories || typeof rawStories !== "object" || Array.isArray(rawStories)) {
      continue;
    }

    const items: MosItemState[string] = {};
    for (const [rawRuntimeID, rawPreference] of Object.entries(rawStories)) {
      const runtimeID = rawRuntimeID.trim();
      if (!runtimeID.startsWith("mos-object:") || !rawPreference || typeof rawPreference !== "object" || Array.isArray(rawPreference)) {
        continue;
      }

      const preference = rawPreference as { loop?: unknown; autoCueHold?: unknown; assignedChannel?: unknown };
      const loop = preference.loop === true;
      const assignedChannel = isChannelId(preference.assignedChannel) ? preference.assignedChannel : null;
      if (loop || assignedChannel || preference.autoCueHold === true) {
        items[runtimeID] = { loop, assignedChannel, ...(preference.autoCueHold === true ? { autoCueHold: true } : {}) };
      }
    }

    if (Object.keys(items).length > 0) {
      next[roID] = items;
    }
  }
  return next;
}
export function migrateMosItemRuntimeIDs(value: MosItemState): MosItemState {
  const migrated: MosItemState = {};
  for (const [roID, items] of Object.entries(value)) {
    for (const [runtimeID, preference] of Object.entries(items)) {
      let nextRuntimeID = runtimeID;
      if (runtimeID.startsWith("mos-object:")) {
        try {
          const identity = JSON.parse(runtimeID.slice("mos-object:".length)) as unknown;
          if (Array.isArray(identity) && identity.length === 3) {
            nextRuntimeID = `mos-object:${JSON.stringify([roID, ...identity])}`;
          }
        } catch {
          continue;
        }
      }
      migrated[roID] ??= {};
      migrated[roID][nextRuntimeID] = preference;
    }
  }
  return migrated;
}
