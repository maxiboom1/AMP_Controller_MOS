import type { AppLogger } from "../logger.js";
import {
  buildHeartbeat,
  buildListMachInfo,
  buildRoAck,
  findRoID,
  getMosMessageID,
  getMosMessageType,
  getRoAckDetails,
  parseMosXml
} from "./mosXml.js";
import type { MosRouteResult, MosRouterOptions, MosWritableEndpoint } from "./mosTypes.js";

export class MosRouter {
  constructor(
    private logger: AppLogger,
    private options: MosRouterOptions
  ) {}

  async route(rawXml: string, endpoint: MosWritableEndpoint): Promise<MosRouteResult> {
    let parsed: unknown;

    try {
      parsed = parseMosXml(rawXml);
    } catch (error) {
      const message = error instanceof Error ? error.message : "MOS XML parse failed";
      await this.logger.write("ERROR", "MOS parse failed", { endpoint: endpoint.name, rawXml, error: message });
      return {
        messageType: "parse-error",
        messageID: "",
        roID: null,
        ackSent: false,
        error: message
      };
    }

    const messageType = getMosMessageType(parsed);
    const messageID = getMosMessageID(parsed);
    const roID = findRoID(parsed);
    const ack = messageType === "roAck" ? getRoAckDetails(parsed) : null;

    await this.logger.write("RX", `MOS ${messageType} on ${endpoint.name}`, {
      endpoint: endpoint.name,
      role: endpoint.role,
      rawXml,
      parsed,
      messageType,
      messageID,
      roID
    });
    this.options.recordDebug({
      direction: "RX",
      endpoint: endpoint.name,
      messageType,
      messageID,
      roID,
      rawXml
    });

    if (messageType === "heartbeat" && this.options.settings().replyToHeartbeats) {
      const response = buildHeartbeat(this.options.settings());
      const sent = endpoint.send(response);
      await this.logger.write("TX", "MOS heartbeat response", { endpoint: endpoint.name, sent });
      this.recordTx(endpoint, "heartbeat", "", null, response);
    }

    if (messageType === "reqMachInfo") {
      const response = buildListMachInfo(this.options.settings());
      const sent = endpoint.send(response);
      await this.logger.write("TX", "MOS listMachInfo response", { endpoint: endpoint.name, sent });
      this.recordTx(endpoint, "listMachInfo", "", null, response);
    }

    let ackSent = false;
    if (roID) {
      const outgoingMessageID = this.options.nextMessageID();
      const response = buildRoAck(this.options.settings(), roID, outgoingMessageID);
      ackSent = endpoint.send(response);
      await this.logger.write("TX", "MOS roAck response", {
        endpoint: endpoint.name,
        roID,
        messageID: outgoingMessageID,
        sent: ackSent
      });
      this.recordTx(endpoint, "roAck", String(outgoingMessageID), roID, response);
    }

    if (messageType === "unknown") {
      await this.logger.write("WARN", "Unknown MOS message", { endpoint: endpoint.name, parsed, roID, ackSent });
    }

    return {
      messageType,
      messageID,
      roID,
      ackSent,
      ...(ack ? { ackStatus: ack.status, ackDescription: ack.description } : {}),
      parsed
    };
  }

  private recordTx(endpoint: MosWritableEndpoint, messageType: string, messageID: string, roID: string | null, rawXml: string): void {
    this.options.recordDebug({
      direction: "TX",
      endpoint: endpoint.name,
      messageType,
      messageID,
      roID,
      rawXml
    });
  }
}
