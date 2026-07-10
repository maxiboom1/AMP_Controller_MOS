import type { MosRundownStory, MosRundownSummary } from "../../shared/types.js";
import { asRecord, mosRoot, normalizeRundownStory, stringify } from "./mosRundownParser.js";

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
  receivedAt = new Date().toISOString()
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
    return applyRundownDelete(next, mos.roDelete);
  }

  if (messageType === "roMetadataReplace") {
    return applyRundownMetadataReplace(next, mos.roMetadataReplace);
  }

  if (messageType === "roStorySend") {
    return applyStorySend(next, mos.roStorySend);
  }

  if (messageType === "roElementAction") {
    return applyElementAction(next, mos.roElementAction);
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
    availableRundowns: upsertRundown(state.availableRundowns, { roID, roSlug, receivedAt }),
    applied: true,
    description: `Rundown created: ${roSlug}`,
    error: ""
  };
}

function applyRundownDelete(state: MosRundownEventState, payload: unknown): MosRundownEventResult {
  const roID = stringify(asRecord(payload)?.roID).trim();
  if (!roID) {
    return withError(state, "roDelete received without roID");
  }

  const selectedDeleted = state.selectedRundownId === roID;
  return {
    ...state,
    availableRundowns: state.availableRundowns.filter((rundown) => rundown.roID !== roID),
    selectedRundownId: selectedDeleted ? "" : state.selectedRundownId,
    selectedRundownSlug: selectedDeleted ? "" : state.selectedRundownSlug,
    rundownStories: selectedDeleted ? [] : state.rundownStories,
    loadingRundownId: state.loadingRundownId === roID ? "" : state.loadingRundownId,
    applied: true,
    description: `Rundown deleted: ${roID}`,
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

function applyStorySend(state: MosRundownEventState, payload: unknown): MosRundownEventResult {
  const record = asRecord(payload);
  const roID = stringify(record?.roID).trim();
  if (!isSelectedRundown(state, roID)) {
    return unchanged(state);
  }

  const story = normalizeRundownStory(record?.story);
  if (!story) {
    return unchanged(state);
  }

  return replaceOrAppendStory(state, story, "Story sent");
}

function applyElementAction(state: MosRundownEventState, payload: unknown): MosRundownEventResult {
  const actionPayload = asRecord(payload);
  const roID = stringify(actionPayload?.roID).trim();
  if (!isSelectedRundown(state, roID)) {
    return unchanged(state);
  }

  const action = stringify(actionPayload?.["@_operation"] ?? actionPayload?._operation)
    .trim()
    .toUpperCase() as ElementAction;
  if (action === "INSERT") {
    return insertStory(state, sourceStory(actionPayload), targetStoryID(actionPayload));
  }
  if (action === "REPLACE") {
    const story = sourceStory(actionPayload);
    return story
      ? replaceOrAppendStory(state, story, "Story replaced")
      : withError(state, "roElementAction REPLACE received without source story");
  }
  if (action === "MOVE") {
    return moveStory(state, sourceStoryID(actionPayload), targetStoryID(actionPayload));
  }
  if (action === "DELETE") {
    return deleteStory(state, sourceStoryID(actionPayload));
  }
  if (action === "SWAP") {
    return swapStories(state, sourceStoryID(actionPayload), targetStoryID(actionPayload));
  }

  return unchanged(state);
}

function insertStory(state: MosRundownEventState, story: MosRundownStory | null, targetId: string): MosRundownEventResult {
  if (!story) {
    return withError(state, "roElementAction INSERT received without source story");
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
  const index = state.rundownStories.findIndex((entry) => entry.storyID === story.storyID);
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

function moveStory(state: MosRundownEventState, sourceId: string, targetId: string): MosRundownEventResult {
  if (!sourceId) {
    return withError(state, "roElementAction MOVE received without source storyID");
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

function deleteStory(state: MosRundownEventState, sourceId: string): MosRundownEventResult {
  if (!sourceId) {
    return withError(state, "roElementAction DELETE received without source storyID");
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

function sourceStory(actionPayload: Record<string, unknown> | null): MosRundownStory | null {
  return normalizeRundownStory(asRecord(actionPayload?.element_source)?.story);
}

function sourceStoryID(actionPayload: Record<string, unknown> | null): string {
  const source = asRecord(actionPayload?.element_source);
  return stringify(source?.storyID).trim() || stringify(asRecord(source?.story)?.storyID).trim();
}

function targetStoryID(actionPayload: Record<string, unknown> | null): string {
  return stringify(asRecord(actionPayload?.element_target)?.storyID).trim();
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
