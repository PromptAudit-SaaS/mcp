import { randomBytes } from "node:crypto";
import { unshield, type MaskCategory } from "./shield/index";
import { transformSerializedJson } from "./shield/tool-calls";
import { customTerms, maskInput, TERM_LIMITS } from "./masking";
import { FILE_LIMITS, FileError, maskFileText, readWorkspaceFile, workspaceRoot, type FileFormat } from "./file";

export const VERSION = "0.2.0";
export const LIMITS = { sessionTtlMs: 60 * 60 * 1000, sessions: 500, text: 1_000_000, restored: 2_000_000, storedCharacters: 8_000_000 } as const;
export const MAX_RPC_CHARACTERS = LIMITS.text * 6 + 16_384;
interface Session { map: Map<string, string>; expires: number; size: number; timer: ReturnType<typeof setTimeout> }
/** Size refusals carry a fixed, value-free message that may be shown to the caller. */
class LimitError extends Error {}
const sessions = new Map<string, Session>();
let storedCharacters = 0;
function remove(id: string): void {
  const session = sessions.get(id);
  if (session) { clearTimeout(session.timer); storedCharacters -= session.size; session.map.clear(); sessions.delete(id); }
}
function prune(): void {
  for (const [id, session] of sessions) if (session.expires <= Date.now()) remove(id);
}
// Clearing references is best-effort; JavaScript does not guarantee physical memory erasure.
export function clearSessions(): void {
  for (const id of sessions.keys()) remove(id);
}

/** File tools are off unless a project directory is named explicitly; there is no start-directory fallback. */
const files: { root: string | undefined } = { root: undefined };
export function configureFiles(options: { enabled?: boolean; root?: string }): void {
  // The directory is validated even when the tools are switched off, so a wrong --root never passes silently.
  const root = options.root === undefined ? undefined : workspaceRoot(options.root);
  files.root = options.enabled === false ? undefined : root;
}

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function text(value: unknown, field: string, max: number = LIMITS.text): string {
  if (typeof value !== "string" || value.length > max) throw new Error(`Invalid field: ${field}.`);
  return value;
}
const PLACEHOLDER = /\[[A-Z_]+_\d+\]/g;
/** Restores one text span only after its restored size is known to fit the remaining output budget. */
function restoreBounded(value: string, map: Map<string, string>, budget: { used: number }, json: boolean): string {
  let growth = 0;
  for (const match of value.matchAll(PLACEHOLDER)) {
    const original = map.get(match[0]);
    if (original !== undefined) growth += original.length - match[0].length;
    if (budget.used + growth > LIMITS.restored) throw new LimitError("Restored output exceeds the size limit.");
  }
  const restored = unshield(value, map);
  // JSON string values grow again when escaped; the escaped form is what reaches the output.
  budget.used += json ? JSON.stringify(restored).length - 2 - value.length : growth;
  if (budget.used > LIMITS.restored) throw new LimitError("Restored output exceeds the size limit.");
  return restored;
}
const summary = (counts: Partial<Record<MaskCategory, number>>) =>
  Object.entries(counts).map(([key, count]) => `${key}: ${count}`).join(", ") || "none";

const termsSchema = { type: "array", maxItems: TERM_LIMITS.count, items: { type: "string", minLength: 1, maxLength: TERM_LIMITS.length }, description: "Custom terms for this call only; up to 1000 terms of 1–256 UTF-16 code units each. Whole words, case-insensitive; no regular expressions." };
const sessionNote = "The returned session_id is valid only in this local server process and expires at most 60 minutes after creation; keep it to restore the placeholders.";
const pathSchema = { type: "string", minLength: 1, maxLength: FILE_LIMITS.path, description: "File path relative to the project directory the server was started with (--root). Paths outside it, symbolic links, directories, non-UTF-8 files and files above 1 MB are refused." };

