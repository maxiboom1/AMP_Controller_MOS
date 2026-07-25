import { describe, expect, it } from "vitest";
import { MosObjectCatalogService, normalizeClipID } from "../src/main/mos/mosObjectCatalog.js";
import type { MosObjectCatalog } from "../src/shared/types.js";

describe("MOS object catalog", () => {
  it("creates immutable ABSMOS IDs and persists revisions and tombstones", () => {
    let stored: MosObjectCatalog = {};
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
    expect(stored[created.objID].deleted).toBe(true);
    const reloaded = new MosObjectCatalogService({ load: () => stored, save: (next) => next });
    expect(reloaded.get(created.objID)).toMatchObject({ objID: created.objID, deleted: true, objRev: 4 });
  });

  it("rejects duplicate normalized clip IDs but permits editing the same object", () => {
    const catalog = new MosObjectCatalogService();
    const first = catalog.create(" imports\\clip_a ", "user");

    expect(normalizeClipID(first.objSlug)).toBe("IMPORTS/CLIP_A");
    expect(() => catalog.create("IMPORTS/CLIP_A", "user")).toThrow(/already exists/i);
    expect(catalog.update(first.objID, "imports/clip_a", "user").objID).toBe(first.objID);
  });
});
