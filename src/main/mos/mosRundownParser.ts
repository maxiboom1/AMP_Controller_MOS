import type { MosRundownItem, MosRundownStory, MosRundownSummary } from "../../shared/types.js";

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
  isFullRundown: boolean;
  error: string;
}

export interface ParsedMosStorySend {
  roID: string;
  story: MosRundownStory | null;
  isStorySend: boolean;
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
      return roID ? [{ roID, roSlug: roSlug || roID, receivedAt, online: true }] : [];
    })
    .filter((rundown, index, list) => list.findIndex((entry) => entry.roID === rundown.roID) === index);

  return { rundowns, isRoListAll: true, error: "" };
}

export function parseRundownStories(parsed: unknown, deviceMosID = "ABSMOS"): ParsedMosRundownStories {
  return parseFullRundown(parsed, "roList", deviceMosID);
}

export function parseRundownReplace(parsed: unknown, deviceMosID = "ABSMOS"): ParsedMosRundownStories {
  return parseFullRundown(parsed, "roReplace", deviceMosID);
}

export function parseRundownStorySend(parsed: unknown, deviceMosID = "ABSMOS"): ParsedMosStorySend {
  const storySend = asRecord(mosRoot(parsed)?.roStorySend);
  if (!storySend) {
    return { roID: "", story: null, isStorySend: false, error: "" };
  }

  const roID = stringify(storySend.roID).trim();
  const nestedStory = asRecord(storySend.story);
  const directStory = nestedStory ? null : storyWithoutEnvelope(storySend);
  const story = normalizeRundownStory(nestedStory ?? directStory, deviceMosID);

  return {
    roID,
    story,
    isStorySend: true,
    error: !roID ? "roStorySend received without roID" : story ? "" : "roStorySend received without story"
  };
}

function parseFullRundown(parsed: unknown, messageType: "roList" | "roReplace", deviceMosID: string): ParsedMosRundownStories {
  const rundown = asRecord(mosRoot(parsed)?.[messageType]);
  if (!rundown) {
    return { roID: "", roSlug: "", stories: [], isRoList: false, isFullRundown: false, error: "" };
  }

  const roID = stringify(rundown.roID).trim();
  const roSlug = stringify(rundown.roSlug).trim();
  const storySource = rundown.story;
  const stories =
    storySource === undefined || storySource === "" || storySource === null
      ? []
      : toArray(storySource).flatMap((entry) => {
          const story = normalizeRundownStory(entry, deviceMosID);
          return story ? [story] : [];
        });

  return {
    roID,
    roSlug,
    stories,
    isRoList: messageType === "roList",
    isFullRundown: true,
    error: roID ? "" : `${messageType} received without roID`
  };
}

export function normalizeRundownStory(value: unknown, deviceMosID = "ABSMOS"): MosRundownStory | null {
  const story = asRecord(value);
  if (!story) {
    return null;
  }

  const rawStorySlug = stringify(story.storySlug).trim();
  const skipped = /\s*\[SKIP\]\s*$/i.test(rawStorySlug);
  const storySlug = skipped ? rawStorySlug.replace(/\s*\[SKIP\]\s*$/i, "").trim() : rawStorySlug;
  const items = extractMosItems(story, deviceMosID);

  return {
    storyID: stringify(story.storyID).trim(),
    storySlug,
    storyNum: stringify(story.storyNum).trim(),
    skipped,
    items,
    raw: story
  };
}

export function extractMosItems(story: Record<string, unknown>, deviceMosID = "ABSMOS"): MosRundownItem[] {
  return rundownItemSources(story).flatMap((entry) => {
    const item = asRecord(entry);
    if (!item) {
      return [];
    }
    const object = asRecord(item.mosObj) ?? asRecord(item.obj) ?? item;
    const mosID = (stringify(item.mosID) || stringify(object.mosID)).trim();
    const objID = (stringify(item.objID) || stringify(object.objID)).trim();
    if (mosID.toLocaleUpperCase("en-US") !== deviceMosID.toLocaleUpperCase("en-US") || !objID) {
      return [];
    }
    return [
      {
        itemID: stringify(item.itemID).trim(),
        itemSlug: stringify(item.itemSlug).trim(),
        objID,
        objSlug: (stringify(item.objSlug) || stringify(object.objSlug) || stringify(item.itemSlug)).trim(),
        mosID,
        raw: item
      }
    ];
  });
}

export function hasRundownItemPayload(story: Record<string, unknown>): boolean {
  const storyBody = asRecord(story.storyBody);
  return hasOwn(story, "item") || Boolean(storyBody && (hasOwn(storyBody, "storyItem") || hasOwn(storyBody, "item")));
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

function storyWithoutEnvelope(storySend: Record<string, unknown>): Record<string, unknown> {
  const { roID: _roID, ...story } = storySend;
  return story;
}

function rundownItemSources(story: Record<string, unknown>): unknown[] {
  const storyBody = asRecord(story.storyBody);
  return [story.item, storyBody?.storyItem, storyBody?.item]
    .filter((value) => value !== undefined && value !== null && value !== "")
    .flatMap(toArray);
}

function hasOwn(record: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(record, key);
}
