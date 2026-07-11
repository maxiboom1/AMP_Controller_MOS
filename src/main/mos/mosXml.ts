import { XMLBuilder, XMLParser } from "fast-xml-parser";
import type { ChannelId, MosRundownStory, MosSettings, VtrStoryStatus } from "../../shared/types.js";

const parserOptions = {
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  allowBooleanAttributes: true,
  ignoreEmptyString: false,
  processEntities: true,
  parseTagValue: true
} as unknown as ConstructorParameters<typeof XMLParser>[0];

const parser = new XMLParser(parserOptions);
const builder = new XMLBuilder({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  suppressEmptyNode: false,
  format: true
});

const orderedParserOptions = {
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  preserveOrder: true,
  trimValues: false,
  parseTagValue: false,
  processEntities: true
} as unknown as ConstructorParameters<typeof XMLParser>[0];

const orderedParser = new XMLParser(orderedParserOptions);
const orderedBuilder = new XMLBuilder({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  preserveOrder: true,
  suppressEmptyNode: false,
  format: true
});

const MOS_HEADER_KEYS = new Set(["mosID", "ncsID", "messageID"]);

export function parseMosXml(raw: string): unknown {
  return parser.parse(raw);
}

export function getMosMessageType(parsed: unknown): string {
  const mos = getMosRoot(parsed);
  if (!mos) {
    return "unknown";
  }

  return Object.keys(mos).find((key) => !MOS_HEADER_KEYS.has(key)) ?? "unknown";
}

export function getMosMessageID(parsed: unknown): string {
  const mos = getMosRoot(parsed);
  return stringifyValue(mos?.messageID);
}

export function findRoID(parsed: unknown): string | null {
  return findKeyValue(parsed, "roID");
}

export function getRoAckDetails(parsed: unknown): { status: string; description: string; accepted: boolean } {
  const roAck = asRecord(getMosRoot(parsed)?.roAck);
  const status = stringifyValue(roAck?.roStatus).trim();
  const description = stringifyValue(roAck?.statusDescription).trim();
  return {
    status,
    description,
    accepted: !status.toUpperCase().startsWith("NACK")
  };
}

export function extractRoStorySendXml(rawXml: string): string | null {
  const root = orderedRoot(rawXml);
  const mos = findOrderedNode(root, "mos");
  const roStorySend = mos ? findOrderedNode(orderedChildren(mos, "mos"), "roStorySend") : null;
  return roStorySend ? orderedBuilder.build([roStorySend]) : null;
}

export function buildHeartbeat(settings: MosSettings): string {
  return `<mos>
  <mosID>${escapeXml(settings.mosID)}</mosID>
  <ncsID>${escapeXml(settings.ncsID)}</ncsID>
  <heartbeat>
    <time>${new Date().toISOString()}</time>
  </heartbeat>
</mos>`;
}

export function buildListMachInfo(settings: MosSettings): string {
  return `<mos>
  <mosID>${escapeXml(settings.mosID)}</mosID>
  <ncsID>${escapeXml(settings.ncsID)}</ncsID>
  <listMachInfo>
    <manufacturer>IO Systems</manufacturer>
    <model>TRIA AMP Controller</model>
    <hwRev>1</hwRev>
    <swRev>1</swRev>
    <DOM>2026-07-09</DOM>
    <SN>${escapeXml(settings.mosID)}</SN>
    <ID>${escapeXml(settings.mosID)}</ID>
    <time>${new Date().toISOString()}</time>
    <opTime>0</opTime>
  </listMachInfo>
</mos>`;
}

export function buildRoAck(settings: MosSettings, roID: string, messageID: number): string {
  return `<mos>
  <mosID>${escapeXml(settings.mosID)}</mosID>
  <ncsID>${escapeXml(settings.ncsID)}</ncsID>
  <messageID>${messageID}</messageID>
  <roAck>
    <roID>${escapeXml(roID)}</roID>
  </roAck>
</mos>`;
}

export function buildRoReqAll(settings: MosSettings, messageID: number): string {
  return `<mos>
  <mosID>${escapeXml(settings.mosID)}</mosID>
  <ncsID>${escapeXml(settings.ncsID)}</ncsID>
  <messageID>${messageID}</messageID>
  <roReqAll/>
</mos>`;
}

export function buildRoReq(settings: MosSettings, roID: string, messageID: number): string {
  return `<mos>
  <mosID>${escapeXml(settings.mosID)}</mosID>
  <ncsID>${escapeXml(settings.ncsID)}</ncsID>
  <messageID>${messageID}</messageID>
  <roReq>
    <roID>${escapeXml(roID)}</roID>
  </roReq>
</mos>`;
}

