import type { AppSnapshot, AppUpdate, CollectionUpdate } from "./types.js";
import { CHANNELS } from "./channels.js";

/** Detached immutable snapshots, reusing every equal subtree. */
export function shareEqual<T>(previous: T | undefined, next: T): T {
  if (previous === next) return next;
  if (!next || typeof next !== "object") return next;
  if (Array.isArray(next)) {
    const old = Array.isArray(previous) ? previous : [];
    const result = next.map((value, index) => shareEqual(old[index], value));
    return (
      Array.isArray(previous) && old.length === result.length && result.every((value, index) => value === old[index]) ? previous : result
    ) as T;
  }
  const old = (previous ?? {}) as Record<string, unknown>;
  const entries = Object.entries(next);
  const result = Object.fromEntries(entries.map(([key, value]) => [key, shareEqual(old[key], value)]));
  return (
    previous !== undefined &&
    previous !== null &&
    Object.keys(old).length === entries.length &&
    entries.every(([key]) => old[key] === result[key])
      ? previous
      : result
  ) as T;
}

export function collectionUpdate<T>(before: T[], after: T[], key: (item: T) => string): CollectionUpdate<T> | undefined {
  if (before === after) return undefined;
  const old = new Map(before.map((item) => [key(item), item]));
  const current = new Set(after.map(key));
  const upsert = after.filter((item) => shareEqual(old.get(key(item)), item) !== old.get(key(item)));
  const remove = before.map(key).filter((id) => !current.has(id));
  const order =
    before.length !== after.length || before.some((item, index) => key(item) !== key(after[index])) ? after.map(key) : undefined;
  return upsert.length || remove.length || order ? { upsert, remove, order } : undefined;
}

export function diffSnapshot(before: AppSnapshot, after: AppSnapshot): AppUpdate | null {
  const update: AppUpdate = { revision: after.revision, sections: {} };
  for (const key of ["appVersion", "connectionRequested", "openGear", "settings", "tally", "status"] as const) {
    if (before[key] !== after[key]) Object.assign(update.sections, { [key]: after[key] });
  }
  const players = Object.fromEntries(
    CHANNELS.filter((id) => before.players[id] !== after.players[id]).map((id) => [id, after.players[id]])
  );
  if (Object.keys(players).length) update.players = players;
  const inventory: NonNullable<AppUpdate["inventory"]> = {};
  for (const key of ["folders", "selectedFolder", "loading", "source", "stale"] as const) {
    if (before.inventory[key] !== after.inventory[key]) Object.assign(inventory, { [key]: after.inventory[key] });
  }
  const clips = collectionUpdate(before.inventory.clips, after.inventory.clips, (item) => item.id);
  if (clips) inventory.clips = clips;
  if (Object.keys(inventory).length) update.inventory = inventory;
  const state: NonNullable<AppUpdate["state"]> = {};
  for (const key of ["selectedFolder", "selectedItemId"] as const)
    if (before.state[key] !== after.state[key]) Object.assign(state, { [key]: after.state[key] });
  const playlist = collectionUpdate(before.state.playlist, after.state.playlist, (item) => item.id);
  if (playlist) state.playlist = playlist;
  if (Object.keys(state).length) update.state = state;
  const newsroom: NonNullable<AppUpdate["newsroom"]> = {};
  if (before.newsroom.selectedStoryId !== after.newsroom.selectedStoryId) newsroom.selectedStoryId = after.newsroom.selectedStoryId;
  const items = collectionUpdate(before.newsroom.items, after.newsroom.items, (item) => item.runtimeID);
  if (items) newsroom.items = items;
  if (Object.keys(newsroom).length) update.newsroom = newsroom;
  const mos: NonNullable<AppUpdate["mos"]> = {};
  for (const key of Object.keys(after.mos) as Array<keyof AppSnapshot["mos"]>) {
    if (!["debugLog", "availableRundowns", "rundownStories", "objects"].includes(key) && before.mos[key] !== after.mos[key])
      Object.assign(mos, { [key]: after.mos[key] });
  }
  const debugLog = collectionUpdate(before.mos.debugLog, after.mos.debugLog, (item) => item.id);
  const availableRundowns = collectionUpdate(before.mos.availableRundowns, after.mos.availableRundowns, (item) => item.roID);
  const rundownStories = collectionUpdate(before.mos.rundownStories, after.mos.rundownStories, (item) => item.storyID);
  const objects = collectionUpdate(before.mos.objects ?? [], after.mos.objects ?? [], (item) => item.objID);
  if (objects) mos.objects = objects;
  if (debugLog) mos.debugLog = debugLog;
  if (availableRundowns) mos.availableRundowns = availableRundowns;
  if (rundownStories) mos.rundownStories = rundownStories;
  if (Object.keys(mos).length) update.mos = mos;
  return Object.keys(update.sections).length || Object.keys(update).length > 2 ? update : null;
}

export function applyCollection<T>(current: T[], patch: CollectionUpdate<T> | undefined, key: (item: T) => string): T[] {
  if (!patch) return current;
  const values = new Map(current.map((item) => [key(item), item]));
  patch.remove.forEach((id) => values.delete(id));
  patch.upsert.forEach((item) => values.set(key(item), item));
  return patch.order ? patch.order.map((id) => values.get(id)!).filter(Boolean) : [...values.values()];
}

export function applyUpdate(snapshot: AppSnapshot, update: AppUpdate): AppSnapshot {
  return {
    ...snapshot,
    ...update.sections,
    revision: update.revision,
    players: update.players ? { ...snapshot.players, ...update.players } : snapshot.players,
    mos: update.mos
      ? {
          ...snapshot.mos,
          ...update.mos,
          objects: applyCollection(snapshot.mos.objects ?? [], update.mos.objects, (item) => item.objID),
          debugLog: applyCollection(snapshot.mos.debugLog, update.mos.debugLog, (item) => item.id),
          availableRundowns: applyCollection(snapshot.mos.availableRundowns, update.mos.availableRundowns, (item) => item.roID),
          rundownStories: applyCollection(snapshot.mos.rundownStories, update.mos.rundownStories, (item) => item.storyID)
        }
      : snapshot.mos,
    inventory: update.inventory
      ? {
          ...snapshot.inventory,
          ...update.inventory,
          clips: applyCollection(snapshot.inventory.clips, update.inventory.clips, (item) => item.id)
        }
      : snapshot.inventory,
    state: update.state
      ? { ...snapshot.state, ...update.state, playlist: applyCollection(snapshot.state.playlist, update.state.playlist, (item) => item.id) }
      : snapshot.state,
    newsroom: update.newsroom
      ? {
          ...snapshot.newsroom,
          ...update.newsroom,
          items: applyCollection(snapshot.newsroom.items, update.newsroom.items, (item) => item.runtimeID)
        }
      : snapshot.newsroom
  };
}
