import { randomUUID } from "node:crypto";
import type { MosMediaState, MosObjectAirStatus, MosObjectRecord, MosOperationReceipt } from "../../shared/types.js";

export interface MosMediaStatePersistence {
  load: () => MosMediaState;
  save: (state: MosMediaState) => MosMediaState;
}

export interface InitialMediaState {
  objAir: MosObjectAirStatus;
  objDur: number;
}

export interface MosObjectRecoveryInput {
  objID: string;
  objSlug: string;
  objTB?: unknown;
  objRev?: unknown;
  created?: unknown;
  changed?: unknown;
  createdBy?: unknown;
  changedBy?: unknown;
}

export interface MosObjectRecoveryResult {
  added: MosObjectRecord[];
  skipped: Array<{ objID: string; reason: string }>;
}

export class MosObjectCatalogService {
  private state: MosMediaState;

  constructor(private persistence?: MosMediaStatePersistence) {
    const loaded = persistence?.load();
    this.state =
      loaded && "objects" in loaded
        ? {
            schemaVersion: 2,
            objects: { ...loaded.objects },
            receipts: { ...loaded.receipts }
          }
        : { schemaVersion: 2, objects: {}, receipts: {} };
    this.pruneExpiredReceipts();
  }

  active(): MosObjectRecord[] {
    return Object.values(this.state.objects).filter((object) => !object.deleted);
  }

  all(): MosObjectRecord[] {
    return Object.values(this.state.objects);
  }

  get(objID: string): MosObjectRecord | null {
    return Object.hasOwn(this.state.objects, objID) ? this.state.objects[objID] : null;
  }

  getReceipt(requestKey: string): MosOperationReceipt | null {
    return this.state.receipts[requestKey] ?? null;
  }

  /** Recover references to existing NCS objects without creating new identities or receipts. */
  recoverMissing(inputs: MosObjectRecoveryInput[]): MosObjectRecoveryResult {
    const candidates = new Map<string, MosObjectRecoveryInput>();
    const conflicts = new Set<string>();
    const skipped: MosObjectRecoveryResult["skipped"] = [];
    const deleted = new Set(
      Object.values(this.state.receipts)
        .filter((receipt) => receipt.accepted && receipt.action === "DELETE" && Date.parse(receipt.expiresAt) > Date.now())
        .map((receipt) => receipt.objID)
    );
    for (const input of inputs) {
      const objID = typeof input.objID === "string" ? input.objID.trim() : "";
      if (!objID || this.get(objID)) continue;
      if (deleted.has(objID)) {
        skipped.push({ objID, reason: "Previously deleted object" });
        continue;
      }
      const objSlug = typeof input.objSlug === "string" ? input.objSlug.trim() : "";
      if (!objSlug || ["__proto__", "constructor", "prototype"].includes(objID)) {
        skipped.push({ objID, reason: "Invalid object identity or empty clip name" });
        continue;
      }
      const previous = candidates.get(objID);
      if (previous && normalizeClipID(previous.objSlug) !== normalizeClipID(objSlug)) conflicts.add(objID);
      candidates.set(objID, { ...previous, ...input, objID, objSlug });
    }
    const now = new Date().toISOString();
    const timestamp = (value: unknown) => (typeof value === "string" && Number.isFinite(Date.parse(value)) ? value : now);
    const author = (value: unknown) => (typeof value === "string" ? value : "");
    const added: MosObjectRecord[] = [];
    for (const input of candidates.values()) {
      if (conflicts.has(input.objID)) {
        skipped.push({ objID: input.objID, reason: "Conflicting clip names for the same object ID" });
        continue;
      }
      const numeric = (value: unknown) => (typeof value === "number" || (typeof value === "string" && value.trim()) ? Number(value) : NaN);
      const timebase = numeric(input.objTB);
      const revision = numeric(input.objRev);
      added.push({
        objID: input.objID,
        objSlug: input.objSlug,
        objType: "VIDEO",
        objTB: Number.isFinite(timebase) && timebase > 0 ? timebase : 50,
        objRev: Number.isSafeInteger(revision) && revision > 0 ? revision : 1,
        objDur: 0,
        objAir: "NOTREADY",
        status: "UPDATED",
        created: timestamp(input.created),
        changed: timestamp(input.changed),
        createdBy: author(input.createdBy),
        changedBy: author(input.changedBy),
        deleted: false
      });
    }
    if (added.length)
      this.commit(undefined, { ...this.state.objects, ...Object.fromEntries(added.map((object) => [object.objID, object])) });
    return { added, skipped };
  }

