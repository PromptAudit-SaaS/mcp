import { randomBytes } from "node:crypto";
import { unshield, type MaskCategory } from "./shield/index";
import { transformSerializedJson } from "./shield/tool-calls";
import { customTerms, maskInput, TERM_LIMITS } from "./masking";
import { FILE_LIMITS, FileError, maskFileText, readWorkspaceFile, workspaceRoot, type FileFormat } from "./file";

export const VERSION = "0.2.4";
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

const termsSchema = { type: "array", maxItems: TERM_LIMITS.count, items: { type: "string", minLength: 1, maxLength: TERM_LIMITS.length }, description: "Optional extra literal terms for this call only, e.g. project code names or client names. They are added to the built-in detectors, never used instead of them; omit the field to use the built-in detectors alone. Up to 1000 terms of 1–256 UTF-16 code units each, matched as whole words, case-insensitively; no regular expressions. Matches are reported under the category TERM (placeholders [TERM_n] when masking); built-in detections take priority. The term list is not kept after the call." };
const sessionNote = "The session_id is 32 hexadecimal characters, valid only in this local server process and expires at most 60 minutes after creation; it ends earlier when the process exits or when memory limits (500 sessions, 8,000,000 stored characters) evict the oldest session. Keep it unchanged to restore the placeholders.";
const maskResult = "Returns one JSON object, identical in the text content and in structuredContent: `masked` (the input with every detected value replaced by a placeholder of the form [CATEGORY_n], e.g. [EMAIL_1] or [IBAN_1]; the same value receives the same placeholder within one call), `session_id` and `counts` (distinct masked values per category). The placeholder-to-original mapping is never returned.";
const scanResult = "Returns the text `Detected: CATEGORY: n, …` (or `No known pattern found`) and structuredContent with `counts` (distinct detected values per category) and `clean` (true when nothing was detected). No placeholders, no session_id and no stored mapping, so there is nothing to restore.";
const patternNote = "Detection is pattern-based (e-mail addresses, phone numbers, IBANs, card numbers, names after a title, database URLs, API keys, private keys and similar secrets): values that match no pattern stay unmasked, and this tool does not intercept anything automatically.";
const pathSchema = { type: "string", minLength: 1, maxLength: FILE_LIMITS.path, description: "File path relative to the project directory the server was started with (--root), e.g. `data/customers.csv`. Paths outside it, symbolic links, directories, non-UTF-8 files and files above 1 MB are refused with an error; nothing is listed or written." };

