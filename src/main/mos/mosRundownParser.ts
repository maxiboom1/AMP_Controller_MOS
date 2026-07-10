import type { MosRundownStory, MosRundownSummary } from "../../shared/types.js";

export interface ParsedMosRundownList {
  rundowns: MosRundownSummary[];
  isRoListAll: boolean;
  error: string;
}

export interface ParsedMosRundownStories {
  roID: string;
  roSlug: string;
  stories: MosRundownStory[];
  isRoList: boolean;
  error: string;
}

export function parseRundownListAll(parsed: unknown, receivedAt = new Date().toISOString()): ParsedMosRundownList {
  const roListAll = mosRoot(parsed)?.roListAll;
  if (roListAll === undefined) {
    return { rundowns: [], isRoListAll: false, error: "" };
  }
  if (roListAll === "" || roListAll === null) {
    return { rundowns: [], isRoListAll: true, error: "" };
  }

  const roContainer = asRecord(roListAll);
  if (!roContainer || roContainer.ro === undefined) {
    return { rundowns: [], isRoListAll: true, error: "" };
  }

  const rundowns = toArray(roContainer.ro)
    .flatMap((entry) => {
      const record = asRecord(entry);
      const roID = stringify(record?.roID).trim();
      const roSlug = stringify(record?.roSlug).trim();
      return roID ? [{ roID, roSlug: roSlug || roID, receivedAt }] : [];
    })
    .filter((rundown, index, list) => list.findIndex((entry) => entry.roID === rundown.roID) === index);

  return { rundowns, isRoListAll: true, error: "" };
}

export function parseRundownStories(parsed: unknown): ParsedMosRundownStories {
  const roList = asRecord(mosRoot(parsed)?.roList);
  if (!roList) {
    return { roID: "", roSlug: "", stories: [], isRoList: false, error: "" };
  }

  const roID = stringify(roList.roID).trim();
  const roSlug = stringify(roList.roSlug).trim();
  const storySource = roList.story;
  const stories =
    storySource === undefined || storySource === "" || storySource === null
      ? []
      : toArray(storySource).flatMap((entry) => {
          const story = normalizeRundownStory(entry);
          return story ? [story] : [];
        });

  return {
    roID,
    roSlug,
    stories,
    isRoList: true,
    error: roID ? "" : "roList received without roID"
  };
}

export function normalizeRundownStory(value: unknown): MosRundownStory | null {
  const story = asRecord(value);
  if (!story) {
    return null;
  }

  return {
    storyID: stringify(story.storyID).trim(),
    storySlug: stringify(story.storySlug).trim(),
    storyNum: stringify(story.storyNum).trim(),
    raw: story
  };
}

export function mosRoot(parsed: unknown): Record<string, unknown> | null {
  const root = asRecord(parsed);
  return asRecord(root?.mos);
}

export function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

export function toArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [value];
}

export function stringify(value: unknown): string {
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  return "";
}
