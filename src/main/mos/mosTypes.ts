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
  ackStatus?: string;
  ackDescription?: string;
  parsed?: unknown;
  error?: string;
}

export interface MosRoAck {
  messageID: string;
  roID: string | null;
  accepted: boolean;
  status: string;
  description: string;
}

export interface MosRouterOptions {
  settings: () => MosSettings;
  nextMessageID: () => number;
  recordDebug: (entry: Omit<MosDebugEntry, "id" | "at">) => void;
}
