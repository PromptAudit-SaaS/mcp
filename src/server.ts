import { shield, unshield, type Category } from "./shield/index";

export const VERSION = "0.1.1";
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
  if (typeof value !== "string" || value.length > max) throw new Error(`Ungültiges Feld: ${field}.`);
  return value;
}
const summary = (counts: Partial<Record<Category, number>>) =>
  Object.entries(counts).map(([key, count]) => `${key}: ${count}`).join(", ") || "keine";

export const TOOLS = [
  {
    name: "mask_text",
    description: "Maskiert explizit übergebenen Text lokal mit Platzhaltern. Musterbasiert, keine automatische Abfangfunktion. Originale bleiben bis zum Sitzungsablauf im lokalen Prozess; Ausgabe enthält nur maskierten Text, Kategorien und Sitzungsreferenz.",
    inputSchema: { type: "object", properties: { text: { type: "string", maxLength: LIMITS.text, description: "Klartext, der maskiert werden soll. Nur dieser Text wird verarbeitet; er verlässt den lokalen Prozess nicht." } }, required: ["text"], additionalProperties: false },
    annotations: { title: "Text maskieren", readOnlyHint: true, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
  {
    name: "scan_text",
    description: "Zählt erkannte sensible Kategorien im übergebenen Text, ohne Fundwerte zurückzugeben. Keine Speicherung der Zuordnungen; keine Garantie, dass unerkannte Geheimnisse fehlen.",
    inputSchema: { type: "object", properties: { text: { type: "string", maxLength: LIMITS.text, description: "Klartext, der nur untersucht wird. Es gehen ausschliesslich Kategorien und Anzahlen in die Antwort." } }, required: ["text"], additionalProperties: false },
    annotations: { title: "Text untersuchen", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: "restore_text",
    description: "Stellt Originale für eine gültige lokale Sitzung wieder her. ACHTUNG: Die Ausgabe enthält Originale und ist für den aufrufenden Client und gegebenenfalls sein Modell sichtbar. Für rein lokale Wiederherstellung die Shield-Bibliothek ausserhalb des Modellkontexts verwenden.",
    inputSchema: { type: "object", properties: { text: { type: "string", maxLength: LIMITS.text, description: "Maskierter Text mit Platzhaltern aus einer früheren mask_text-Ausgabe." }, session_id: { type: "string", maxLength: 64, description: "Sitzungsreferenz aus derselben mask_text-Ausgabe; gilt nur im lokalen Prozess und verfällt spätestens nach 60 Minuten." } }, required: ["text", "session_id"], additionalProperties: false },
    annotations: { title: "Originale wiederherstellen", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
] as const;

export interface ToolResult {
  content: { type: "text"; text: string }[];
  isError?: boolean;
  structuredContent?: { masked?: string; session_id?: string; counts: Partial<Record<Category, number>>; clean?: boolean };
}
const failure = (message: string): ToolResult => ({ isError: true, content: [{ type: "text", text: message }] });

export function callTool(name: string, input: unknown): ToolResult {
  prune();
  if (!TOOLS.some((tool) => tool.name === name)) return failure("Unbekanntes Werkzeug.");
  const fields = name === "restore_text" ? ["text", "session_id"] : ["text"];
  if (!object(input) || Object.keys(input).some((key) => !fields.includes(key))) return failure("Ungültige Werkzeugargumente.");
  try {
    const source = text(input["text"], "text");
    if (name === "restore_text") {
      const session = sessions.get(text(input["session_id"], "session_id", 64));
      if (!session) return failure("Unbekannte oder abgelaufene Sitzung.");
      return { content: [{ type: "text", text: unshield(source, session.map) }] };
    }
    const result = shield(source);
    if (name === "scan_text") return { content: [{ type: "text", text: `Erkannt: ${summary(result.counts)}` }], structuredContent: { counts: result.counts, clean: result.map.size === 0 } };
    const size = [...result.map].reduce((sum, [key, value]) => sum + key.length + value.length, 0);
    while (sessions.size >= LIMITS.sessions || storedCharacters + size > LIMITS.storedCharacters) {
      const oldest = sessions.keys().next().value;
      if (oldest === undefined) return failure("Lokale Speichergrenze erreicht.");
      remove(oldest);
    }
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    const id = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
    sessions.set(id, { map: result.map, expires: Date.now() + LIMITS.sessionTtlMs, size });
    storedCharacters += size;
    return { content: [{ type: "text", text: result.masked }], structuredContent: { masked: result.masked, session_id: id, counts: result.counts } };
  } catch { return failure("Ungültige Eingabe oder lokale Verarbeitung fehlgeschlagen."); }
}

export interface RpcReply { jsonrpc: "2.0"; id: string | number | null; result?: Record<string, unknown> | ToolResult; error?: { code: number; message: string } }
export function handle(input: unknown): RpcReply | null {
  const valid = object(input) && input["jsonrpc"] === "2.0" && typeof input["method"] === "string" &&
    (input["id"] === undefined || input["id"] === null || typeof input["id"] === "string" || (typeof input["id"] === "number" && Number.isFinite(input["id"]))) &&
    (input["params"] === undefined || object(input["params"]));
  if (!valid) return { jsonrpc: "2.0", id: null, error: { code: -32600, message: "Ungültige JSON-RPC-Anfrage." } };
  if (input["id"] === undefined) return null;
  const id = input["id"] as string | number | null;
  const ok = (result: RpcReply["result"]): RpcReply => ({ jsonrpc: "2.0", id, ...(result ? { result } : {}) });
  const params = object(input["params"]) ? input["params"] : {};
  switch (input["method"]) {
    case "initialize": {
      const requested = params["protocolVersion"];
      const versions = ["2024-11-05", "2025-03-26", "2025-06-18"];
      return ok({ protocolVersion: typeof requested === "string" && versions.includes(requested) ? requested : "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "promptaudit", title: "PromptAudit Shield", version: VERSION }, instructions: "Nur explizit übergebene Inhalte werden maskiert; keine automatische Abfangfunktion. restore_text gibt Originale an den aufrufenden Client zurück. Sitzungen verfallen spätestens 60 Minuten nach Erstellung oder früher bei Speicherverdrängung." });
    }
    case "ping": return ok({});
    case "tools/list": return ok({ tools: TOOLS });
    case "tools/call":
      if (typeof params["name"] !== "string") return { jsonrpc: "2.0", id, error: { code: -32602, message: "Werkzeugname fehlt." } };
      return ok(callTool(params["name"], params["arguments"] ?? {}));
    default: return { jsonrpc: "2.0", id, error: { code: -32601, message: "Unbekannte Methode." } };
  }
}