export function buildRoStoryReplace(
  settings: MosSettings,
  roID: string,
  story: MosRundownStory,
  channel: ChannelId,
  messageID: number
): string {
  const storyPayload = storyPayloadWithColumn(story, "col17", channel);
  return builder.build({
    mos: {
      mosID: settings.mosID,
      ncsID: settings.ncsID,
      messageID,
      roStoryReplace: {
        roID,
        storyID: story.storyID,
        story: storyPayload
      }
    }
  });
}

export function buildRoReqStoryStatusUpdate(
  settings: MosSettings,
  roID: string,
  story: MosRundownStory,
  status: VtrStoryStatus,
  messageID: number
): string {
  if (!story.rawStorySendXml) {
    throw new Error("Cannot update VTR status without a full roStorySend payload");
  }

  const roStorySend = findOrderedNode(orderedRoot(story.rawStorySendXml), "roStorySend");
  if (!roStorySend) {
    throw new Error("Cannot update VTR status: invalid roStorySend payload");
  }

  setOrderedText(roStorySend, "roID", roID);
  setStoryStatusColumn(roStorySend, status);

  return orderedBuilder.build([
    {
      mos: [
        orderedTextNode("mosID", settings.mosID),
        orderedTextNode("ncsID", settings.ncsID),
        orderedTextNode("messageID", String(messageID)),
        {
          roReqStoryAction: [roStorySend],
          ":@": {
            "@_operation": "UPDATE",
            "@_leaseLock": "2",
            "@_username": "octopus"
          }
        }
      ]
    }
  ]);
}

function getMosRoot(parsed: unknown): Record<string, unknown> | null {
  if (!parsed || typeof parsed !== "object") {
    return null;
  }

  const root = parsed as Record<string, unknown>;
  return root.mos && typeof root.mos === "object" ? (root.mos as Record<string, unknown>) : null;
}

function findKeyValue(value: unknown, key: string): string | null {
  if (!value || typeof value !== "object") {
    return null;
  }

  if (Array.isArray(value)) {
    for (const entry of value) {
      const found = findKeyValue(entry, key);
      if (found) {
        return found;
      }
    }
    return null;
  }

  const record = value as Record<string, unknown>;
  if (Object.prototype.hasOwnProperty.call(record, key)) {
    const found = stringifyValue(record[key]).trim();
    if (found) {
      return found;
    }
  }

  for (const entry of Object.values(record)) {
    const found = findKeyValue(entry, key);
    if (found) {
      return found;
    }
  }

  return null;
}

function stringifyValue(value: unknown): string {
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  return "";
}

function escapeXml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}

function storyPayloadWithColumn(story: MosRundownStory, columnKey: string, value: string, columnName?: string): Record<string, unknown> {
  const payload = cloneStoryPayload(story);
  payload.storyID = payload.storyID || story.storyID;
  payload.storySlug = payload.storySlug ?? story.storySlug;
  payload.storyNum = payload.storyNum ?? story.storyNum;

  const metadata = ensureStoryExtraMetadata(payload);
  const mosPayload = ensureRecord(metadata, "mosPayload");
  const extra = ensureRecord(mosPayload, "octext_payloadStoryExtra");
  const cols = ensureRecord(extra, "cols");
  const existing = asRecord(cols[columnKey]);
  cols[columnKey] = existing
    ? { ...existing, ...(columnName ? { "@_name": columnName } : {}), "#text": value }
    : columnName
      ? { "@_name": columnName, "#text": value }
      : value;
  return payload;
}

function cloneStoryPayload(story: MosRundownStory): Record<string, unknown> {
  if (story.raw && typeof story.raw === "object" && !Array.isArray(story.raw)) {
    return JSON.parse(JSON.stringify(story.raw)) as Record<string, unknown>;
  }
  return {};
}

type OrderedNode = Record<string, unknown>;

function orderedRoot(rawXml: string): OrderedNode[] {
  const parsed = orderedParser.parse(rawXml);
  return Array.isArray(parsed) ? (parsed as OrderedNode[]) : [];
}

function orderedChildren(node: OrderedNode, key: string): OrderedNode[] {
  const children = node[key];
  return Array.isArray(children) ? (children as OrderedNode[]) : [];
}

