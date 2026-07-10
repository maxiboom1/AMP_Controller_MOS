import type { ConnectionState, MosDebugEntry, MosSettings } from "../../shared/types.js";

export type MosEndpointName = "mediaClient" | "mediaListener" | "rundownClient" | "rundownListener";

export type MosEndpointRole = "client" | "listener";

export interface MosEndpointStatusUpdate {
  name: MosEndpointName;
  state: ConnectionState;
  lastMessage: string;
}

export interface MosWritableEndpoint {
  name: MosEndpointName;
  role: MosEndpointRole;
  send: (rawXml: string) => boolean;
}

export interface MosRouteResult {
  messageType: string;
  messageID: string;
  roID: string | null;
  ackSent: boolean;
  parsed?: unknown;
  error?: string;
}

export interface MosRouterOptions {
  settings: () => MosSettings;
  nextMessageID: () => number;
  recordDebug: (entry: Omit<MosDebugEntry, "id" | "at">) => void;
}
