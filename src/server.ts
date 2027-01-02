import { randomBytes } from "node:crypto";
import { unshield, type MaskCategory } from "./shield/index";
import { transformSerializedJson } from "./shield/tool-calls";
import { customTerms, fromSafe, maskInput, PLACEHOLDER_STYLES, placeholderLiterals, TERM_LIMITS, type MaskContext, type PlaceholderStyle } from "./masking";
import { FILE_LIMITS, FileError, maskFileText, readWorkspaceFile, workspaceRoot, type FileFormat } from "./file";

export const VERSION = "0.3.0";
export const LIMITS = { sessionTtlMs: 60 * 60 * 1000, sessions: 500, text: 1_000_000, restored: 2_000_000, storedCharacters: 8_000_000, reservedCharacters: 32_768 } as const;
export const MAX_RPC_CHARACTERS = LIMITS.text * 6 + 16_384;
/** `reserved`: placeholder-like text seen in inputs that is not a placeholder of this session; never issued for a real value. */
interface Session { map: Map<string, string>; reserved: Set<string>; expires: number; size: number; timer: ReturnType<typeof setTimeout> }
/** Size refusals carry a fixed, value-free message that may be shown to the caller. */
class LimitError extends Error {}
const sessions = new Map<string, Session>();
let storedCharacters = 0;
function remove(id: string): void {
  const session = sessions.get(id);
  if (session) { clearTimeout(session.timer); storedCharacters -= session.size; session.map.clear(); session.reserved.clear(); sessions.delete(id); }
}
function prune(): void {
  for (const [id, session] of sessions) if (session.expires <= Date.now()) remove(id);
}
// Clearing references is best-effort; JavaScript does not guarantee physical memory erasure.
export function clearSessions(): void {
  for (const id of sessions.keys()) remove(id);
}