function findOrderedNode(nodes: OrderedNode[], key: string): OrderedNode | null {
  return nodes.find((node) => Object.prototype.hasOwnProperty.call(node, key)) ?? null;
}

function orderedText(node: OrderedNode, key: string): string {
  const child = findOrderedNode(orderedChildren(node, key), "#text");
  return child ? stringifyValue(child["#text"]) : "";
}

function orderedTextNode(key: string, value: string): OrderedNode {
  return { [key]: [{ "#text": value }] };
}

function setOrderedText(node: OrderedNode, key: string, value: string): void {
  const children = orderedChildren(node, key);
  const existing = findOrderedNode(children, "#text");
  if (existing) {
    existing["#text"] = value;
    return;
  }

  const replacement = orderedTextNode(key, value);
  const parentChildren = Object.values(node).find(Array.isArray) as OrderedNode[] | undefined;
  const index = parentChildren?.findIndex((entry) => Object.prototype.hasOwnProperty.call(entry, key)) ?? -1;
  if (parentChildren && index >= 0) {
    parentChildren[index] = replacement;
  }
}

function setStoryStatusColumn(roStorySend: OrderedNode, status: VtrStoryStatus): void {
  const storyChildren = orderedChildren(roStorySend, "roStorySend");
  let extraMetadata = storyChildren.find((node) => {
    if (!Object.prototype.hasOwnProperty.call(node, "mosExternalMetadata")) {
      return false;
    }
    const schema = findOrderedNode(orderedChildren(node, "mosExternalMetadata"), "mosSchema");
    return schema ? orderedText(schema, "mosSchema").toLowerCase() === "octopus://story/extra" : false;
  });

  if (!extraMetadata) {
    extraMetadata = {
      mosExternalMetadata: [
        orderedTextNode("mosScope", "story"),
        orderedTextNode("mosSchema", "octopus://STORY/EXTRA"),
        {
          mosPayload: [
            {
              octext_payloadStoryExtra: [
                {
                  cols: []
                }
              ]
            }
          ]
        }
      ]
    };
    storyChildren.push(extraMetadata);
  }

  const metadataChildren = orderedChildren(extraMetadata, "mosExternalMetadata");
  const mosPayload = findOrderedNode(metadataChildren, "mosPayload");
  const extra = mosPayload ? findOrderedNode(orderedChildren(mosPayload, "mosPayload"), "octext_payloadStoryExtra") : null;
  const cols = extra ? findOrderedNode(orderedChildren(extra, "octext_payloadStoryExtra"), "cols") : null;
  if (!cols) {
    throw new Error("Cannot update VTR status: invalid Octopus story metadata");
  }

  const columnChildren = orderedChildren(cols, "cols");
  const existing = findOrderedNode(columnChildren, "col19");
  if (existing) {
    existing.col19 = [{ "#text": status }];
    existing[":@"] = { "@_name": "VTR_STATUS" };
    return;
  }

  columnChildren.push({
    col19: [{ "#text": status }],
    ":@": { "@_name": "VTR_STATUS" }
  });
}

function ensureRecord(record: Record<string, unknown>, key: string): Record<string, unknown> {
  const value = record[key];
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  const next: Record<string, unknown> = {};
  record[key] = next;
  return next;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function ensureStoryExtraMetadata(payload: Record<string, unknown>): Record<string, unknown> {
  const metadataEntries = Array.isArray(payload.mosExternalMetadata)
    ? payload.mosExternalMetadata
    : payload.mosExternalMetadata === undefined
      ? []
      : [payload.mosExternalMetadata];

  const existing = metadataEntries
    .map((entry) => asRecord(entry))
    .find((entry) => {
      const schema = stringifyValue(entry?.mosSchema).toLowerCase();
      return schema === "octopus://story/extra" || Boolean(asRecord(asRecord(entry?.mosPayload)?.octext_payloadStoryExtra));
    });

  if (existing) {
    payload.mosExternalMetadata = Array.isArray(payload.mosExternalMetadata) ? metadataEntries : existing;
    return existing;
  }

  const next = {
    mosScope: "story",
    mosSchema: "octopus://STORY/EXTRA",
    mosPayload: {
      octext_payloadStoryExtra: {
        cols: {}
      }
    }
  };

  if (Array.isArray(payload.mosExternalMetadata)) {
    payload.mosExternalMetadata = [...metadataEntries, next];
  } else if (payload.mosExternalMetadata === undefined) {
    payload.mosExternalMetadata = next;
  } else {
    payload.mosExternalMetadata = [...metadataEntries, next];
  }
  return next;
}
