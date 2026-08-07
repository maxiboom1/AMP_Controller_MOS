import Store from "electron-store";
import type { AppSettings, MosItemState, MosMediaState, MosObjectCatalog, PersistedState } from "../shared/types.js";
import { isChannelId } from "../shared/channels.js";

export const defaultSettings: AppSettings = {
  triaIp: "192.168.10.42",
  port: 3811,
  workingFolder: "IMPORTS",
  showSkippedStories: false,
  idChangePollMs: 6000,
  inventoryFullRefreshMs: 30000,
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
    assignD: "Digit4"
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
  mosItemState: MosItemState;
  newsroomOperatorState?: unknown;
  mosMediaState: MosMediaState;
  mosObjectCatalog?: MosObjectCatalog;
}

export const defaultMosMediaState: MosMediaState = {
  schemaVersion: 2,
  objects: {},
  receipts: {}
};

export class AppStorage {
  private store: Store<StoreShape>;

  constructor() {
    this.store = new Store<StoreShape>({
      name: "tria-controller",
      defaults: {
        settings: defaultSettings,
        state: defaultState,
        mosItemState: {},
        mosMediaState: defaultMosMediaState
      }
    });
    this.migrateMosMediaState();
    this.migrateMosItemState();
    this.store.set("settings", this.getSettings());
  }

  getSettings(): AppSettings {
    const rawSettings = this.store.get("settings") as AppSettings & {
      newsroomMappingMode?: unknown;
      showEmptyStories?: unknown;
    };
    const { newsroomMappingMode: _legacyMode, showEmptyStories: _legacyEmpty, ...storedSettings } = rawSettings;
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
      shortcuts: {
        ...defaultSettings.shortcuts,
        ...storedSettings.shortcuts
      },
      mos: {
        ...defaultSettings.mos,
        ...storedSettings.mos,
        enabled: true
      },
      tallyChannelIds
    };
  }

  saveSettings(settings: AppSettings): AppSettings {
    const tallyPort = Number(settings.tallyPort);
    const mediaPort = Number(settings.mos?.mediaPort);
    const rundownPort = Number(settings.mos?.rundownPort);
    const reconnectMs = Number(settings.mos?.reconnectMs);
    const next: AppSettings = {
      ...defaultSettings,
      ...settings,
      port: Number(settings.port) || defaultSettings.port,
      showSkippedStories: settings.showSkippedStories === true,
      idChangePollMs: Math.max(1000, Number(settings.idChangePollMs) || defaultSettings.idChangePollMs),
      inventoryFullRefreshMs: Math.max(5000, Number(settings.inventoryFullRefreshMs) || defaultSettings.inventoryFullRefreshMs),
      transportPollMs: Math.max(250, Number(settings.transportPollMs) || defaultSettings.transportPollMs),
      frameRate: Math.max(1, Number(settings.frameRate) || defaultSettings.frameRate),
      shortClipThresholdSeconds: Math.max(0, Number(settings.shortClipThresholdSeconds) || 0),
      tallyEnabled: settings.tallyEnabled !== false,
      tallyPort: tallyPort > 0 ? tallyPort : defaultSettings.tallyPort,
      onAirGuardEnabled: settings.onAirGuardEnabled !== false,
      loggingLevel: settings.loggingLevel === "off" || settings.loggingLevel === "debug" ? settings.loggingLevel : "normal",
      ampLoggingLevel: protocolLoggingLevel(settings.ampLoggingLevel, settings.loggingLevel),
      mosLoggingLevel: protocolLoggingLevel(settings.mosLoggingLevel, settings.loggingLevel),
      shortcuts: {
        ...defaultSettings.shortcuts,
        ...settings.shortcuts
      },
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
    return {
      ...defaultState,
      ...this.store.get("state")
    };
  }

  saveState(state: PersistedState): PersistedState {
    this.store.set("state", state);
    return state;
  }

  getMosItemState(): MosItemState {
    return sanitizeMosItemState(this.store.get("mosItemState"));
  }

  saveMosItemState(state: MosItemState): MosItemState {
    const next = sanitizeMosItemState(state);
    this.store.set("mosItemState", next);
    return next;
  }

  getMosMediaState(): MosMediaState {
    return sanitizeMosMediaState(this.store.get("mosMediaState"));
  }

  saveMosMediaState(state: MosMediaState): MosMediaState {
    const next = sanitizeMosMediaState(state);
    this.store.set("mosMediaState", next);
    return next;
  }

  private migrateMosMediaState(): void {
    const current = sanitizeMosMediaState(this.store.get("mosMediaState"));
    const legacy = sanitizeMosObjectCatalog(this.store.get("mosObjectCatalog"));
    const next: MosMediaState = {
      schemaVersion: 2,
      objects: Object.keys(current.objects).length > 0 ? current.objects : legacy,
      receipts: current.receipts
    };
    this.store.set("mosMediaState", next);
    if (this.store.has("mosObjectCatalog")) {
      this.store.delete("mosObjectCatalog");
    }
  }

  private migrateMosItemState(): void {
    const current = sanitizeMosItemState(this.store.get("mosItemState"));
    const migrated = migrateLegacyObjectItemState(this.store.get("newsroomOperatorState"));
    const merged: MosItemState = { ...migrated };
    for (const [roID, items] of Object.entries(current)) {
      merged[roID] = { ...(merged[roID] ?? {}), ...items };
    }
    this.store.set("mosItemState", migrateMosItemRuntimeIDs(merged));
    if (this.store.has("newsroomOperatorState")) {
      this.store.delete("newsroomOperatorState");
    }
  }
}

function protocolLoggingLevel(value: unknown, legacyValue: unknown): AppSettings["ampLoggingLevel"] {
  if (value === "off" || value === "normal" || value === "debug") {
    return value;
  }
  return legacyValue === "debug" ? "debug" : "normal";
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

      const preference = rawPreference as { loop?: unknown; assignedChannel?: unknown };
      const loop = preference.loop === true;
      const assignedChannel = isChannelId(preference.assignedChannel) ? preference.assignedChannel : null;
      if (loop || assignedChannel) {
        items[runtimeID] = { loop, assignedChannel };
      }
    }

    if (Object.keys(items).length > 0) {
      next[roID] = items;
    }
  }
  return next;
}

export function migrateLegacyObjectItemState(value: unknown): MosItemState {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return {};
  }
  const migrated: MosItemState = {};
  for (const [rawRoID, rawItems] of Object.entries(value)) {
    const roID = rawRoID.trim();
    if (!roID || !rawItems || typeof rawItems !== "object" || Array.isArray(rawItems)) {
      continue;
    }
    for (const [rawRuntimeID, rawPreference] of Object.entries(rawItems)) {
      const runtimeID = rawRuntimeID.trim();
      if (!runtimeID.startsWith("mos-object:") || !rawPreference || typeof rawPreference !== "object" || Array.isArray(rawPreference)) {
        continue;
      }
      const preference = rawPreference as { loop?: unknown; operatorChannel?: unknown };
      const loop = preference.loop === true;
      const assignedChannel = isChannelId(preference.operatorChannel) ? preference.operatorChannel : null;
      if (loop || assignedChannel) {
        migrated[roID] ??= {};
        migrated[roID][runtimeID] = { loop, assignedChannel };
      }
    }
  }
  return migrated;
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
