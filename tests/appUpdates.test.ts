import { describe, expect, it, vi } from "vitest";
import { applyCollection, applyUpdate, collectionUpdate, diffSnapshot, shareEqual } from "../src/shared/appUpdates.js";
import { subscribeToSnapshots } from "../src/renderer/snapshotSubscription.js";
import type { AppSnapshot, AppUpdate } from "../src/shared/types.js";

function snapshot(revision = 0): AppSnapshot {
  return {
    revision,
    settings: {},
    players: {},
    inventory: { clips: [], folders: [], selectedFolder: "", loading: false, source: "none", stale: true },
    state: { playlist: [], selectedItemId: null, selectedFolder: "" },
    newsroom: { items: [], selectedStoryId: null },
    mos: {},
    status: {},
    tally: {},
    openGear: {}
  } as AppSnapshot;
}
const tick = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};

describe("revisioned patches", () => {
  it("patches MOS metadata without retransmitting unchanged stories", () => {
    const first = snapshot();
    first.mos = {
      ...first.mos,
      lastReceivedType: "heartbeat",
      debugLog: [],
      availableRundowns: [],
      rundownStories: [{ storyID: "one", storySlug: "one", raw: {} }]
    };
    const next = shareEqual(first, { ...first, mos: { ...first.mos, lastReceivedType: "roAck" } });
    const patch = diffSnapshot(first, next)!;
    expect(patch.mos).toEqual({ lastReceivedType: "roAck" });
    expect(applyUpdate(first, patch).mos.rundownStories).toBe(first.mos.rundownStories);
  });
  it("retains empty collections during initialization and suppresses identical snapshots", () => {
    const first = shareEqual(undefined, snapshot());
    expect(first.inventory.clips).toEqual([]);
    expect(first.players).toEqual({});
    const second = shareEqual(first, structuredClone(first));
    expect(second).toBe(first);
    expect(diffSnapshot(first, second)).toBeNull();
  });
  it("keeps unchanged keyed objects when a removal shifts positions and a new item is inserted", () => {
    const first = [
      { id: "one", value: 1 },
      { id: "two", value: 2 },
      { id: "three", value: 3 }
    ];
    const incoming = [
      { id: "zero", value: 0 },
      { id: "two", value: 2 },
      { id: "three", value: 4 }
    ];
    const patch = collectionUpdate(first, incoming, (row) => row.id)!;
    expect(patch.upsert.map((row) => row.id)).toEqual(["zero", "three"]);
    expect(patch.remove).toEqual(["one"]);
    const result = applyCollection(first, patch, (row) => row.id);
    expect(result).toEqual(incoming);
    expect(result[1]).toBe(first[1]);
  });
  it("does not rebuild collections for a selection patch", () => {
    const first = snapshot();
    const next = applyUpdate(first, { revision: 1, sections: {}, state: { selectedItemId: "one" } });
    expect(next.inventory).toBe(first.inventory);
    expect(next.state.playlist).toBe(first.state.playlist);
    expect(next.newsroom).toBe(first.newsroom);
  });
  it("buffers initialization updates, discards revisions included in the snapshot, and resynchronizes gaps", async () => {
    let listener: (update: AppUpdate) => void = () => {};
    let resolve!: (snapshot: AppSnapshot) => void;
    const off = vi.fn();
    const receive = vi.fn();
    const api = {
      getSnapshot: vi.fn(
        () =>
          new Promise<AppSnapshot>((done) => {
            resolve = done;
          })
      ),
      onUpdate: (callback: typeof listener) => {
        listener = callback;
        return off;
      }
    };
    const stop = subscribeToSnapshots(api, receive);
    listener({ revision: 1, sections: {}, state: { selectedItemId: "old" } });
    listener({ revision: 2, sections: {}, state: { selectedItemId: "new" } });
    resolve(snapshot(1));
    await tick();
    expect(receive.mock.calls.at(-1)?.[0]).toMatchObject({ revision: 2, state: { selectedItemId: "new" } });
    listener({ revision: 4, sections: {}, state: { selectedItemId: "four" } });
    expect(api.getSnapshot).toHaveBeenCalledTimes(2);
    resolve(snapshot(4));
    await tick();
    listener({ revision: 3, sections: {} });
    expect(receive.mock.calls.at(-1)?.[0].revision).toBe(4);
    stop();
    expect(off).toHaveBeenCalledOnce();
  });
  it("does not publish a late initialization response after unsubscribe", async () => {
    let resolve!: (value: AppSnapshot) => void;
    const receive = vi.fn();
    const stop = subscribeToSnapshots(
      {
        getSnapshot: () =>
          new Promise((done) => {
            resolve = done;
          }),
        onUpdate: () => () => {}
      },
      receive
    );
    stop();
    resolve(snapshot());
    await tick();
    expect(receive).not.toHaveBeenCalled();
  });
});

describe("MOS object collection identity", () => {
  it("patches same-story items independently and catalogs by immutable object ID", () => {
    const before = snapshot();
    before.mos = { debugLog: [], availableRundowns: [], rundownStories: [], objects: [{ objID: "o1", objSlug: "CLIP" }] } as never;
    before.newsroom.items = [
      { runtimeID: "one", storyID: "same", objID: "o1", assignedChannel: "A" },
      { runtimeID: "two", storyID: "same", objID: "o1", assignedChannel: "B" }
    ] as never;
    const after = shareEqual(before, {
      ...before,
      revision: 1,
      newsroom: { ...before.newsroom, items: [before.newsroom.items[0], { ...before.newsroom.items[1], assignedChannel: "D" }] },
      mos: { ...before.mos, objects: [{ ...before.mos.objects[0], objSlug: "RENAMED" }] }
    });
    const patch = diffSnapshot(before, after)!;
    expect(patch.newsroom?.items?.upsert.map((item) => item.runtimeID)).toEqual(["two"]);
    expect(patch.mos?.objects?.upsert.map((object) => object.objID)).toEqual(["o1"]);
    const applied = applyUpdate(before, patch);
    expect(applied.newsroom.items).toEqual(after.newsroom.items);
    expect(applied.mos.objects).toEqual(after.mos.objects);
    expect(applied.newsroom.items[0]).toBe(before.newsroom.items[0]);
  });
});
