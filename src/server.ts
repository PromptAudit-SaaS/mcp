import { unshield, type MaskCategory } from "./shield/index";
import { transformSerializedJson } from "./shield/tool-calls";
import { customTerms, maskInput, TERM_LIMITS } from "./masking";

export const VERSION = "0.1.4";
export const LIMITS = { sessionTtlMs: 60 * 60 * 1000, sessions: 500, text: 1_000_000, storedCharacters: 8_000_000 } as const;
export const MAX_RPC_CHARACTERS = LIMITS.text * 6 + 16_384;
interface Session { map: Map<string, string>; expires: number; size: number }
const sessions = new Map<string, Session>();
let storedCharacters = 0;
function remove(id: string): void {
  const session = sessions.get(id);
  if (session) { storedCharacters -= session.size; session.map.clear(); sessions.delete(id); }
}
function prune(): void {
  for (const [id, session] of sessions) if (session.expires <= Date.now()) remove(id);
}
// Clearing references is best-effort; JavaScript does not guarantee physical memory erasure.
export function clearSessions(): void {
  for (const id of sessions.keys()) remove(id);
}

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function text(value: unknown, field: string, max: number = LIMITS.text): string {
  if (typeof value !== "string" || value.length > max) throw new Error(`Invalid field: ${field}.`);
  return value;
}
const summary = (counts: Partial<Record<MaskCategory, number>>) =>
  Object.entries(counts).map(([key, count]) => `${key}: ${count}`).join(", ") || "none";

const termsSchema = { type: "array", maxItems: TERM_LIMITS.count, items: { type: "string", minLength: 1, maxLength: TERM_LIMITS.length }, description: "Custom terms for this call only; up to 1000 terms of 1–256 UTF-16 code units each. Whole words, case-insensitive; no regular expressions." };

