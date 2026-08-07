import type { AppLogger } from "../logger.js";
import { buildHeartbeat, buildListMachInfo, buildRoAck, findRoID, getMosMessageID, getMosMessageType, parseMosXml } from "./mosXml.js";
import type { MosRouteResult, MosRouterOptions, MosWritableEndpoint } from "./mosTypes.js";

const RUNDOWN_MESSAGES_REQUIRING_ACK = new Set([
  "roCreate",
  "roReplace",
  "roMetadataReplace",
  "roDelete",
  "roReadyToAir",
  "roStoryAppend",
  "roStoryInsert",
  "roStoryReplace",
  "roStoryMove",
  "roStoryMoveMultiple",
  "roStorySwap",
  "roStoryDelete",
  "roItemInsert",
  "roItemReplace",
  "roItemMove",
  "roItemMoveMultiple",
  "roItemDelete",
  "roElementAction"
]);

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
      await this.logger.write("ERROR", "MOS parse failed", { endpoint: endpoint.name, rawXml, error: message }, "mos");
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

    await this.logger.write(
      "RX",
      `MOS ${messageType} on ${endpoint.name}`,
      {
        endpoint: endpoint.name,
        role: endpoint.role,
        rawXml,
        parsed,
        messageType,
        messageID,
        roID
      },
      "mos"
    );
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
      await this.logger.write("TX", "MOS heartbeat response", { endpoint: endpoint.name, sent }, "mos");
      this.recordTx(endpoint, "heartbeat", "", null, response);
    }

    if (messageType === "reqMachInfo") {
      const response = buildListMachInfo(this.options.settings());
      const sent = endpoint.send(response);
      await this.logger.write("TX", "MOS listMachInfo response", { endpoint: endpoint.name, sent }, "mos");
      this.recordTx(endpoint, "listMachInfo", "", null, response);
    }

    let ackSent = false;
    if (roID && RUNDOWN_MESSAGES_REQUIRING_ACK.has(messageType)) {
      const outgoingMessageID = Number(messageID) || this.options.nextMessageID();
      const response = buildRoAck(this.options.settings(), roID, outgoingMessageID);
      ackSent = endpoint.send(response);
      await this.logger.write(
        "TX",
        "MOS roAck response",
        {
          endpoint: endpoint.name,
          roID,
          messageID: outgoingMessageID,
          sent: ackSent
        },
        "mos"
      );
      this.recordTx(endpoint, "roAck", String(outgoingMessageID), roID, response);
    }

    if (messageType === "unknown") {
      await this.logger.write("WARN", "Unknown MOS message", { endpoint: endpoint.name, parsed, roID, ackSent }, "mos");
    }

    return {
      messageType,
      messageID,
      roID,
      ackSent,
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
