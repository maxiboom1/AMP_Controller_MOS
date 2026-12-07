import type { MosRundownStory } from "../../shared/types.js";
import type { MosObjectRecoveryInput } from "./mosObjectCatalog.js";
import { asRecord, mosRoot, normalizeRundownStory, toArray } from "./mosRundownParser.js";

export function rundownCreateRecoveryStories(parsed: unknown, deviceMosID: string): MosRundownStory[] {
  const body = asRecord(mosRoot(parsed)?.roCreate);
  return toArray(body?.story).flatMap((value) => {
    const story = normalizeRundownStory(value, deviceMosID);
    return story?.storyID ? [story] : [];
  });
}

/** Read only MOS item metadata: titles, custom columns and assignments have no authority. */
export function rundownRecoveryInputs(stories: MosRundownStory[], deviceMosID: string): MosObjectRecoveryInput[] {
  return stories
    .filter((story) => Boolean(story.storyID))
    .flatMap((story) =>
      (story.items ?? []).flatMap((item) => {
        if (!item.itemID || item.mosID.toLowerCase() !== deviceMosID.toLowerCase()) return [];
        const raw = record(item.raw);
        const nested = record(raw?.mosObj) ?? record(raw?.obj);
        const value = (key: string) => raw?.[key] ?? nested?.[key];
        const type = value("objType");
        // This controller owns VIDEO objects. An absent type is normal in roList.
        if (type !== undefined && String(type).toUpperCase() !== "VIDEO") return [];
        const metadata = Object.fromEntries(
          ["objTB", "objRev", "created", "changed", "createdBy", "changedBy"].flatMap((key) =>
            value(key) === undefined ? [] : [[key, value(key)]]
          )
        );
        return [{ ...metadata, objID: item.objID, objSlug: item.objSlug }];
      })
    );
}

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}
