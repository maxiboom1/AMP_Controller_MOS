import { randomUUID } from "node:crypto";
import type { MosObjectCatalog, MosObjectRecord } from "../../shared/types.js";

export interface MosObjectCatalogPersistence {
  load: () => MosObjectCatalog;
  save: (catalog: MosObjectCatalog) => MosObjectCatalog;
}

export class MosObjectCatalogService {
  private catalog: MosObjectCatalog;

  constructor(private persistence?: MosObjectCatalogPersistence) {
    this.catalog = persistence?.load() ?? {};
  }

  active(): MosObjectRecord[] {
    return Object.values(this.catalog).filter((object) => !object.deleted);
  }

  all(): MosObjectRecord[] {
    return Object.values(this.catalog);
  }

  get(objID: string): MosObjectRecord | null {
    return this.catalog[objID] ?? null;
  }

  create(objSlug: string, createdBy: string, objTB = 50): MosObjectRecord {
    const slug = objSlug.trim();
    if (!slug) {
      throw new Error("Clip ID is required");
    }
    this.assertUniqueSlug(slug);
    const now = new Date().toISOString();
    const object: MosObjectRecord = {
      objID: `ABSMOS-${randomUUID()}`,
      objSlug: slug,
      objType: "VIDEO",
      objTB,
      objRev: 1,
      objDur: 0,
      objAir: "NOTREADY",
      status: "NEW",
      createdBy,
      created: now,
      changedBy: createdBy,
      changed: now,
      deleted: false
    };
    this.catalog[object.objID] = object;
    this.persist();
    return object;
  }

  update(objID: string, objSlug: string, changedBy: string): MosObjectRecord {
    const current = this.requireActive(objID);
    const slug = objSlug.trim();
    if (!slug) {
      throw new Error("Clip ID is required");
    }
    this.assertUniqueSlug(slug, objID);
    const next: MosObjectRecord = {
      ...current,
      objSlug: slug,
      objRev: current.objRev + 1,
      objDur: normalizeClipID(current.objSlug) === normalizeClipID(slug) ? current.objDur : 0,
      objAir: normalizeClipID(current.objSlug) === normalizeClipID(slug) ? current.objAir : "NOTREADY",
      status: "UPDATED",
      changedBy,
      changed: new Date().toISOString()
    };
    this.catalog[objID] = next;
    this.persist();
    return next;
  }

  setMediaState(objID: string, objAir: "READY" | "NOTREADY", objDur: number): MosObjectRecord | null {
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
    this.catalog[objID] = next;
    this.persist();
    return next;
  }

  delete(objID: string, changedBy: string): MosObjectRecord {
    const current = this.requireActive(objID);
    const next: MosObjectRecord = {
      ...current,
      objRev: current.objRev + 1,
      objAir: "NOTREADY",
      status: "DELETED",
      changedBy,
      changed: new Date().toISOString(),
      deleted: true
    };
    this.catalog[objID] = next;
    this.persist();
    return next;
  }

  private requireActive(objID: string): MosObjectRecord {
    const object = this.catalog[objID];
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

  private persist(): void {
    this.catalog = this.persistence?.save({ ...this.catalog }) ?? this.catalog;
  }
}

export function normalizeClipID(value: string): string {
  return value
    .trim()
    .replace(/\\/g, "/")
    .replace(/^\/+|\/+$/g, "")
    .toLocaleUpperCase("en-US");
}
