import type { AppApi, AppSnapshot, AppUpdate } from "../shared/types.js";
import { applyUpdate, shareEqual } from "../shared/appUpdates.js";

export function subscribeToSnapshots(api: Pick<AppApi, "getSnapshot" | "onUpdate">, receive: (snapshot: AppSnapshot) => void): () => void {
  let current: AppSnapshot | null = null;
  let pending = false;
  let closed = false;
  let buffered: AppUpdate[] = [];
  let retry: ReturnType<typeof setTimeout> | undefined;
  const synchronize = async (): Promise<void> => {
    if (pending || closed) return;
    pending = true;
    try {
      const snapshot = await api.getSnapshot();
      if (closed) return;
      current = shareEqual(current ?? undefined, snapshot);
      pending = false;
      const updates = buffered.sort((a, b) => a.revision - b.revision);
      buffered = [];
      for (const update of updates) {
        if (update.revision <= current.revision) continue;
        if (update.revision !== current.revision + 1) {
          buffered = updates.filter((item) => item.revision > current!.revision);
          void synchronize();
          return;
        }
        current = applyUpdate(current, update);
      }
      receive(current);
    } catch {
      pending = false;
      if (!closed)
        retry = setTimeout(() => {
          void synchronize();
        }, 1000);
    }
  };
  const off = api.onUpdate((update) => {
    if (pending || !current) {
      buffered.push(update);
      return;
    }
    if (update.revision <= current.revision) return;
    if (update.revision !== current.revision + 1) {
      buffered.push(update);
      void synchronize();
      return;
    }
    current = applyUpdate(current, update);
    receive(current);
  });
  void synchronize();
  return () => {
    closed = true;
    off();
    if (retry) clearTimeout(retry);
  };
}