export const TOOLS = [
  {
    name: "mask_text",
    description: "Locally masks explicitly supplied text with placeholders. Pattern-based, no automatic interception. Originals remain in the local process until session expiry; output contains masked text, categories and a session reference, not the mapping.",
    inputSchema: { type: "object", properties: { text: { type: "string", maxLength: LIMITS.text, description: "Plaintext to mask. Only this text is processed; the package itself makes no network calls. The calling client may already have received the input." }, custom_terms: termsSchema }, required: ["text"], additionalProperties: false },
    annotations: { title: "Mask text", readOnlyHint: true, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
  {
    name: "scan_text",
    description: "Counts detected sensitive categories in supplied text without returning matched values. Does not retain mappings; no guarantee that undetected secrets are absent.",
    inputSchema: { type: "object", properties: { text: { type: "string", maxLength: LIMITS.text, description: "Plaintext to scan only. The response contains categories and counts, not matched values." }, custom_terms: termsSchema }, required: ["text"], additionalProperties: false },
    annotations: { title: "Scan text", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: "restore_text",
    description: "Restores originals for a valid local session. WARNING: output contains originals visible to the calling client and potentially its model. For exclusively local restoration, use the Shield library outside the model context.",
    inputSchema: { type: "object", properties: { text: { type: "string", maxLength: LIMITS.text, description: "Masked text with placeholders from an earlier mask_text result." }, session_id: { type: "string", maxLength: 64, description: "Session reference from that mask_text result; valid only in the local process, expires at most 60 minutes after creation." } }, required: ["text", "session_id"], additionalProperties: false },
    annotations: { title: "Restore originals", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
] as const;

const JSON_TOOLS = [
  {
    name: "mask_json",
    description: "Locally masks string values in explicitly supplied JSON. Keys, number lexemes and structure stay unchanged and unprotected; invalid or excessively nested JSON is rejected.",
    inputSchema: { type: "object", properties: { json: { type: "string", maxLength: LIMITS.text, description: "Serialized JSON, not an object; only string values are masked. Do not place secrets in keys or numbers." }, custom_terms: termsSchema }, required: ["json"], additionalProperties: false },
    annotations: { title: "Mask JSON values", readOnlyHint: true, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
  {
    name: "restore_json",
    description: "Restores JSON string values with correct escaping. WARNING: originals become visible to the client and potentially its model.",
    inputSchema: { type: "object", properties: { json: { type: "string", maxLength: LIMITS.text, description: "Valid serialized JSON with placeholders; keys and numbers stay unchanged." }, session_id: { type: "string", maxLength: 64, description: "Local session reference; expires no later than 60 minutes after creation." } }, required: ["json", "session_id"], additionalProperties: false },
    annotations: { title: "Restore JSON originals", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
] as const;

export const ALL_TOOLS = [...TOOLS, ...JSON_TOOLS] as const;

export interface ToolResult {
  content: { type: "text"; text: string }[];
  isError?: boolean;
  structuredContent?: { masked?: string; session_id?: string; counts: Partial<Record<MaskCategory, number>>; clean?: boolean };
}
const failure = (message: string): ToolResult => ({ isError: true, content: [{ type: "text", text: message }] });

export function callTool(name: string, input: unknown): ToolResult {
  prune();
  if (!ALL_TOOLS.some((tool) => tool.name === name)) return failure("Unknown tool.");
  const json = name === "mask_json" || name === "restore_json";
  const restoring = name === "restore_text" || name === "restore_json";
  const field = json ? "json" : "text";
  const fields = restoring ? [field, "session_id"] : [field, "custom_terms"];
  if (!object(input) || Object.keys(input).some((key) => !fields.includes(key))) return failure("Invalid tool arguments.");
  try {
    const source = text(input[field], field);
    if (restoring) {
      const session = sessions.get(text(input["session_id"], "session_id", 64));
      if (!session) return failure("Unknown or expired session.");
      const restored = json ? transformSerializedJson(source, value => unshield(value, session.map)) : unshield(source, session.map);
      return { content: [{ type: "text", text: restored }] };
    }
    const result = maskInput(source, json, customTerms(input["custom_terms"]));
    if (name === "scan_text") {
      result.map.clear();
      return { content: [{ type: "text", text: `Detected: ${summary(result.counts)}` }], structuredContent: { counts: result.counts, clean: Object.keys(result.counts).length === 0 } };
    }
    const size = [...result.map].reduce((sum, [key, value]) => sum + key.length + value.length, 0);
    while (sessions.size >= LIMITS.sessions || storedCharacters + size > LIMITS.storedCharacters) {
      const oldest = sessions.keys().next().value;
      if (oldest === undefined) return failure("Local memory limit reached.");
      remove(oldest);
    }
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    const id = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
    sessions.set(id, { map: result.map, expires: Date.now() + LIMITS.sessionTtlMs, size });
    storedCharacters += size;
    return { content: [{ type: "text", text: result.masked }], structuredContent: { masked: result.masked, session_id: id, counts: result.counts } };
  } catch { return failure("Invalid input or local processing failed."); }
}

export interface RpcReply { jsonrpc: "2.0"; id: string | number | null; result?: Record<string, unknown> | ToolResult; error?: { code: number; message: string } }
export function handle(input: unknown): RpcReply | null {
  const valid = object(input) && input["jsonrpc"] === "2.0" && typeof input["method"] === "string" &&
    (input["id"] === undefined || input["id"] === null || typeof input["id"] === "string" || (typeof input["id"] === "number" && Number.isFinite(input["id"]))) &&
    (input["params"] === undefined || object(input["params"]));
  if (!valid) return { jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid JSON-RPC request." } };
  if (input["id"] === undefined) return null;
  const id = input["id"] as string | number | null;
  const ok = (result: RpcReply["result"]): RpcReply => ({ jsonrpc: "2.0", id, ...(result ? { result } : {}) });
  const params = object(input["params"]) ? input["params"] : {};
  switch (input["method"]) {
    case "initialize": {
      const requested = params["protocolVersion"];
      const versions = ["2024-11-05", "2025-03-26", "2025-06-18"];
      return ok({ protocolVersion: typeof requested === "string" && versions.includes(requested) ? requested : "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "promptaudit", title: "PromptAudit Shield", version: VERSION }, instructions: "Only explicitly supplied content is masked; no automatic interception. restore_text and restore_json return originals to the calling client. Sessions expire within 60 minutes after creation or earlier on memory eviction." });
    }
    case "ping": return ok({});
    case "tools/list": return ok({ tools: ALL_TOOLS });
    case "tools/call":
      if (typeof params["name"] !== "string") return { jsonrpc: "2.0", id, error: { code: -32602, message: "Tool name missing." } };
      return ok(callTool(params["name"], params["arguments"] ?? {}));
    default: return { jsonrpc: "2.0", id, error: { code: -32601, message: "Unknown method." } };
  }
}
