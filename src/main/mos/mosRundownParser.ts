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

export function parseRundownStories(parsed: unknown): ParsedMosRundownStories {
  return parseFullRundown(parsed, "roList");
}

export function parseRundownReplace(parsed: unknown): ParsedMosRundownStories {
  return parseFullRundown(parsed, "roReplace");
}

export function parseRundownStorySend(parsed: unknown): ParsedMosStorySend {
  const storySend = asRecord(mosRoot(parsed)?.roStorySend);
  if (!storySend) {
    return { roID: "", story: null, isStorySend: false, error: "" };
  }

  const roID = stringify(storySend.roID).trim();
  const nestedStory = asRecord(storySend.story);
  const directStory = nestedStory ? null : storyWithoutEnvelope(storySend);
  const story = normalizeRundownStory(nestedStory ?? directStory);

  return {
    roID,
    story,
    isStorySend: true,
    error: !roID ? "roStorySend received without roID" : story ? "" : "roStorySend received without story"
  };
}

function parseFullRundown(parsed: unknown, messageType: "roList" | "roReplace"): ParsedMosRundownStories {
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
          const story = normalizeRundownStory(entry);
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

export function normalizeRundownStory(value: unknown): MosRundownStory | null {
  const story = asRecord(value);
  if (!story) {
    return null;
  }

  const rawStorySlug = stringify(story.storySlug).trim();
  const skipped = /\s*\[SKIP\]\s*$/i.test(rawStorySlug);
  const storySlug = skipped ? rawStorySlug.replace(/\s*\[SKIP\]\s*$/i, "").trim() : rawStorySlug;
  const metadataColumns = extractStoryColumns(story);
  const mosVtrChannel = metadataColumns.col17?.trim();
  const mosClipName = metadataColumns.col18?.trim();
  const items = extractMosItems(story);

  return {
    storyID: stringify(story.storyID).trim(),
    storySlug,
    storyNum: stringify(story.storyNum).trim(),
    skipped,
    ...(mosVtrChannel ? { mosVtrChannel } : {}),
    ...(mosClipName ? { mosClipName } : {}),
    ...(Object.keys(metadataColumns).length > 0 ? { metadataColumns } : {}),
    ...(items.length > 0 ? { items } : {}),
    raw: story
  };
}

export function extractMosItems(story: Record<string, unknown>, deviceMosID = "ABSMOS"): MosRundownItem[] {
  if (story.item === undefined || story.item === null || story.item === "") {
    return [];
  }
  return toArray(story.item).flatMap((entry) => {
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
        ...(stringify(item.itemChannel).trim() ? { itemChannel: stringify(item.itemChannel).trim() } : {}),
        raw: item
      }
    ];
  });
}

export function extractStoryColumns(story: Record<string, unknown>): Record<string, string> {
  const columns: Record<string, string> = {};

  for (const metadataEntry of toArray(story.mosExternalMetadata)) {
    const metadata = asRecord(metadataEntry);
    const payload = asRecord(metadata?.mosPayload);
    const extra = asRecord(payload?.octext_payloadStoryExtra);
    const cols = asRecord(extra?.cols);
    if (!cols) {
      continue;
    }

    for (const [key, value] of Object.entries(cols)) {
      if (!key.startsWith("col")) {
        continue;
      }
      const text = stringifyColumnValue(value).trim();
      if (text) {
        columns[key] = text;
      }
    }
  }

  return columns;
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

function stringifyColumnValue(value: unknown): string {
  if (Array.isArray(value)) {
    return value.map((entry) => stringifyColumnValue(entry).trim()).find(Boolean) ?? "";
  }

  const direct = stringify(value);
  if (direct) {
    return direct;
  }

  const record = asRecord(value);
  if (!record) {
    return "";
  }

  for (const key of ["#text", "__text", "_text", "text"]) {
    const text = stringify(record[key]);
    if (text) {
      return text;
    }
  }

  const firstTextValue = Object.entries(record).find(([key, entry]) => !key.startsWith("@_") && stringify(entry).trim());
  return stringify(firstTextValue?.[1]);
}

function storyWithoutEnvelope(storySend: Record<string, unknown>): Record<string, unknown> {
  const { roID: _roID, ...story } = storySend;
  return story;
}
