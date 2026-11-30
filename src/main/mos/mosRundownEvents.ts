import type { MosRundownStory, MosRundownSummary } from "../../shared/types.js";
import { asRecord, hasRundownItemPayload, mosRoot, normalizeRundownStory, parseRundownStorySend, stringify } from "./mosRundownParser.js";

export interface MosRundownEventState {
  availableRundowns: MosRundownSummary[];
  selectedRundownId: string;
  selectedRundownSlug: string;
  rundownStories: MosRundownStory[];
  loadingRundownId: string;
}

export interface MosRundownEventResult extends MosRundownEventState {
  applied: boolean;
  description: string;
  error: string;
}

type ElementAction = "INSERT" | "REPLACE" | "MOVE" | "DELETE" | "SWAP";

export function applyRundownEvent(
  state: MosRundownEventState,
  messageType: string,
  parsed: unknown,
  receivedAt = new Date().toISOString(),
  deviceMosID = "ABSMOS"
): MosRundownEventResult {
  const mos = mosRoot(parsed);
  const next = copyState(state);

  if (!mos) {
    return unchanged(next);
  }

  if (messageType === "roCreate") {
    return applyRundownCreate(next, mos.roCreate, receivedAt);
  }

  if (messageType === "roDelete") {
    return applyRundownDelete(next, mos.roDelete, receivedAt);
  }

  if (messageType === "roMetadataReplace") {
    return applyRundownMetadataReplace(next, mos.roMetadataReplace);
  }

  if (messageType === "roStorySend") {
    return applyStorySend(next, parsed, deviceMosID);
  }

  if (messageType === "roStoryReplace") {
    return applyStoryReplace(next, mos.roStoryReplace, deviceMosID);
  }

  if (messageType === "roStoryInsert") {
    return applyStoryInsert(next, mos.roStoryInsert, deviceMosID);
  }

  if (messageType === "roStoryMove") {
    return applyStoryMove(next, mos.roStoryMove);
  }

  if (messageType === "roStoryDelete") {
    return applyStoryDelete(next, mos.roStoryDelete);
  }

  if (messageType === "roStoryAppend") {
    return applyStoryAppend(next, mos.roStoryAppend, deviceMosID);
  }

  if (messageType === "roElementAction") {
    return applyElementAction(next, mos.roElementAction, deviceMosID);
  }

  return unchanged(next);
}

function applyRundownCreate(state: MosRundownEventState, payload: unknown, receivedAt: string): MosRundownEventResult {
  const ro = asRecord(payload);
  const roID = stringify(ro?.roID).trim();
  const roSlug = stringify(ro?.roSlug).trim() || roID;
  if (!roID) {
    return withError(state, "roCreate received without roID");
  }

  return {
    ...state,
    availableRundowns: upsertRundown(state.availableRundowns, { roID, roSlug, receivedAt, online: true }),
    applied: true,
    description: `Rundown created: ${roSlug}`,
    error: ""
  };
}

function applyRundownDelete(state: MosRundownEventState, payload: unknown, receivedAt: string): MosRundownEventResult {
  const roID = stringify(asRecord(payload)?.roID).trim();
  if (!roID) {
    return withError(state, "roDelete received without roID");
  }

  const existing = state.availableRundowns.find((rundown) => rundown.roID === roID);
  return {
    ...state,
    availableRundowns: upsertRundown(state.availableRundowns, {
      roID,
      roSlug: existing?.roSlug || roID,
      receivedAt: existing?.receivedAt || receivedAt,
      online: false
    }),
    loadingRundownId: state.loadingRundownId === roID ? "" : state.loadingRundownId,
    applied: true,
    description: `Rundown offline: ${roID}`,
    error: ""
  };
}

function applyRundownMetadataReplace(state: MosRundownEventState, payload: unknown): MosRundownEventResult {
  const ro = asRecord(payload);
  const roID = stringify(ro?.roID).trim();
  const roSlug = stringify(ro?.roSlug).trim();
  if (!roID) {
    return withError(state, "roMetadataReplace received without roID");
  }

  return {
    ...state,
    availableRundowns: state.availableRundowns.map((rundown) =>
      rundown.roID === roID ? { ...rundown, roSlug: roSlug || rundown.roSlug } : rundown
    ),
    selectedRundownSlug: state.selectedRundownId === roID && roSlug ? roSlug : state.selectedRundownSlug,
    applied: true,
    description: `Rundown metadata replaced: ${roID}`,
    error: ""
  };
}

function applyStorySend(state: MosRundownEventState, payload: unknown, deviceMosID: string): MosRundownEventResult {
  const parsed = parseRundownStorySend(payload, deviceMosID);
  if (!parsed.isStorySend) {
    return unchanged(state);
  }
  if (parsed.error) {
    return withError(state, parsed.error);
  }
  if (!isSelectedRundown(state, parsed.roID)) {
    return unchanged(state);
  }

  return mergeStorySend(state, parsed.story!);
}