export const TOOLS = [
  {
    name: "mask_text",
    description: `Replaces sensitive values in free-form text with reversible placeholders, entirely in this local process. Use it for prose, logs, code or .env-style text you already hold as a string and want to pass on without the original values. Use mask_json instead when the input is serialized JSON that must stay valid, mask_file (when offered) for a project file you have not read yet, and scan_text when you only need to know whether anything would be detected. ${patternNote} ${maskResult} Invisible characters are removed and full-width characters folded, so \`masked\` can differ slightly from the input outside the placeholders. Inputs above 1,000,000 characters and results that would exceed that size are refused with an error; split the text. ${sessionNote} Pass \`masked\` (or a model answer that still contains the placeholders) with the session_id to restore_text.`,
    inputSchema: { type: "object", properties: { text: { type: "string", maxLength: LIMITS.text, description: "Plaintext to mask, at most 1,000,000 characters; an empty string is accepted. Only this text is processed and the package itself makes no network calls. The calling client may already have received the input." }, custom_terms: termsSchema }, required: ["text"], additionalProperties: false },
    annotations: { title: "Mask text", readOnlyHint: true, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
  {
    name: "scan_text",
    description: `Checks free-form text for sensitive values and reports only how many were found per category, never the values themselves. Use it to decide whether text needs masking or to check for known patterns before sharing it; use mask_text when you need the masked text back, scan_json for serialized JSON and scan_file (when offered) for a project file. ${scanResult} ${patternNote} \`clean: true\` therefore means no known pattern matched, not that the text is free of secrets.`,
    inputSchema: { type: "object", properties: { text: { type: "string", maxLength: LIMITS.text, description: "Plaintext to scan, at most 1,000,000 characters. The response contains categories and counts, not matched values." }, custom_terms: termsSchema }, required: ["text"], additionalProperties: false },
    annotations: { title: "Scan text", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: "restore_text",
    description: "Puts the original values back into text that contains placeholders from an earlier mask_text or mask_file call of this server process. Use it only when the caller is meant to see the originals again, typically for the final answer; use restore_json instead when the text is JSON, because only that tool escapes restored values so the JSON stays valid. Requires the session_id returned by the masking call. Returns the restored text as plain text content, without structuredContent. Placeholders unknown to the session are left unchanged; an unknown, expired or evicted session_id returns the error `Unknown or expired session.`, and output above 2,000,000 characters is refused. Nothing is modified and the session stays usable until it expires. WARNING: the output contains originals visible to the calling client and potentially its model. For exclusively local restoration, use the Shield library outside the model context.",
    inputSchema: { type: "object", properties: { text: { type: "string", maxLength: LIMITS.text, description: "Text containing [CATEGORY_n] placeholders from an earlier mask_text or mask_file result, e.g. the `masked` value or a model answer that reuses the placeholders; at most 1,000,000 characters." }, session_id: { type: "string", maxLength: 64, description: "The `session_id` from that masking result (32 hexadecimal characters), passed unchanged; valid only in the local process, expires at most 60 minutes after creation." } }, required: ["text", "session_id"], additionalProperties: false },
    annotations: { title: "Restore originals", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
] as const;

const JSON_TOOLS = [
  {
    name: "mask_json",
    description: `Replaces sensitive values inside the string values of a serialized JSON document with reversible placeholders, entirely in this local process, and returns JSON with the same structure. Use it for API payloads, tool arguments or records that must remain valid JSON; use mask_text for anything that is not JSON, mask_file (when offered) for a .json or .jsonl project file, and scan_json when you only need counts. Keys, numbers, booleans, whitespace and nesting stay byte-for-byte unchanged and are therefore not protected: do not rely on it for secrets in keys or numbers. ${patternNote} ${maskResult} Here \`masked\` is itself a serialized JSON string. Invalid JSON, more than 64 nesting levels, more than 50,000 strings or more than 1,000,000 characters are refused with an error. ${sessionNote} Restore with restore_json so that restored values are escaped correctly.`,
    inputSchema: { type: "object", properties: { json: { type: "string", maxLength: LIMITS.text, description: "The JSON document as one serialized string (e.g. `{\"email\":\"a@example.com\"}`), not a JSON object; at most 1,000,000 characters. Only string values are masked. Do not place secrets in keys or numbers." }, custom_terms: termsSchema }, required: ["json"], additionalProperties: false },
    annotations: { title: "Mask JSON values", readOnlyHint: true, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
  {
    name: "restore_json",
    description: "Puts the original values back into serialized JSON whose string values contain placeholders from an earlier mask_json (or JSON mask_file) call of this server process, escaping each restored value so the result stays valid JSON. Use it only when the caller is meant to see the originals again; use restore_text for anything that is not JSON. Requires the session_id returned by the masking call. Returns the restored JSON as plain text content, without structuredContent; keys, numbers and structure are unchanged. Placeholders unknown to the session are left unchanged; invalid JSON is refused, an unknown, expired or evicted session_id returns the error `Unknown or expired session.`, and output above 2,000,000 characters is refused. Nothing is modified and the session stays usable until it expires. WARNING: originals become visible to the calling client and potentially its model.",
    inputSchema: { type: "object", properties: { json: { type: "string", maxLength: LIMITS.text, description: "Valid serialized JSON, as one string, whose string values contain [CATEGORY_n] placeholders; at most 1,000,000 characters. Keys and numbers stay unchanged." }, session_id: { type: "string", maxLength: 64, description: "The `session_id` from the masking result (32 hexadecimal characters), passed unchanged; valid only in the local process, expires at most 60 minutes after creation." } }, required: ["json", "session_id"], additionalProperties: false },
    annotations: { title: "Restore JSON originals", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: "scan_json",
    description: `Checks the string values of a serialized JSON document for sensitive values and reports only how many were found per category, never the values themselves. Use it to decide whether a payload needs masking; use mask_json when you need the masked JSON back, scan_text for anything that is not JSON and scan_file (when offered) for a project file. Keys and numbers are not inspected; invalid JSON is refused with an error. ${scanResult} ${patternNote} \`clean: true\` therefore means no known pattern matched, not that the document is free of secrets.`,
    inputSchema: { type: "object", properties: { json: { type: "string", maxLength: LIMITS.text, description: "The JSON document as one serialized string, not a JSON object; at most 1,000,000 characters. The response contains categories and counts, not matched values." }, custom_terms: termsSchema }, required: ["json"], additionalProperties: false },
    annotations: { title: "Scan JSON values", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
] as const;

const FILE_TOOLS = [
  {
    name: "mask_file",
    description: `Reads one local UTF-8 text file inside the server's project directory and returns its content with sensitive values replaced by reversible placeholders; the file is never modified and originals are not returned. Use it instead of reading the file directly when its content should reach you only in masked form; use mask_text or mask_json for content you already hold as a string, and scan_file when you only need counts. CSV/TSV cells and JSON or JSON Lines string values are masked individually so that columns, keys and numbers keep their structure; other files, and files that do not parse in the format of their extension, are masked as plain text. ${patternNote} Undetected values in the file therefore reach the caller unmasked. ${maskResult} The object also carries \`format\` (\`text\`, \`csv\`, \`tsv\`, \`json\` or \`jsonl\`, as actually applied), \`bytes\` and \`lines\`. ${sessionNote} Restore with restore_json when \`format\` is \`json\`, otherwise with restore_text.`,
    inputSchema: { type: "object", properties: { path: pathSchema, custom_terms: termsSchema }, required: ["path"], additionalProperties: false },
    annotations: { title: "Mask a project file", readOnlyHint: true, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
  {
    name: "scan_file",
    description: `Reads one local UTF-8 text file inside the server's project directory and reports only how many sensitive values were found per category, never file content or matched values; the file is never modified. Use it to check a file before reading or sharing it; use mask_file when you need the masked content, and scan_text or scan_json for content you already hold as a string. ${scanResult} structuredContent also carries \`format\` (\`text\`, \`csv\`, \`tsv\`, \`json\` or \`jsonl\`), \`bytes\` and \`lines\`. ${patternNote} \`clean: true\` therefore means no known pattern matched, not that the file is free of secrets.`,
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
      return { content: [{ type: "text", text: Object.keys(result.counts).length === 0 ? "No known pattern found" : `Detected: ${summary(result.counts)}` }], structuredContent: { counts: result.counts, clean: Object.keys(result.counts).length === 0, ...details } };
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
      return ok({ protocolVersion: typeof requested === "string" && versions.includes(requested) ? requested : "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "promptaudit", title: "PromptAudit Shield", version: VERSION }, instructions: (files.root !== undefined ? "Only explicitly supplied text, JSON or named project files are masked; no automatic interception. File tools read inside the server's project directory only and never modify files. Choose by input: *_text for free-form text, *_json for serialized JSON that must stay valid, *_file for a named project file. " : "Only explicitly supplied text or JSON is masked; no automatic interception and no file access. Choose by input: *_text for free-form text, *_json for serialized JSON that must stay valid. ") + "scan_* tools only count detections; mask_* tools return placeholders such as [EMAIL_1] plus a session_id; restore_* tools need that session_id. restore_text and restore_json return originals to the calling client. Sessions expire within 60 minutes after creation or earlier on memory eviction." });
    }
    case "ping": return ok({});
    case "tools/list": return ok({ tools: activeTools() });
    case "tools/call":
      if (typeof params["name"] !== "string") return { jsonrpc: "2.0", id, error: { code: -32602, message: "Tool name missing." } };
      return ok(callTool(params["name"], params["arguments"] ?? {}));
    default: return { jsonrpc: "2.0", id, error: { code: -32601, message: "Unknown method." } };
  }
}
