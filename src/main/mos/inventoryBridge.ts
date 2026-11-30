import type { AppSnapshot, MosInventorySnapshot } from "../../shared/types.js";

/** Completeness for MOS is stricter than the visible cached inventory. */
export class MosInventoryBridge {
  private populatedOgp = new Set<string>();
  snapshot(inventory: AppSnapshot["inventory"], server: string, requested: boolean, frameRate: number): MosInventorySnapshot {
    const key = JSON.stringify([server, inventory.selectedFolder]);
    let complete = requested && !inventory.loading && !inventory.stale && inventory.source !== "none";
    if (complete && inventory.source === "opengear") {
      if (inventory.clips.length) this.populatedOgp.add(key);
      else this.populatedOgp.delete(key);
    }
    // The investigated Tria reports EMPTY FOLDER over AMP even with a populated OGP library.
    if (inventory.source === "amp" && !inventory.clips.length && this.populatedOgp.has(key)) complete = false;
    return { loading: inventory.loading, complete, clips: inventory.clips, frameRate };
  }
}