/** Terms named by the operator at start (--terms-file); applied to every mask and scan call, in addition to custom_terms. */
let startupTerms: readonly string[] = [];
export function configureTerms(terms: readonly string[]): void {
  startupTerms = customTerms([...terms]) ?? [];
}
/** One term per line; empty lines and lines starting with # are skipped. */
export function parseTermsFile(content: string): string[] {
  const terms = [...new Set(content.replace(/^\uFEFF/, "").split(/\r?\n/).map((line) => line.trim()).filter((line) => line !== "" && !line.startsWith("#")))];
  try { return customTerms(terms) ?? []; }
  catch { throw new FileError("Terms file must hold at most 1,000 terms of 1–256 characters, one per line."); }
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
function restoreBounded(source: string, map: Map<string, string>, budget: { used: number }, json: boolean): string {
  // Bracket-free placeholders of this session are read as their bracket form; unknown ones stay literal text.
  const value = fromSafe(source, (tag) => map.has(tag));
  let growth = 0;
  for (const match of value.matchAll(PLACEHOLDER)) {
    const original = map.get(match[0]);
    if (original !== undefined) growth += original.length - match[0].length;
    if (budget.used + growth > LIMITS.restored) throw new LimitError("Restored output exceeds the size limit.");
  }
  const restored = unshield(value, map);
  // JSON string values grow again when escaped; the escaped form is what reaches the output.
  budget.used += json ? JSON.stringify(restored).length - 2 - source.length : growth + value.length - source.length;
  if (budget.used > LIMITS.restored) throw new LimitError("Restored output exceeds the size limit.");
  return restored;
}
const summary = (counts: Partial<Record<MaskCategory, number>>) =>
  Object.entries(counts).map(([key, count]) => `${key}: ${count}`).join(", ") || "none";

const termsSchema = { type: "array", maxItems: TERM_LIMITS.count, items: { type: "string", minLength: 1, maxLength: TERM_LIMITS.length }, description: "Optional extra literal terms for this call only, e.g. project code names or client names. They are added to the built-in detectors, never used instead of them; omit the field to use the built-in detectors alone. Up to 1000 terms of 1–256 UTF-16 code units each, matched as whole words, case-insensitively; no regular expressions. Matches are reported under the category TERM (placeholders [TERM_n] when masking); built-in detections take priority. The term list is not kept after the call. Terms the operator loaded at server start (--terms-file) apply in addition; both lists together may hold at most 1000 terms." };
const continueSchema = { type: "string", maxLength: 64, description: "Optional. The `session_id` of an earlier mask_text, mask_json or mask_file result of this server process. The call then continues that session instead of starting a new one: a value that was masked before keeps its placeholder, new values receive the next numbers, and the same session_id is returned. The 60-minute lifetime still counts from the first call and is not extended. An unknown, expired or cleared id returns the error `Unknown or expired session.`; no new session is started in its place. Omit the field to start a new session." };
const styleSchema = { type: "string", enum: [...PLACEHOLDER_STYLES], description: "Optional placeholder form for this call. `tag` (default): [CATEGORY_n], e.g. [EMAIL_1]. `safe`: bracket-free placeholders for YAML, SQL, URLs or unquoted fields where square brackets change the meaning: PA_CATEGORY_00n, e.g. PA_IBAN_001, and PA_EMAIL_001@example.invalid for e-mail addresses (reserved, undeliverable domain). A placeholder that directly touches a letter, digit or underscore keeps the bracket form so that it stays restorable. Both forms are restored with the same session_id." };
const sessionNote = "The session_id is 32 hexadecimal characters, valid only in this local server process and expires at most 60 minutes after creation; it ends earlier when the process exits, when clear_session is called for it or when memory limits (500 sessions, 8,000,000 stored characters) evict the oldest session. Keep it unchanged to restore the placeholders. Pass it as `session_id` to a later mask call to keep the same placeholders for the same values across calls; without it every call starts its own numbering.";
const maskResult = "Returns one JSON object, identical in the text content and in structuredContent: `masked` (the input with every detected value replaced by a placeholder of the form [CATEGORY_n], e.g. [EMAIL_1] or [IBAN_1]; the same value receives the same placeholder within one call and, when `session_id` is passed, within that session; `placeholder_style: \"safe\"` returns bracket-free placeholders instead), `session_id` and `counts` (distinct masked values of this call per category). The placeholder-to-original mapping is never returned.";
const scanResult = "Returns the text `Detected: CATEGORY: n, …` (or `No known pattern found`) and structuredContent with `counts` (distinct detected values per category) and `clean` (true when nothing was detected). No placeholders, no session_id and no stored mapping, so there is nothing to restore.";
const patternNote = "Detection is pattern-based (e-mail addresses, phone numbers, IBANs, Swiss AHV numbers, card numbers, names after a title, database URLs, API keys, private keys and similar secrets): values that match no pattern stay unmasked, and this tool does not intercept anything automatically.";
const pathSchema = { type: "string", minLength: 1, maxLength: FILE_LIMITS.path, description: "File path relative to the project directory the server was started with (--root), e.g. `data/customers.csv`. Paths outside it, symbolic links, directories, non-UTF-8 files and files above 1 MB are refused with an error; nothing is listed or written." };

export const TOOLS = [
  {
    name: "mask_text",
    description: `Replaces sensitive values in free-form text with reversible placeholders, entirely in this local process. Use it for prose, logs, code or .env-style text you already hold as a string and want to pass on without the original values. Use mask_json instead when the input is serialized JSON that must stay valid, mask_file (when offered) for a project file you have not read yet, and scan_text when you only need to know whether anything would be detected. ${patternNote} ${maskResult} Invisible characters are removed and full-width characters folded, so \`masked\` can differ slightly from the input outside the placeholders. Inputs above 1,000,000 characters and results that would exceed that size are refused with an error; split the text. ${sessionNote} Pass \`masked\` (or a model answer that still contains the placeholders) with the session_id to restore_text.`,
    inputSchema: { type: "object", properties: { text: { type: "string", maxLength: LIMITS.text, description: "Plaintext to mask, at most 1,000,000 characters; an empty string is accepted. Only this text is processed and the package itself makes no network calls. The calling client may already have received the input." }, custom_terms: termsSchema, session_id: continueSchema, placeholder_style: styleSchema }, required: ["text"], additionalProperties: false },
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
    description: "Puts the original values back into text that contains placeholders from an earlier mask_text or mask_file call of this server process. Use it only when the caller is meant to see the originals again, typically for the final answer; use restore_json instead when the text is JSON, because only that tool escapes restored values so the JSON stays valid. Requires the session_id returned by the masking call. Returns the restored text as plain text content, without structuredContent. Both placeholder forms are restored ([CATEGORY_n] and the bracket-free PA_CATEGORY_00n). Placeholders unknown to the session are left unchanged; an unknown, expired, cleared or evicted session_id returns the error `Unknown or expired session.`, and output above 2,000,000 characters is refused. Nothing is modified and the session stays usable until it expires or is cleared with clear_session. WARNING: the output contains originals visible to the calling client and potentially its model. For exclusively local restoration, use the Shield library outside the model context.",
    inputSchema: { type: "object", properties: { text: { type: "string", maxLength: LIMITS.text, description: "Text containing placeholders ([CATEGORY_n] or PA_CATEGORY_00n) from an earlier mask_text or mask_file result, e.g. the `masked` value or a model answer that reuses the placeholders; at most 1,000,000 characters." }, session_id: { type: "string", maxLength: 64, description: "The `session_id` from that masking result (32 hexadecimal characters), passed unchanged; valid only in the local process, expires at most 60 minutes after creation." } }, required: ["text", "session_id"], additionalProperties: false },
    annotations: { title: "Restore originals", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: "clear_session",
    description: "Removes one masking session from this local server process immediately: its placeholder-to-original mapping is dropped and its expiry timer cancelled. Use it when the work that needed restoration is finished, so that originals are not held for the rest of the 60 minutes; call restore_text or restore_json first if the originals are still needed, because afterwards the placeholders of that session can no longer be restored. Returns the text `Session cleared.` or `Unknown or expired session; nothing to clear.` and structuredContent with `cleared` (true or false); never a value or a placeholder. Other sessions are not affected and no file is touched. Dropping the references does not guarantee physical memory erasure in JavaScript.",
    inputSchema: { type: "object", properties: { session_id: { type: "string", maxLength: 64, description: "The `session_id` of the masking session to remove (32 hexadecimal characters), passed unchanged." } }, required: ["session_id"], additionalProperties: false },
    annotations: { title: "Clear a masking session", readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
  },
] as const;

const JSON_TOOLS = [
  {
    name: "mask_json",
    description: `Replaces sensitive values inside the string values of a serialized JSON document with reversible placeholders, entirely in this local process, and returns JSON with the same structure. Use it for API payloads, tool arguments or records that must remain valid JSON; use mask_text for anything that is not JSON, mask_file (when offered) for a .json or .jsonl project file, and scan_json when you only need counts. Keys, numbers, booleans, whitespace and nesting stay byte-for-byte unchanged and are therefore not protected: do not rely on it for secrets in keys or numbers. ${patternNote} ${maskResult} Here \`masked\` is itself a serialized JSON string. Invalid JSON, more than 64 nesting levels, more than 50,000 strings or more than 1,000,000 characters are refused with an error. ${sessionNote} Restore with restore_json so that restored values are escaped correctly.`,
    inputSchema: { type: "object", properties: { json: { type: "string", maxLength: LIMITS.text, description: "The JSON document as one serialized string (e.g. `{\"email\":\"a@example.com\"}`), not a JSON object; at most 1,000,000 characters. Only string values are masked. Do not place secrets in keys or numbers." }, custom_terms: termsSchema, session_id: continueSchema, placeholder_style: styleSchema }, required: ["json"], additionalProperties: false },
    annotations: { title: "Mask JSON values", readOnlyHint: true, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
  {
    name: "restore_json",
    description: "Puts the original values back into serialized JSON whose string values contain placeholders from an earlier mask_json (or JSON mask_file) call of this server process, escaping each restored value so the result stays valid JSON. Use it only when the caller is meant to see the originals again; use restore_text for anything that is not JSON. Requires the session_id returned by the masking call. Returns the restored JSON as plain text content, without structuredContent; keys, numbers and structure are unchanged. Both placeholder forms are restored ([CATEGORY_n] and the bracket-free PA_CATEGORY_00n). Placeholders unknown to the session are left unchanged; invalid JSON is refused, an unknown, expired, cleared or evicted session_id returns the error `Unknown or expired session.`, and output above 2,000,000 characters is refused. Nothing is modified and the session stays usable until it expires or is cleared with clear_session. WARNING: originals become visible to the calling client and potentially its model.",
    inputSchema: { type: "object", properties: { json: { type: "string", maxLength: LIMITS.text, description: "Valid serialized JSON, as one string, whose string values contain placeholders ([CATEGORY_n] or PA_CATEGORY_00n); at most 1,000,000 characters. Keys and numbers stay unchanged." }, session_id: { type: "string", maxLength: 64, description: "The `session_id` from the masking result (32 hexadecimal characters), passed unchanged; valid only in the local process, expires at most 60 minutes after creation." } }, required: ["json", "session_id"], additionalProperties: false },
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
    description: `Reads one local UTF-8 text file inside the server's project directory and returns its content with sensitive values replaced by reversible placeholders; the file is never modified and originals are not returned. Use it instead of reading the file directly when its content should reach you only in masked form; use mask_text or mask_json for content you already hold as a string, and scan_file when you only need counts. CSV/TSV cells and JSON or JSON Lines string values are masked individually so that columns, keys and numbers keep their structure; other files, and files that do not parse in the format of their extension, are masked as plain text; in that second case the result also carries \`format_fallback: true\`, which means the structure the extension suggests was not kept. ${patternNote} Undetected values in the file therefore reach the caller unmasked. ${maskResult} The object also carries \`format\` (\`text\`, \`csv\`, \`tsv\`, \`json\` or \`jsonl\`, as actually applied), \`bytes\` and \`lines\`. ${sessionNote} Restore with restore_json when \`format\` is \`json\`, otherwise with restore_text.`,
    inputSchema: { type: "object", properties: { path: pathSchema, custom_terms: termsSchema, session_id: continueSchema, placeholder_style: styleSchema }, required: ["path"], additionalProperties: false },
    annotations: { title: "Mask a project file", readOnlyHint: true, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
  {
    name: "scan_file",
    description: `Reads one local UTF-8 text file inside the server's project directory and reports only how many sensitive values were found per category, never file content or matched values; the file is never modified. Use it to check a file before reading or sharing it; use mask_file when you need the masked content, and scan_text or scan_json for content you already hold as a string. ${scanResult} structuredContent also carries \`format\` (\`text\`, \`csv\`, \`tsv\`, \`json\` or \`jsonl\`), \`bytes\` and \`lines\`, plus \`format_fallback: true\` when the file did not parse in the format of its extension and was read as plain text. ${patternNote} \`clean: true\` therefore means no known pattern matched, not that the file is free of secrets.`,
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
  structuredContent?: { masked?: string; session_id?: string; counts: Partial<Record<MaskCategory, number>>; clean?: boolean; format?: FileFormat; format_fallback?: true; bytes?: number; lines?: number };
}
export type ClearResult = { content: { type: "text"; text: string }[]; isError?: boolean; structuredContent?: { cleared: boolean } };
const failure = (message: string): ToolResult => ({ isError: true, content: [{ type: "text", text: message }] });

const SPECS: Readonly<Record<string, { field: "text" | "json" | "path"; mode: "mask" | "scan" | "restore" }>> = {
  mask_text: { field: "text", mode: "mask" }, scan_text: { field: "text", mode: "scan" }, restore_text: { field: "text", mode: "restore" },
  mask_json: { field: "json", mode: "mask" }, scan_json: { field: "json", mode: "scan" }, restore_json: { field: "json", mode: "restore" },
  mask_file: { field: "path", mode: "mask" }, scan_file: { field: "path", mode: "scan" },
};

export function callTool(name: "clear_session", input: unknown): ClearResult;
export function callTool(name: string, input: unknown): ToolResult;
export function callTool(name: string, input: unknown): ToolResult | ClearResult {
  prune();
  if (name === "clear_session") {
    const id = object(input) && Object.keys(input).every((key) => key === "session_id") ? input["session_id"] : undefined;
    if (typeof id !== "string" || id.length > 64) return failure("Invalid tool arguments.");
    const cleared = sessions.has(id);
    remove(id);
    return { content: [{ type: "text", text: cleared ? "Session cleared." : "Unknown or expired session; nothing to clear." }], structuredContent: { cleared } };
  }
  const spec = Object.hasOwn(SPECS, name) ? SPECS[name] : undefined;
  const root = files.root;
  if (!spec || (spec.field === "path" && root === undefined)) return failure("Unknown tool.");
  const { field, mode } = spec;
  const fields = mode === "restore" ? [field, "session_id"] : mode === "mask" ? [field, "custom_terms", "session_id", "placeholder_style"] : [field, "custom_terms"];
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
    const own = customTerms(input["custom_terms"]);
    if (startupTerms.length + (own?.length ?? 0) > TERM_LIMITS.count) throw new LimitError("Terms loaded at start and custom_terms together exceed 1,000 terms.");
    const terms = startupTerms.length === 0 ? own : [...startupTerms, ...(own ?? [])];
    // Continuing is explicit: an id that no longer exists is an error, never a silently started second session.
    const continued = mode === "mask" && input["session_id"] !== undefined ? text(input["session_id"], "session_id", 64) : undefined;
    const existing = continued === undefined ? undefined : sessions.get(continued);
    if (continued !== undefined && existing === undefined) return failure("Unknown or expired session.");
    const style: unknown = mode === "mask" && input["placeholder_style"] !== undefined ? input["placeholder_style"] : "tag";
    if (style !== "tag" && style !== "safe") throw new Error("Invalid field: placeholder_style.");
    const file = field === "path" && root !== undefined ? readWorkspaceFile(root, source) : undefined;
    const content = file === undefined ? source : file.text;
    const literals = mode === "mask" ? placeholderLiterals(content, (tag) => existing?.map.has(tag) ?? false) : [];
    const fresh = literals.filter((tag) => !(existing?.reserved.has(tag) ?? false));
    const kind: PlaceholderStyle = style;
    const context: MaskContext | undefined = existing !== undefined || kind === "safe" || literals.length > 0
      ? { ...(existing === undefined ? {} : { seed: existing.map }), reserved: [...(existing?.reserved ?? []), ...fresh], style: kind }
      : undefined;
    let result: { masked: string; map: Map<string, string>; counts: Partial<Record<MaskCategory, number>> };
    let details: { format: FileFormat; format_fallback?: true; bytes: number; lines: number } | undefined;
    if (file !== undefined) {
      const masked = maskFileText(file.text, file.extension, terms, context);
      result = masked;
      details = { format: masked.format, ...(masked.fallback ? { format_fallback: true as const } : {}), bytes: file.bytes, lines: file.text === "" ? 0 : file.text.split("\n").length - (file.text.endsWith("\n") ? 1 : 0) };
    } else result = maskInput(source, field === "json", terms, context);
    if (mode === "scan") {
      result.map.clear();
      return { content: [{ type: "text", text: Object.keys(result.counts).length === 0 ? "No known pattern found" : `Detected: ${summary(result.counts)}` }], structuredContent: { counts: result.counts, clean: Object.keys(result.counts).length === 0, ...details } };
    }
    // Every accepted masking result must fit the restore tools' input limit, otherwise it could never be restored.
    if (result.masked.length > LIMITS.text) {
      result.map.clear();
      throw new LimitError("Masked output exceeds the size limit; split the input.");
    }
    const added = [...result.map].filter(([key]) => !(existing?.map.has(key) ?? false));
    const reservedSize = fresh.reduce((sum, tag) => sum + tag.length, 0);
    const held = [...(existing?.reserved ?? [])].reduce((sum, tag) => sum + tag.length, 0);
    if (held + reservedSize > LIMITS.reservedCharacters) {
      result.map.clear();
      throw new LimitError("Input holds too much placeholder-like text for one session; split it or start a new session.");
    }
    const size = added.reduce((sum, [key, value]) => sum + key.length + value.length, 0) + reservedSize;
    // A result that cannot fit even alone is refused before any other session is evicted for it.
    if ((existing?.size ?? 0) + size > LIMITS.storedCharacters) { result.map.clear(); return failure("Local memory limit reached."); }
    while ((existing === undefined && sessions.size >= LIMITS.sessions) || storedCharacters + size > LIMITS.storedCharacters) {
      // A continued session is never evicted to make room for its own growth.
      const oldest = [...sessions.keys()].find((id) => id !== continued);
      if (oldest === undefined) { result.map.clear(); return failure("Local memory limit reached."); }
      remove(oldest);
    }
    let id: string;
    if (existing !== undefined && continued !== undefined) {
      id = continued;
      for (const [key, value] of added) existing.map.set(key, value);
      for (const tag of fresh) existing.reserved.add(tag);
      existing.size += size;
      result.map.clear();
    } else {
      id = randomBytes(16).toString("hex");
      const created = id;
      // Expiry must not depend on a later tool call; the timer never keeps the process alive.
      const timer = setTimeout(() => remove(created), LIMITS.sessionTtlMs);
      if (typeof timer === "object") timer.unref();
      sessions.set(id, { map: result.map, reserved: new Set(fresh), expires: Date.now() + LIMITS.sessionTtlMs, size, timer });
    }
    storedCharacters += size;
    // Text-only MCP clients need the same restoration reference as structured clients.
    const structuredContent = { masked: result.masked, session_id: id, counts: result.counts, ...details };
    return { content: [{ type: "text", text: JSON.stringify(structuredContent) }], structuredContent };
  } catch (error) {
    if (error instanceof RangeError && error.message === "Placeholder limit exceeded.") return failure("More than 10,000 distinct values in one session; clear it or start a new session.");
    return failure(error instanceof FileError || error instanceof LimitError ? error.message : "Invalid input or local processing failed.");
  }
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
      return ok({ protocolVersion: typeof requested === "string" && versions.includes(requested) ? requested : "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "promptaudit", title: "PromptAudit Shield", version: VERSION }, instructions: (files.root !== undefined ? "Only explicitly supplied text, JSON or named project files are masked; no automatic interception. File tools read inside the server's project directory only and never modify files. Choose by input: *_text for free-form text, *_json for serialized JSON that must stay valid, *_file for a named project file. " : "Only explicitly supplied text or JSON is masked; no automatic interception and no file access. Choose by input: *_text for free-form text, *_json for serialized JSON that must stay valid. ") + "scan_* tools only count detections; mask_* tools return placeholders such as [EMAIL_1] plus a session_id; restore_* tools need that session_id. Pass the session_id to a later mask_* call to keep the same placeholders across calls; placeholder_style 'safe' returns bracket-free placeholders. restore_text and restore_json return originals to the calling client. Sessions expire within 60 minutes after creation, earlier on memory eviction, or at once with clear_session." });
    }
    case "ping": return ok({});
    case "tools/list": return ok({ tools: activeTools() });
    case "tools/call":
      if (typeof params["name"] !== "string") return { jsonrpc: "2.0", id, error: { code: -32602, message: "Tool name missing." } };
      return ok(callTool(params["name"], params["arguments"] ?? {}));
    default: return { jsonrpc: "2.0", id, error: { code: -32601, message: "Unknown method." } };
  }
}
