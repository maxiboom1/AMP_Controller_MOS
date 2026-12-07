import { describe, expect, it } from "vitest";
import { MosObjectCatalogService, normalizeClipID } from "../src/main/mos/mosObjectCatalog.js";
import type { MosMediaState, MosOperationReceipt } from "../src/shared/types.js";

describe("MOS object catalog", () => {
  it("recovers original identities once in a durable batch and retains unrelated records", () => {
    let stored: MosMediaState = { schemaVersion: 2, objects: {}, receipts: {} };
    let saves = 0;
    const catalog = new MosObjectCatalogService({
      load: () => stored,
      save: (next) => {
        saves++;
        return (stored = next);
      }
    });
    const existing = catalog.create("EXISTING", "operator");
    const before = saves;
    const inputs = [
      { objID: "original", objSlug: "CLIP" },
      { objID: "original", objSlug: "CLIP" },
      { objID: existing.objID, objSlug: "WRONG" }
    ];
    expect(catalog.recoverMissing(inputs).added).toMatchObject([
      { objID: "original", objSlug: "CLIP", objTB: 50, objRev: 1, objAir: "NOTREADY", objDur: 0, status: "UPDATED" }
    ]);
    expect(saves).toBe(before + 1);
    expect(catalog.get(existing.objID)).toEqual(existing);
    expect(catalog.recoverMissing(inputs).added).toEqual([]);
    expect(saves).toBe(before + 1);
    const restarted = new MosObjectCatalogService({ load: () => stored, save: (next) => next });
    expect(restarted.get("original")).toEqual(catalog.get("original"));
    expect(stored.receipts).toEqual({});
  });

  it("preserves distinct historical IDs for one clip while keeping new-create duplicate rejection", () => {
    const catalog = new MosObjectCatalogService();
    expect(
      catalog.recoverMissing([
        { objID: "old-1", objSlug: "CLIP" },
        { objID: "old-2", objSlug: "CLIP" }
      ]).added
    ).toHaveLength(2);
    expect(() => catalog.create("CLIP", "operator")).toThrow(/already exists/);
    expect(catalog.update("old-1", "clip", "operator")).toMatchObject({ objID: "old-1", objSlug: "clip" });
    catalog.create("OTHER", "operator");
    expect(() => catalog.update("old-1", "OTHER", "operator")).toThrow(/already exists/);
    const created = catalog.create("NEW_CLIP", "operator");
    expect(created.objID).toMatch(/^ABSMOS-[0-9a-f-]{36}$/);
  });

  it("skips conflicting/empty references while preserving supplied valid metadata", () => {
    const catalog = new MosObjectCatalogService();
    const result = catalog.recoverMissing([
      { objID: "conflict", objSlug: "ONE" },
      { objID: "conflict", objSlug: "TWO" },
      { objID: "empty", objSlug: "" },
      { objID: "valid", objSlug: "CLIP", objTB: 59.94, objRev: 74, created: "2026-12-01T00:00:00Z", createdBy: "operator" },
      { objID: "defaults", objSlug: "OTHER", objTB: true, objRev: -5, created: "invalid" }
    ]);
    expect(result.skipped.map((entry) => entry.objID).sort()).toEqual(["conflict", "empty"]);
    expect(catalog.get("conflict")).toBeNull();
    expect(catalog.get("valid")).toMatchObject({ objTB: 59.94, objRev: 74, created: "2026-12-01T00:00:00Z", createdBy: "operator" });
    expect(catalog.get("defaults")).toMatchObject({ objTB: 50, objRev: 1 });
  });

  it("does not resurrect tombstones or acknowledged deletes with retained successful receipts", () => {
    const catalog = new MosObjectCatalogService();
    const tombstone = catalog.create("GONE", "operator");
    catalog.delete(tombstone.objID, "operator");
    catalog.recordReceipt({
      requestKey: "delete",
      payloadHash: "hash",
      action: "DELETE",
      accepted: true,
      description: "deleted",
      objID: "compacted",
      createdAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 86400000).toISOString()
    });
    expect(
      catalog.recoverMissing([
        { objID: tombstone.objID, objSlug: "GONE" },
        { objID: "compacted", objSlug: "ALSO_GONE" }
      ]).added
    ).toEqual([]);
    expect(catalog.get(tombstone.objID)?.deleted).toBe(true);
    expect(catalog.get("compacted")).toBeNull();
  });

  it("keeps the whole recovery batch absent if persistence fails and retries cleanly", () => {
    let stored: MosMediaState = { schemaVersion: 2, objects: {}, receipts: {} };
    let fail = true;
    const catalog = new MosObjectCatalogService({
      load: () => stored,
      save: (next) => {
        if (fail) throw new Error("disk full");
        return (stored = next);
      }
    });
    const inputs = [
      { objID: "one", objSlug: "ONE" },
      { objID: "two", objSlug: "TWO" }
    ];
    expect(() => catalog.recoverMissing(inputs)).toThrow("disk full");
    expect(catalog.all()).toEqual([]);
    expect(stored.objects).toEqual({});
    fail = false;
    expect(catalog.recoverMissing(inputs).added).toHaveLength(2);
  });

  it("creates immutable ABSMOS IDs and persists revisions and tombstones", () => {
    let stored: MosMediaState = { schemaVersion: 2, objects: {}, receipts: {} };
    const catalog = new MosObjectCatalogService({
      load: () => stored,
      save: (next) => (stored = next)
    });

    const created = catalog.create("CLIP_1", "octopus");
    expect(created).toMatchObject({ objSlug: "CLIP_1", objRev: 1, objDur: 0, objAir: "NOTREADY", status: "NEW" });
    expect(created.objID).toMatch(/^ABSMOS-[0-9a-f-]{36}$/);

    const updated = catalog.update(created.objID, "CLIP_2", "editor");
    expect(updated).toMatchObject({ objID: created.objID, objSlug: "CLIP_2", objRev: 2, objAir: "NOTREADY" });

    const ready = catalog.setMediaState(created.objID, "READY", 250);
    expect(ready).toMatchObject({ objID: created.objID, objDur: 250, objAir: "READY", objRev: 3 });
    expect(catalog.setMediaState(created.objID, "READY", 250)).toBeNull();

    const deleted = catalog.delete(created.objID, "editor");
    expect(deleted).toMatchObject({ status: "DELETED", deleted: true, objID: created.objID });
    expect(catalog.active()).toEqual([]);
    expect(stored.objects[created.objID].deleted).toBe(true);
    const reloaded = new MosObjectCatalogService({ load: () => stored, save: (next) => next });
    expect(reloaded.get(created.objID)).toMatchObject({ objID: created.objID, deleted: true, objRev: 4 });
  });

  it("stores mutations with receipts, compacts acknowledged deletes, and expires old receipts", () => {
    const now = new Date();
    const receipt = (requestKey: string, expiresAt: string): MosOperationReceipt => ({
      requestKey,
      payloadHash: `${requestKey}-hash`,
      action: "CREATE",
      accepted: true,
      description: "created",
      objID: `ABSMOS-${requestKey}`,
      createdAt: now.toISOString(),
      expiresAt
    });
    let stored: MosMediaState = {
      schemaVersion: 2,
      objects: {},
      receipts: {
        expired: receipt("expired", new Date(now.getTime() - 1000).toISOString()),
        active: receipt("active", new Date(now.getTime() + 86_400_000).toISOString())
      }
    };
    const catalog = new MosObjectCatalogService({
      load: () => stored,
      save: (next) => (stored = next)
    });

    expect(catalog.getReceipt("expired")).toBeNull();
    expect(catalog.getReceipt("active")).not.toBeNull();
    const createReceipt = receipt("create", new Date(now.getTime() + 86_400_000).toISOString());
    const created = catalog.create("CLIP", "octopus", 50, { objAir: "READY", objDur: 500 }, createReceipt);
    expect(stored).toMatchObject({
      objects: { [created.objID]: { objAir: "READY", objDur: 500 } },
      receipts: { create: { objID: createReceipt.objID } }
    });

    const deleteReceipt = { ...receipt("delete", new Date(now.getTime() + 86_400_000).toISOString()), action: "DELETE" as const };
    catalog.delete(created.objID, "octopus", deleteReceipt);
    expect(catalog.compactDeleted(created.objID)).toBe(true);
    expect(catalog.get(created.objID)).toBeNull();
    expect(catalog.getReceipt("delete")).toMatchObject({ accepted: true, action: "DELETE" });
  });

  it("rejects duplicate normalized clip IDs but permits editing the same object", () => {
    const catalog = new MosObjectCatalogService();
    const first = catalog.create(" imports\\clip_a ", "user");

    expect(normalizeClipID(first.objSlug)).toBe("IMPORTS/CLIP_A");
    expect(() => catalog.create("IMPORTS/CLIP_A", "user")).toThrow(/already exists/i);
    expect(catalog.update(first.objID, "imports/clip_a", "user").objID).toBe(first.objID);
  });

  it("does not expose failed mutations or receipts before durable storage succeeds", () => {
    let stored: MosMediaState = { schemaVersion: 2, objects: {}, receipts: {} };
    let fail = true;
    const catalog = new MosObjectCatalogService({
      load: () => stored,
      save: (next) => {
        if (fail) throw new Error("disk full");
        return (stored = next);
      }
    });
    const receipt: MosOperationReceipt = {
      requestKey: "create",
      payloadHash: "hash",
      action: "CREATE",
      accepted: true,
      description: "created",
      objID: "ABSMOS-persisted",
      createdAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 86_400_000).toISOString()
    };
    expect(() => catalog.create("CLIP", "user", 50, { objAir: "NOTREADY", objDur: 0 }, receipt)).toThrow("disk full");
    expect(catalog.all()).toEqual([]);
    expect(catalog.getReceipt("create")).toBeNull();
    expect(stored.objects).toEqual({});
    fail = false;
    const created = catalog.create("CLIP", "user", 50, { objAir: "NOTREADY", objDur: 0 }, receipt);
    fail = true;
    expect(() => catalog.delete(created.objID, "user")).toThrow("disk full");
    expect(catalog.get(created.objID)?.deleted).toBe(false);
    expect(stored.objects[created.objID].deleted).toBe(false);
    fail = false;
    catalog.delete(created.objID, "user");
    fail = true;
    expect(() => catalog.compactDeleted(created.objID)).toThrow("disk full");
    expect(catalog.get(created.objID)?.deleted).toBe(true);
  });
});
