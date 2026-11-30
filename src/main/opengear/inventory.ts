import type { InventoryClip } from "../../shared/types.js";
import { normalizeClipPath } from "../amp/ampProtocol.js";

export function clipsFromPaths(paths: string[], folder: string): InventoryClip[] {
  const canonical = (path: string): string =>
    path
      .replace(/\\/g, "/")
      .replace(/^V:\//i, "")
      .replace(/^\/+|\/+$/g, "");
  const selected = canonical(folder);
  return paths.flatMap((raw) => {
    const path = raw.replace(/\\/g, "/");
    const split = path.lastIndexOf("/");
    const parent = split < 0 ? "" : path.slice(0, split);
    const name = path.slice(split + 1);
    if (canonical(parent).toLowerCase() !== selected.toLowerCase() || !name) return [];
    const fullPath = normalizeClipPath(folder, name);
    return [{ id: fullPath, name, folder, fullPath, commandId: name, online: true }];
  });
}

export function reconcileInventory(previous: InventoryClip[], incoming: InventoryClip[]): InventoryClip[] {
  const before = new Map(previous.map((clip) => [clip.id, clip]));
  const unique = new Map(incoming.map((clip) => [clip.id, clip]));
  const next = [...unique.values()]
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map((clip) => {
      const old = before.get(clip.id);
      const next = { ...clip, duration: clip.duration ?? old?.duration };
      return old && Object.keys(next).every((key) => old[key as keyof InventoryClip] === next[key as keyof InventoryClip]) ? old : next;
    });
  return next.length === previous.length && next.every((clip, index) => clip === previous[index]) ? previous : next;
}