function applyStoryReplace(state: MosRundownEventState, payload: unknown, deviceMosID: string): MosRundownEventResult {
  const record = asRecord(payload);
  const roID = stringify(record?.roID).trim();
  if (!isSelectedRundown(state, roID)) {
    return unchanged(state);
  }

  const story = normalizeRundownStory(record?.story, deviceMosID);
  if (!story) {
    return withError(state, "roStoryReplace received without story");
  }

  return replaceStoryById(state, storyIDs(record)[0] || story.storyID, story, "Story replaced");
}

function applyStoryInsert(state: MosRundownEventState, payload: unknown, deviceMosID: string): MosRundownEventResult {
  const record = asRecord(payload);
  const roID = stringify(record?.roID).trim();
  if (!isSelectedRundown(state, roID)) {
    return unchanged(state);
  }

  return insertStory(state, normalizeRundownStory(record?.story, deviceMosID), storyIDs(record)[0], "roStoryInsert");
}

function applyStoryMove(state: MosRundownEventState, payload: unknown): MosRundownEventResult {
  const record = asRecord(payload);
  const roID = stringify(record?.roID).trim();
  if (!isSelectedRundown(state, roID)) {
    return unchanged(state);
  }

  const [sourceId, targetId] = storyIDs(record);
  return moveStory(state, sourceId, targetId, "roStoryMove");
}

function applyStoryDelete(state: MosRundownEventState, payload: unknown): MosRundownEventResult {
  const record = asRecord(payload);
  const roID = stringify(record?.roID).trim();
  if (!isSelectedRundown(state, roID)) {
    return unchanged(state);
  }

  return deleteStory(state, storyIDs(record)[0], "roStoryDelete");
}

function applyStoryAppend(state: MosRundownEventState, payload: unknown, deviceMosID: string): MosRundownEventResult {
  const record = asRecord(payload);
  const roID = stringify(record?.roID).trim();
  if (!isSelectedRundown(state, roID)) {
    return unchanged(state);
  }

  const story = normalizeRundownStory(record?.story, deviceMosID);
  return story ? replaceOrAppendStory(state, story, "Story appended") : withError(state, "roStoryAppend received without story");
}

function applyElementAction(state: MosRundownEventState, payload: unknown, deviceMosID: string): MosRundownEventResult {
  const actionPayload = asRecord(payload);
  const roID = stringify(actionPayload?.roID).trim();
  if (!isSelectedRundown(state, roID)) {
    return unchanged(state);
  }

  const action = stringify(actionPayload?.["@_operation"] ?? actionPayload?._operation)
    .trim()
    .toUpperCase() as ElementAction;
  if (action === "INSERT") {
    return insertStory(state, sourceStory(actionPayload, deviceMosID), targetStoryID(actionPayload), "roElementAction INSERT");
  }
  if (action === "REPLACE") {
    const story = sourceStory(actionPayload, deviceMosID);
    return story
      ? replaceOrAppendStory(state, story, "Story replaced")
      : withError(state, "roElementAction REPLACE received without source story");
  }
  if (action === "MOVE") {
    return moveStory(state, sourceStoryID(actionPayload), targetStoryID(actionPayload), "roElementAction MOVE");
  }
  if (action === "DELETE") {
    return deleteStory(state, sourceStoryID(actionPayload), "roElementAction DELETE");
  }
  if (action === "SWAP") {
    return swapStories(state, sourceStoryID(actionPayload), targetStoryID(actionPayload));
  }

  return unchanged(state);
}

function insertStory(state: MosRundownEventState, story: MosRundownStory | null, targetId: string, source: string): MosRundownEventResult {
  if (!story) {
    return withError(state, `${source} received without story`);
  }

  const stories = state.rundownStories.filter((entry) => entry.storyID !== story.storyID);
  const targetIndex = targetId ? stories.findIndex((entry) => entry.storyID === targetId) : -1;
  const insertIndex = targetIndex >= 0 ? targetIndex : stories.length;
  stories.splice(insertIndex, 0, story);

  return {
    ...state,
    rundownStories: stories,
    applied: true,
    description: `Story inserted: ${story.storySlug || story.storyID}`,
    error: ""
  };
}

function replaceOrAppendStory(state: MosRundownEventState, story: MosRundownStory, action: string): MosRundownEventResult {
  return replaceStoryById(state, story.storyID, story, action);
}

function mergeStorySend(state: MosRundownEventState, story: MosRundownStory): MosRundownEventResult {
  const existing = state.rundownStories.find((entry) => entry.storyID === story.storyID);
  if (!existing) {
    return replaceOrAppendStory(state, story, "Story sent");
  }

  const incomingRaw = asRecord(story.raw) ?? {};
  const existingRaw = asRecord(existing.raw) ?? {};
  const hasItems = hasRundownItemPayload(incomingRaw);
  const hasStorySlug = Object.prototype.hasOwnProperty.call(incomingRaw, "storySlug");
  const hasStoryNum = Object.prototype.hasOwnProperty.call(incomingRaw, "storyNum");
  const merged: MosRundownStory = {
    ...story,
    storySlug: hasStorySlug ? story.storySlug : existing.storySlug,
    storyNum: hasStoryNum ? story.storyNum : existing.storyNum,
    skipped: hasStorySlug ? story.skipped : existing.skipped,
    items: hasItems ? story.items : existing.items,
    raw: { ...existingRaw, ...incomingRaw }
  };

  return replaceStoryById(state, story.storyID, merged, "Story sent");
}

