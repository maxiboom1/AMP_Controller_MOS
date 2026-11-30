import { XMLParser } from "fast-xml-parser";
import type { MosSettings } from "../../shared/types.js";

const parserOptions = {
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  allowBooleanAttributes: true,
  ignoreEmptyString: false,
  processEntities: true,
  parseTagValue: true
} as unknown as ConstructorParameters<typeof XMLParser>[0];

const parser = new XMLParser(parserOptions);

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
