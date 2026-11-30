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
    return this.state.objects[objID] ?? null;
  }

  getReceipt(requestKey: string): MosOperationReceipt | null {
    return this.state.receipts[requestKey] ?? null;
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
    this.assertUniqueSlug(slug, objID);
    const slugChanged = normalizeClipID(current.objSlug) !== normalizeClipID(slug);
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