  create(
    objSlug: string,
    createdBy: string,
    objTB = 50,
    media: InitialMediaState = { objAir: "NOTREADY", objDur: 0 },
    receipt?: MosOperationReceipt
  ): MosObjectRecord {
    const slug = objSlug.trim();
    if (!slug) {
      throw new Error("Clip ID is required");
    }
    this.assertUniqueSlug(slug);
    const now = new Date().toISOString();
    const object: MosObjectRecord = {
      objID: receipt?.objID || `ABSMOS-${randomUUID()}`,
      objSlug: slug,
      objType: "VIDEO",
      objTB,
      objRev: 1,
      objDur: Math.max(0, Math.round(media.objDur)),
      objAir: media.objAir,
      status: "NEW",
      createdBy,
      created: now,
      changedBy: createdBy,
      changed: now,
      deleted: false
    };
    this.commit(receipt, { ...this.state.objects, [object.objID]: object });
    return object;
  }

  update(objID: string, objSlug: string, changedBy: string, media?: InitialMediaState, receipt?: MosOperationReceipt): MosObjectRecord {
    const current = this.requireActive(objID);
    const slug = objSlug.trim();
    if (!slug) {
      throw new Error("Clip ID is required");
    }
    const slugChanged = normalizeClipID(current.objSlug) !== normalizeClipID(slug);
    if (slugChanged) this.assertUniqueSlug(slug, objID);
    const next: MosObjectRecord = {
      ...current,
      objSlug: slug,
      objRev: current.objRev + 1,
      objDur: slugChanged ? Math.max(0, Math.round(media?.objDur ?? 0)) : current.objDur,
      objAir: slugChanged ? (media?.objAir ?? "NOTREADY") : current.objAir,
      status: "UPDATED",
      changedBy,
      changed: new Date().toISOString()
    };
    this.commit(receipt, { ...this.state.objects, [objID]: next });
    return next;
  }

  setMediaState(objID: string, objAir: MosObjectAirStatus, objDur: number): MosObjectRecord | null {
    const current = this.get(objID);
    if (!current || current.deleted) {
      return null;
    }
    const duration = Math.max(0, Math.round(objDur));
    if (current.objAir === objAir && current.objDur === duration) {
      return null;
    }
    const next: MosObjectRecord = {
      ...current,
      objAir,
      objDur: duration,
      objRev: current.objRev + 1,
      status: "UPDATED",
      changed: new Date().toISOString()
    };
    this.commit(undefined, { ...this.state.objects, [objID]: next });
    return next;
  }

  delete(objID: string, changedBy: string, receipt?: MosOperationReceipt): MosObjectRecord {
    const current = this.requireActive(objID);
    const next: MosObjectRecord = {
      ...current,
      objRev: current.objRev + 1,
      objAir: "NOTREADY",
      objDur: 0,
      status: "DELETED",
      changedBy,
      changed: new Date().toISOString(),
      deleted: true
    };
    this.commit(receipt, { ...this.state.objects, [objID]: next });
    return next;
  }

  recordReceipt(receipt: MosOperationReceipt): void {
    this.commit(receipt);
  }

  compactDeleted(objID: string): boolean {
    const object = this.state.objects[objID];
    if (!object?.deleted) {
      return false;
    }
    const objects = { ...this.state.objects };
    delete objects[objID];
    this.commit(undefined, objects);
    return true;
  }

  private requireActive(objID: string): MosObjectRecord {
    const object = this.state.objects[objID];
    if (!object || object.deleted) {
      throw new Error(`MOS object not found: ${objID}`);
    }
    return object;
  }

  private assertUniqueSlug(objSlug: string, exceptObjID?: string): void {
    const normalized = normalizeClipID(objSlug);
    const duplicate = this.active().find((object) => object.objID !== exceptObjID && normalizeClipID(object.objSlug) === normalized);
    if (duplicate) {
      throw new Error(`Clip ID already exists: ${objSlug}`);
    }
  }

  private pruneExpiredReceipts(now = Date.now()): void {
    const receipts = Object.fromEntries(
      Object.entries(this.state.receipts).filter(([, receipt]) => {
        const expires = Date.parse(receipt.expiresAt);
        return Number.isFinite(expires) && expires > now;
      })
    );
    if (Object.keys(receipts).length !== Object.keys(this.state.receipts).length) {
      this.commit(undefined, this.state.objects, receipts);
    }
  }

  private commit(receipt?: MosOperationReceipt, objects = this.state.objects, receipts = this.state.receipts): void {
    const next: MosMediaState = {
      schemaVersion: 2,
      objects: { ...objects },
      receipts: { ...receipts, ...(receipt ? { [receipt.requestKey]: receipt } : {}) }
    };
    // Publish neither the object nor its receipt in memory until durable save succeeds.
    this.state = this.persistence?.save(next) ?? next;
  }
}

export function normalizeClipID(value: string): string {
  return value
    .trim()
    .replace(/\\/g, "/")
    .replace(/^\/+|\/+$/g, "")
    .toLocaleUpperCase("en-US");
}
