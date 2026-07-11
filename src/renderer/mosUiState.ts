import type { MosStatus } from "../shared/types.js";

export type MosIndicatorState = "ok" | "error" | "disabled";

export interface MosUiState {
  active: boolean;
  indicatorState: MosIndicatorState;
  hasError: boolean;
  title: string;
  label: string;
}

export function deriveMosUiState(mos: MosStatus): MosUiState {
  const endpointStates = [mos.mediaClient.state, mos.mediaListener.state, mos.rundownClient.state, mos.rundownListener.state];
  const rundownStates = [mos.rundownClient.state, mos.rundownListener.state];
  const active = endpointStates.some((state) => state === "connected" || state === "connecting");
  const rundownActive = rundownStates.some((state) => state === "connected" || state === "connecting");
  const hasError = endpointStates.some((state) => state === "error") || Boolean(mos.lastError);
  const hasRundownMessage = Boolean(mos.lastRundownReceivedAt);
  const indicatorState = hasError ? "error" : rundownActive && hasRundownMessage ? "ok" : "disabled";
  const title = mos.lastError || mos.lastRundownReceivedType || mos.lastReceivedType || "MOS";

  return {
    active,
    indicatorState,
    hasError,
    title,
    label: "MOS"
  };
}