function replaceStoryById(state: MosRundownEventState, storyID: string, story: MosRundownStory, action: string): MosRundownEventResult {
  const index = state.rundownStories.findIndex((entry) => entry.storyID === storyID || entry.storyID === story.storyID);
  const stories = [...state.rundownStories];
  if (index >= 0) {
    stories[index] = story;
  } else {
    stories.push(story);
  }

  return {
    ...state,
    rundownStories: stories,
    applied: true,
    description: `${action}: ${story.storySlug || story.storyID}`,
    error: ""
  };
}

function moveStory(state: MosRundownEventState, sourceId: string, targetId: string, source: string): MosRundownEventResult {
  if (!sourceId) {
    return withError(state, `${source} received without source storyID`);
  }

  const sourceIndex = state.rundownStories.findIndex((entry) => entry.storyID === sourceId);
  if (sourceIndex < 0) {
    return unchanged(state);
  }

  const stories = [...state.rundownStories];
  const [story] = stories.splice(sourceIndex, 1);
  const targetIndex = targetId ? stories.findIndex((entry) => entry.storyID === targetId) : -1;
  stories.splice(targetIndex >= 0 ? targetIndex : stories.length, 0, story);

  return {
    ...state,
    rundownStories: stories,
    applied: true,
    description: `Story moved: ${story.storySlug || story.storyID}`,
    error: ""
  };
}

function deleteStory(state: MosRundownEventState, sourceId: string, source: string): MosRundownEventResult {
  if (!sourceId) {
    return withError(state, `${source} received without source storyID`);
  }

  const stories = state.rundownStories.filter((entry) => entry.storyID !== sourceId);
  if (stories.length === state.rundownStories.length) {
    return unchanged(state);
  }

  return {
    ...state,
    rundownStories: stories,
    applied: true,
    description: `Story deleted: ${sourceId}`,
    error: ""
  };
}

function swapStories(state: MosRundownEventState, sourceId: string, targetId: string): MosRundownEventResult {
  const sourceIndex = state.rundownStories.findIndex((entry) => entry.storyID === sourceId);
  const targetIndex = state.rundownStories.findIndex((entry) => entry.storyID === targetId);
  if (sourceIndex < 0 || targetIndex < 0) {
    return unchanged(state);
  }

  const stories = [...state.rundownStories];
  [stories[sourceIndex], stories[targetIndex]] = [stories[targetIndex], stories[sourceIndex]];

  return {
    ...state,
    rundownStories: stories,
    applied: true,
    description: `Stories swapped: ${sourceId}, ${targetId}`,
    error: ""
  };
}

function sourceStory(actionPayload: Record<string, unknown> | null, deviceMosID: string): MosRundownStory | null {
  return normalizeRundownStory(asRecord(actionPayload?.element_source)?.story, deviceMosID);
}

function sourceStoryID(actionPayload: Record<string, unknown> | null): string {
  const source = asRecord(actionPayload?.element_source);
  return stringify(source?.storyID).trim() || stringify(asRecord(source?.story)?.storyID).trim();
}

function targetStoryID(actionPayload: Record<string, unknown> | null): string {
  return stringify(asRecord(actionPayload?.element_target)?.storyID).trim();
}

function storyIDs(payload: Record<string, unknown> | null): string[] {
  return toStoryIdArray(payload?.storyID);
}

function toStoryIdArray(value: unknown): string[] {
  const values = Array.isArray(value) ? value : [value];
  return values.flatMap((entry) => {
    const storyID = stringify(entry).trim();
    return storyID ? [storyID] : [];
  });
}

function isSelectedRundown(state: MosRundownEventState, roID: string): boolean {
  return Boolean(roID && state.selectedRundownId && state.selectedRundownId === roID);
}

function upsertRundown(rundowns: MosRundownSummary[], next: MosRundownSummary): MosRundownSummary[] {
  const index = rundowns.findIndex((rundown) => rundown.roID === next.roID);
  if (index < 0) {
    return [...rundowns, next];
  }

  return rundowns.map((rundown) => (rundown.roID === next.roID ? { ...rundown, ...next } : rundown));
}

function copyState(state: MosRundownEventState): MosRundownEventState {
  return {
    availableRundowns: [...state.availableRundowns],
    selectedRundownId: state.selectedRundownId,
    selectedRundownSlug: state.selectedRundownSlug,
    rundownStories: [...state.rundownStories],
    loadingRundownId: state.loadingRundownId
  };
}

function unchanged(state: MosRundownEventState): MosRundownEventResult {
  return {
    ...state,
    applied: false,
    description: "",
    error: ""
  };
}

function withError(state: MosRundownEventState, error: string): MosRundownEventResult {
  return {
    ...state,
    applied: false,
    description: "",
    error
  };
}