export const TOOLS = [
  {
    name: "mask_text",
    description: `Locally masks explicitly supplied text with placeholders. Pattern-based, no automatic interception. Originals remain in the local process until session expiry; output contains masked text, categories and a session reference, not the mapping. ${sessionNote}`,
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
    inputSchema: { type: "object", properties: { text: { type: "string", maxLength: LIMITS.text, description: "Masked text with placeholders from an earlier mask_text or mask_file result." }, session_id: { type: "string", maxLength: 64, description: "Session reference from that result; valid only in the local process, expires at most 60 minutes after creation." } }, required: ["text", "session_id"], additionalProperties: false },
    annotations: { title: "Restore originals", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
] as const;

const JSON_TOOLS = [
  {
    name: "mask_json",
    description: `Locally masks string values in explicitly supplied JSON. Keys, number lexemes and structure stay unchanged and unprotected; invalid or excessively nested JSON is rejected. ${sessionNote}`,
    inputSchema: { type: "object", properties: { json: { type: "string", maxLength: LIMITS.text, description: "Serialized JSON, not an object; only string values are masked. Do not place secrets in keys or numbers." }, custom_terms: termsSchema }, required: ["json"], additionalProperties: false },
    annotations: { title: "Mask JSON values", readOnlyHint: true, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
  {
    name: "restore_json",
    description: "Restores JSON string values with correct escaping. WARNING: originals become visible to the client and potentially its model.",
    inputSchema: { type: "object", properties: { json: { type: "string", maxLength: LIMITS.text, description: "Valid serialized JSON with placeholders; keys and numbers stay unchanged." }, session_id: { type: "string", maxLength: 64, description: "Local session reference; expires no later than 60 minutes after creation." } }, required: ["json", "session_id"], additionalProperties: false },
    annotations: { title: "Restore JSON originals", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: "scan_json",
    description: "Counts detected sensitive categories in the string values of supplied JSON without returning matched values. Keys and numbers are not inspected. Does not retain mappings; no guarantee that undetected secrets are absent.",
    inputSchema: { type: "object", properties: { json: { type: "string", maxLength: LIMITS.text, description: "Serialized JSON to scan only. The response contains categories and counts, not matched values." }, custom_terms: termsSchema }, required: ["json"], additionalProperties: false },
    annotations: { title: "Scan JSON values", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
] as const;

const FILE_TOOLS = [
  {
    name: "mask_file",
    description: `Reads one local UTF-8 text file inside the server's project directory and returns its masked content; the file is never modified and originals are not returned. CSV/TSV cells, JSON and JSON Lines string values are masked individually so that columns, keys and numbers keep their structure; other files are masked as plain text. Pattern-based: undetected values in the file reach the caller unmasked. ${sessionNote}`,
    inputSchema: { type: "object", properties: { path: pathSchema, custom_terms: termsSchema }, required: ["path"], additionalProperties: false },
    annotations: { title: "Mask a project file", readOnlyHint: true, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
  {
    name: "scan_file",
    description: "Reads one local UTF-8 text file inside the server's project directory and returns only detected categories and counts, never file content or matched values. Does not retain mappings; no guarantee that undetected secrets are absent.",
    inputSchema: { type: "object", properties: { path: pathSchema, custom_terms: termsSchema }, required: ["path"], additionalProperties: false },
    annotations: { title: "Scan a project file", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
] as const;

export const ALL_TOOLS = [...TOOLS, ...JSON_TOOLS, ...FILE_TOOLS] as const;
/** Tools offered in this process: file tools exist only with an explicit --root and disappear with --no-files. */
export function activeTools(): readonly (typeof ALL_TOOLS)[number][] {
  return files.root !== undefined ? ALL_TOOLS : [...TOOLS, ...JSON_TOOLS];
}

export interface ToolResult {
  content: { type: "text"; text: string }[];
  isError?: boolean;
  structuredContent?: { masked?: string; session_id?: string; counts: Partial<Record<MaskCategory, number>>; clean?: boolean; format?: FileFormat; bytes?: number; lines?: number };
}
const failure = (message: string): ToolResult => ({ isError: true, content: [{ type: "text", text: message }] });

const SPECS: Readonly<Record<string, { field: "text" | "json" | "path"; mode: "mask" | "scan" | "restore" }>> = {
  mask_text: { field: "text", mode: "mask" }, scan_text: { field: "text", mode: "scan" }, restore_text: { field: "text", mode: "restore" },
  mask_json: { field: "json", mode: "mask" }, scan_json: { field: "json", mode: "scan" }, restore_json: { field: "json", mode: "restore" },
  mask_file: { field: "path", mode: "mask" }, scan_file: { field: "path", mode: "scan" },
};

export function callTool(name: string, input: unknown): ToolResult {
  prune();
  const spec = Object.hasOwn(SPECS, name) ? SPECS[name] : undefined;
  const root = files.root;
  if (!spec || (spec.field === "path" && root === undefined)) return failure("Unknown tool.");
  const { field, mode } = spec;
  const fields = mode === "restore" ? [field, "session_id"] : [field, "custom_terms"];
  if (!object(input) || Object.keys(input).some((key) => !fields.includes(key))) return failure("Invalid tool arguments.");
  try {
    const source = text(input[field], field, field === "path" ? FILE_LIMITS.path : LIMITS.text);
    if (mode === "restore") {
      const session = sessions.get(text(input["session_id"], "session_id", 64));
      if (!session) return failure("Unknown or expired session.");
      const budget = { used: source.length };
      const restored = field === "json" ? transformSerializedJson(source, value => restoreBounded(value, session.map, budget, true)) : restoreBounded(source, session.map, budget, false);
      return { content: [{ type: "text", text: restored }] };
    }
    const terms = customTerms(input["custom_terms"]);
    let result: { masked: string; map: Map<string, string>; counts: Partial<Record<MaskCategory, number>> };
    let details: { format: FileFormat; bytes: number; lines: number } | undefined;
    if (field === "path" && root !== undefined) {
      const file = readWorkspaceFile(root, source);
      const masked = maskFileText(file.text, file.extension, terms);
      result = masked;
      details = { format: masked.format, bytes: file.bytes, lines: file.text === "" ? 0 : file.text.split("\n").length - (file.text.endsWith("\n") ? 1 : 0) };
    } else result = maskInput(source, field === "json", terms);
    if (mode === "scan") {
      result.map.clear();
      return { content: [{ type: "text", text: `Detected: ${summary(result.counts)}` }], structuredContent: { counts: result.counts, clean: Object.keys(result.counts).length === 0, ...details } };
    }
    // Every accepted masking result must fit the restore tools' input limit, otherwise it could never be restored.
    if (result.masked.length > LIMITS.text) {
      result.map.clear();
      throw new LimitError("Masked output exceeds the size limit; split the input.");
    }
    const size = [...result.map].reduce((sum, [key, value]) => sum + key.length + value.length, 0);
    while (sessions.size >= LIMITS.sessions || storedCharacters + size > LIMITS.storedCharacters) {
      const oldest = sessions.keys().next().value;
      if (oldest === undefined) return failure("Local memory limit reached.");
      remove(oldest);
    }
    const id = randomBytes(16).toString("hex");
    // Expiry must not depend on a later tool call; the timer never keeps the process alive.
    const timer = setTimeout(() => remove(id), LIMITS.sessionTtlMs);
    if (typeof timer === "object") timer.unref();
    sessions.set(id, { map: result.map, expires: Date.now() + LIMITS.sessionTtlMs, size, timer });
    storedCharacters += size;
    // Text-only MCP clients need the same restoration reference as structured clients.
    const structuredContent = { masked: result.masked, session_id: id, counts: result.counts, ...details };
    return { content: [{ type: "text", text: JSON.stringify(structuredContent) }], structuredContent };
  } catch (error) { return failure(error instanceof FileError || error instanceof LimitError ? error.message : "Invalid input or local processing failed."); }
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
      return ok({ protocolVersion: typeof requested === "string" && versions.includes(requested) ? requested : "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "promptaudit", title: "PromptAudit Shield", version: VERSION }, instructions: (files.root !== undefined ? "Only explicitly supplied text, JSON or named project files are masked; no automatic interception. File tools read inside the server's project directory only and never modify files. " : "Only explicitly supplied text or JSON is masked; no automatic interception and no file access. ") + "restore_text and restore_json return originals to the calling client. Sessions expire within 60 minutes after creation or earlier on memory eviction." });
    }
    case "ping": return ok({});
    case "tools/list": return ok({ tools: activeTools() });
    case "tools/call":
      if (typeof params["name"] !== "string") return { jsonrpc: "2.0", id, error: { code: -32602, message: "Tool name missing." } };
      return ok(callTool(params["name"], params["arguments"] ?? {}));
    default: return { jsonrpc: "2.0", id, error: { code: -32601, message: "Unknown method." } };
  }
}
