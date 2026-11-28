#!/usr/bin/env node
// src/cli.ts
import { closeSync, openSync, readSync } from "node:fs";
import { homedir } from "node:os";

// src/shield/validators.ts
var digitsOf = (s) => s.replace(/\D/g, "");
function isValidIban(raw) {
  const s = raw.replace(/[\s-]/g, "").toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(s))
    return false;
  const moved = s.slice(4) + s.slice(0, 4);
  let rem = 0;
  for (const ch of moved) {
    const v = ch >= "A" && ch <= "Z" ? String(ch.charCodeAt(0) - 55) : ch;
    for (const d of v)
      rem = (rem * 10 + Number(d)) % 97;
  }
  return rem === 1;
}
function isValidLuhn(raw) {
  const d = digitsOf(raw);
  if (d.length < 13 || d.length > 19)
    return false;
  let sum = 0;
  for (let i = 0;i < d.length; i++) {
    let n = Number(d[d.length - 1 - i]);
    if (i % 2 === 1) {
      n *= 2;
      if (n > 9)
        n -= 9;
    }
    sum += n;
  }
  return sum % 10 === 0;
}
function isCardNumber(raw) {
  const d = digitsOf(raw);
  const brand = /^4\d{12}(?:\d{3})?$|^(?:5[1-5]\d{14}|2[2-7]\d{14})$|^3[47]\d{13}$|^3(?:0[0-5]|[68]\d)\d{11}$|^6(?:011|5\d{2})\d{12}$|^35\d{14}$/;
  return brand.test(d) && isValidLuhn(d);
}
function isValidSsn(raw) {
  const m = /^(\d{3})-(\d{2})-(\d{4})$/.exec(raw.replace(/\s/g, ""));
  if (!m)
    return false;
  const [, a, g, s] = m;
  if (a === "000" || a === "666" || a.startsWith("9"))
    return false;
  return g !== "00" && s !== "0000";
}
function isValidAbaRouting(raw) {
  const d = digitsOf(raw);
  if (d.length !== 9 || /^0{9}$/.test(d))
    return false;
  const n = [...d].map(Number);
  const sum = 3 * (n[0] + n[3] + n[6]) + 7 * (n[1] + n[4] + n[7]) + (n[2] + n[5] + n[8]);
  return sum % 10 === 0;
}

// src/shield/index.ts
var DEFAULT_DETECTORS = [
  { category: "PRIVATE_KEY", pattern: /-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----[\s\S]*?-----END (?:[A-Z]+ )?PRIVATE KEY-----/g },
  { category: "DATABASE_URL", pattern: /\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis|rediss|amqp|amqps):\/\/[^\s"'<>/@]+:[^\s"'<>/@]+@[^\s"'<>]+/gi },
  { category: "SECRET", pattern: /(?<=\b(?:[A-Z][A-Z0-9_]*_)?(?:PASSWORD|PASSWD|SECRET|TOKEN|API_KEY|ACCESS_KEY|PRIVATE_KEY)(?:_[A-Z0-9_]+)?[ \t]*=[ \t]*["']?)[^\s"'#]+/gim, validate: (value) => !/^(?:\$\{[^}]+\}|\$[A-Z_][A-Z0-9_]*|\[[A-Z_]+_\d+\])$/i.test(value) },
  { category: "SECRET", pattern: /(?<=\bBearer[ \t]+)[A-Za-z0-9._~+\/-]{8,}={0,2}/gi },
  { category: "API_KEY", pattern: /\bsk-(?:proj-|ant-(?:api\d{2}-)?)?[A-Za-z0-9_-]{20,}/g },
  { category: "API_KEY", pattern: /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g },
  { category: "API_KEY", pattern: /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{60,})\b/g },
  { category: "API_KEY", pattern: /\bxox[abposr]-[A-Za-z0-9-]{10,}/g },
  { category: "API_KEY", pattern: /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{16,}/g },
  { category: "EMAIL", pattern: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g },
  { category: "IBAN", pattern: /\b[A-Z]{2}[ \t-]*\d{2}(?:[ \t-]*[0-9A-Z]){11,30}\b/g, validate: isValidIban },
  { category: "CREDIT_CARD", pattern: /(?<![\d-])\d(?:[ \t-]?\d){12,18}(?![\d-])/g, validate: isCardNumber },
  { category: "US_SSN", pattern: /(?<![\d-])\d{3}-\d{2}-\d{4}(?![\d-])/g, validate: isValidSsn },
  { category: "ROUTING", pattern: /(?<=\b(?:routing|ABA|RTN|transit)(?:[ \t]+(?:number|no\.?|#))?[ \t]*[:#]?[ \t]*)\d{9}\b/gi, validate: isValidAbaRouting },
  { category: "PHONE", pattern: /(?<![\w+])\+\d{1,3}(?:[ \t.-]?\(?\d{1,4}\)?){2,5}\d(?!\d)/g },
  { category: "NAME", pattern: /(?<=\b(?:Mr|Mrs|Ms|Dr|Prof)\.?[ \t]+|\bMiss[ \t]+)[A-Z][a-z'-]+(?:[ \t]+[A-Z][a-z'-]+)?/g }
];
function normalize(text) {
  return text.replace(/[\u200B-\u200D\u2060\uFEFF]/g, "").replace(/[\uFF01-\uFF5E]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 65248));
}
function shield(text, detectors = DEFAULT_DETECTORS) {
  let masked = normalize(text);
  const map = new Map;
  const reverse = new Map;
  const counts = {};
  for (const d of detectors) {
    masked = masked.replace(new RegExp(d.pattern.source, d.pattern.flags), (m) => {
      if (d.validate && !d.validate(m))
        return m;
      const known = reverse.get(m);
      if (known)
        return known;
      const n = (counts[d.category] ?? 0) + 1;
      counts[d.category] = n;
      const ph = `[${d.category}_${n}]`;
      map.set(ph, m);
      reverse.set(m, ph);
      return ph;
    });
  }
  return { masked, map, counts };
}
function unshield(text, map) {
  return text.replace(/\[[A-Z_]+_\d+\]/g, (ph) => map.get(ph) ?? ph);
}

// src/server.ts
var VERSION = "0.1.1";
var LIMITS = { sessionTtlMs: 60 * 60 * 1000, sessions: 500, text: 1e6, storedCharacters: 8000000 };
var MAX_RPC_CHARACTERS = LIMITS.text * 6 + 16384;
var sessions = new Map;
var storedCharacters = 0;
function remove(id) {
  const session = sessions.get(id);
  if (session) {
    storedCharacters -= session.size;
    session.map.clear();
    sessions.delete(id);
  }
}
function prune() {
  for (const [id, session] of sessions)
    if (session.expires <= Date.now())
      remove(id);
}
function clearSessions() {
  for (const id of sessions.keys())
    remove(id);
}
function object(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function text(value, field, max = LIMITS.text) {
  if (typeof value !== "string" || value.length > max)
    throw new Error(`Ungültiges Feld: ${field}.`);
  return value;
}
var summary = (counts) => Object.entries(counts).map(([key, count]) => `${key}: ${count}`).join(", ") || "keine";
var TOOLS = [
  {
    name: "mask_text",
    description: "Maskiert explizit übergebenen Text lokal mit Platzhaltern. Musterbasiert, keine automatische Abfangfunktion. Originale bleiben bis zum Sitzungsablauf im lokalen Prozess; Ausgabe enthält nur maskierten Text, Kategorien und Sitzungsreferenz.",
    inputSchema: { type: "object", properties: { text: { type: "string", maxLength: LIMITS.text, description: "Klartext, der maskiert werden soll. Nur dieser Text wird verarbeitet; er verlässt den lokalen Prozess nicht." } }, required: ["text"], additionalProperties: false },
    annotations: { title: "Text maskieren", readOnlyHint: true, destructiveHint: false, idempotentHint: false, openWorldHint: false }
  },
  {
    name: "scan_text",
    description: "Zählt erkannte sensible Kategorien im übergebenen Text, ohne Fundwerte zurückzugeben. Keine Speicherung der Zuordnungen; keine Garantie, dass unerkannte Geheimnisse fehlen.",
    inputSchema: { type: "object", properties: { text: { type: "string", maxLength: LIMITS.text, description: "Klartext, der nur untersucht wird. Es gehen ausschliesslich Kategorien und Anzahlen in die Antwort." } }, required: ["text"], additionalProperties: false },
    annotations: { title: "Text untersuchen", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
  },
  {
    name: "restore_text",
    description: "Stellt Originale für eine gültige lokale Sitzung wieder her. ACHTUNG: Die Ausgabe enthält Originale und ist für den aufrufenden Client und gegebenenfalls sein Modell sichtbar. Für rein lokale Wiederherstellung die Shield-Bibliothek ausserhalb des Modellkontexts verwenden.",
    inputSchema: { type: "object", properties: { text: { type: "string", maxLength: LIMITS.text, description: "Maskierter Text mit Platzhaltern aus einer früheren mask_text-Ausgabe." }, session_id: { type: "string", maxLength: 64, description: "Sitzungsreferenz aus derselben mask_text-Ausgabe; gilt nur im lokalen Prozess und verfällt spätestens nach 60 Minuten." } }, required: ["text", "session_id"], additionalProperties: false },
    annotations: { title: "Originale wiederherstellen", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
  }
];
var failure = (message) => ({ isError: true, content: [{ type: "text", text: message }] });
function callTool(name, input) {
  prune();
  if (!TOOLS.some((tool) => tool.name === name))
    return failure("Unbekanntes Werkzeug.");
  const fields = name === "restore_text" ? ["text", "session_id"] : ["text"];
  if (!object(input) || Object.keys(input).some((key) => !fields.includes(key)))
    return failure("Ungültige Werkzeugargumente.");
  try {
    const source = text(input["text"], "text");
    if (name === "restore_text") {
      const session = sessions.get(text(input["session_id"], "session_id", 64));
      if (!session)
        return failure("Unbekannte oder abgelaufene Sitzung.");
      return { content: [{ type: "text", text: unshield(source, session.map) }] };
    }
    const result = shield(source);
    if (name === "scan_text")
      return { content: [{ type: "text", text: `Erkannt: ${summary(result.counts)}` }], structuredContent: { counts: result.counts, clean: result.map.size === 0 } };
    const size = [...result.map].reduce((sum, [key, value]) => sum + key.length + value.length, 0);
    while (sessions.size >= LIMITS.sessions || storedCharacters + size > LIMITS.storedCharacters) {
      const oldest = sessions.keys().next().value;
      if (oldest === undefined)
        return failure("Lokale Speichergrenze erreicht.");
      remove(oldest);
    }
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    const id = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
    sessions.set(id, { map: result.map, expires: Date.now() + LIMITS.sessionTtlMs, size });
    storedCharacters += size;
    return { content: [{ type: "text", text: result.masked }], structuredContent: { masked: result.masked, session_id: id, counts: result.counts } };
  } catch {
    return failure("Ungültige Eingabe oder lokale Verarbeitung fehlgeschlagen.");
  }
}
function handle(input) {
  const valid = object(input) && input["jsonrpc"] === "2.0" && typeof input["method"] === "string" && (input["id"] === undefined || input["id"] === null || typeof input["id"] === "string" || typeof input["id"] === "number" && Number.isFinite(input["id"])) && (input["params"] === undefined || object(input["params"]));
  if (!valid)
    return { jsonrpc: "2.0", id: null, error: { code: -32600, message: "Ungültige JSON-RPC-Anfrage." } };
  if (input["id"] === undefined)
    return null;
  const id = input["id"];
  const ok = (result) => ({ jsonrpc: "2.0", id, ...result ? { result } : {} });
  const params = object(input["params"]) ? input["params"] : {};
  switch (input["method"]) {
    case "initialize": {
      const requested = params["protocolVersion"];
      const versions = ["2024-11-05", "2025-03-26", "2025-06-18"];
      return ok({ protocolVersion: typeof requested === "string" && versions.includes(requested) ? requested : "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "promptaudit", title: "PromptAudit Shield", version: VERSION }, instructions: "Nur explizit übergebene Inhalte werden maskiert; keine automatische Abfangfunktion. restore_text gibt Originale an den aufrufenden Client zurück. Sitzungen verfallen spätestens 60 Minuten nach Erstellung oder früher bei Speicherverdrängung." });
    }
    case "ping":
      return ok({});
    case "tools/list":
      return ok({ tools: TOOLS });
    case "tools/call":
      if (typeof params["name"] !== "string")
        return { jsonrpc: "2.0", id, error: { code: -32602, message: "Werkzeugname fehlt." } };
      return ok(callTool(params["name"], params["arguments"] ?? {}));
    default:
      return { jsonrpc: "2.0", id, error: { code: -32601, message: "Unbekannte Methode." } };
  }
}

// src/setup.ts
import { lstatSync, existsSync, readFileSync, mkdirSync, writeFileSync, renameSync, unlinkSync } from "node:fs";
import { dirname, join, resolve, parse } from "node:path";
import { randomUUID } from "node:crypto";
var CLIENTS = ["claude", "cursor", "windsurf"];
var SERVER_CONFIG = { command: "npx", args: ["-y", "@promptaudit/mcp@0.1.1"] };
var MAX_CONFIG_BYTES = 1e6;
function configPath(client, env) {
  if (client === "cursor")
    return join(env.home, ".cursor", "mcp.json");
  if (client === "windsurf")
    return join(env.home, ".codeium", "windsurf", "mcp_config.json");
  if (env.platform === "darwin")
    return join(env.home, "Library", "Application Support", "Claude", "claude_desktop_config.json");
  if (env.platform === "win32") {
    if (!env.appData)
      throw new Error("APPDATA fehlt; Claude-Konfiguration nicht geändert.");
    return join(env.appData, "Claude", "claude_desktop_config.json");
  }
  return join(env.home, ".config", "Claude", "claude_desktop_config.json");
}
function object2(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function mergeConfig(source) {
  let config;
  try {
    config = JSON.parse(source);
  } catch {
    throw new Error("Ungültige JSON-Konfiguration; keine Änderung.");
  }
  if (!object2(config))
    throw new Error("Konfiguration muss ein JSON-Objekt sein.");
  const servers = config["mcpServers"] ?? {};
  if (!object2(servers))
    throw new Error("mcpServers muss ein JSON-Objekt sein.");
  const existing = servers["promptaudit"];
  if (existing !== undefined) {
    if (object2(existing) && existing["command"] === SERVER_CONFIG.command && JSON.stringify(existing["args"]) === JSON.stringify(SERVER_CONFIG.args) && Object.keys(existing).every((key) => key === "command" || key === "args")) {
      return { content: source, unchanged: true };
    }
    throw new Error("Abweichender PromptAudit-Eintrag vorhanden; keine Überschreibung.");
  }
  return { content: JSON.stringify({ ...config, mcpServers: { ...servers, promptaudit: SERVER_CONFIG } }, null, 2) + `
`, unchanged: false };
}
function rejectSymlinks(path) {
  let current = resolve(path);
  while (current !== parse(current).root) {
    try {
      if (lstatSync(current).isSymbolicLink())
        throw new Error("Symbolischer Link im Konfigurationspfad; keine Änderung.");
    } catch (error) {
      if (!object2(error) || error["code"] !== "ENOENT")
        throw error;
    }
    current = dirname(current);
  }
}
function setupClient(client, env, write = false, explicit = false) {
  const path = configPath(client, env);
  rejectSymlinks(path);
  if (!explicit && !existsSync(dirname(path)))
    return { client, path, status: "not-found" };
  const present = existsSync(path);
  if (present && (!lstatSync(path).isFile() || lstatSync(path).size > MAX_CONFIG_BYTES)) {
    throw new Error("Konfiguration ist keine kleine reguläre Datei; keine Änderung.");
  }
  const source = present ? readFileSync(path, "utf8") : "{}";
  const merged = mergeConfig(source);
  if (merged.unchanged)
    return { client, path, status: "unchanged" };
  if (!write)
    return { client, path, status: "preview" };
  mkdirSync(dirname(path), { recursive: true, mode: 448 });
  rejectSymlinks(path);
  if (existsSync(path) !== present || present && readFileSync(path, "utf8") !== source) {
    throw new Error("Konfiguration wurde zwischenzeitlich geändert; bitte erneut prüfen.");
  }
  const suffix = randomUUID();
  const backup = present ? `${path}.promptaudit-backup-${suffix}` : undefined;
  if (backup)
    writeFileSync(backup, source, { flag: "wx", mode: 384 });
  const temporary = `${path}.promptaudit-${suffix}.tmp`;
  try {
    writeFileSync(temporary, merged.content, { flag: "wx", mode: 384 });
    renameSync(temporary, path);
  } finally {
    if (existsSync(temporary))
      unlinkSync(temporary);
  }
  return { client, path, status: "written", ...backup ? { backup } : {} };
}

// src/cli.ts
var HELP = `promptaudit-mcp ${VERSION} — lokale Maskierung von Personendaten und Geheimnissen

Aufruf:
  promptaudit-mcp                     MCP-Server über stdio starten
  promptaudit-mcp mask [datei]         maskierten Text ausgeben (sonst Standardeingabe)
  promptaudit-mcp scan [datei]         Kategorien als JSON; Status 1 bei Funden, 2 bei Fehlern
  promptaudit-mcp init                 Einrichtungsvorschau, keine Änderung
  promptaudit-mcp init --client cursor|claude|windsurf|all [--write]
  promptaudit-mcp --version | --help

Nur explizit übergebene Inhalte werden verarbeitet; keine automatische Abfangfunktion.
--write ändert die Konfiguration mit Sicherung. npx kann das Paket aus npm laden.`;
function read(file) {
  const fd = file ? openSync(file, "r") : 0;
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const chunk = Buffer.alloc(16384);
      const size = readSync(fd, chunk, 0, chunk.length, null);
      if (size === 0)
        break;
      total += size;
      if (total > LIMITS.text * 4)
        throw new Error("Eingabegrenze überschritten.");
      chunks.push(chunk.subarray(0, size));
    }
    const source = Buffer.concat(chunks).toString("utf8");
    if (source.length > LIMITS.text)
      throw new Error("Eingabegrenze überschritten.");
    return source;
  } finally {
    if (file)
      closeSync(fd);
  }
}
function serve() {
  let pending = "";
  let discarding = false;
  const parseError = () => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Ungültige oder zu grosse JSON-Eingabe." } }) + `
`);
  const dispatch = (line) => {
    if (!line.trim())
      return;
    try {
      const out = handle(JSON.parse(line));
      if (out)
        process.stdout.write(JSON.stringify(out) + `
`);
    } catch {
      parseError();
    }
  };
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", (chunk) => {
    const pieces = chunk.split(`
`);
    pieces.forEach((piece, index) => {
      if (!discarding) {
        if (pending.length + piece.length > MAX_RPC_CHARACTERS) {
          pending = "";
          discarding = true;
          parseError();
        } else
          pending += piece;
      }
      if (index < pieces.length - 1) {
        if (!discarding)
          dispatch(pending);
        pending = "";
        discarding = false;
      }
    });
  });
  process.stdin.on("end", () => {
    if (!discarding)
      dispatch(pending);
    clearSessions();
  });
  for (const signal of ["SIGINT", "SIGTERM"])
    process.on(signal, () => {
      clearSessions();
      process.exit(0);
    });
}
function main() {
  const [command, ...args] = process.argv.slice(2);
  if (command === "--help" || command === "-h") {
    console.log(HELP);
    return;
  }
  if (command === "--version" || command === "-v") {
    console.log(VERSION);
    return;
  }
  if (command === "init") {
    let chosen = "all";
    let write = false;
    for (let i = 0;i < args.length; i++) {
      if (args[i] === "--write")
        write = true;
      else if (args[i] === "--client") {
        const client = args[++i];
        if (client !== "all" && !CLIENTS.some((candidate) => candidate === client))
          throw new Error("Unbekannter Client.");
        chosen = client;
      } else
        throw new Error("Unbekannte Einrichtungsoption.");
    }
    const env = { home: homedir(), platform: process.platform, ...process.env["APPDATA"] ? { appData: process.env["APPDATA"] } : {} };
    const clients = chosen === "all" ? CLIENTS : [chosen];
    for (const client of clients) {
      const result = setupClient(client, env, write, chosen !== "all");
      const labels = { preview: "Vorschau – keine Änderung", written: "Konfiguration gespeichert", unchanged: "Bereits konfiguriert", "not-found": "Kein Konfigurationsordner gefunden" };
      console.log(`${client}: ${labels[result.status]}`);
      if (result.backup)
        console.log("Sicherung neben der ursprünglichen Konfiguration erstellt.");
    }
    if (!write)
      console.log("Für Änderungen erneut mit --write aufrufen. Keine automatische Eingabemaskierung im Client.");
    return;
  }
  if (args.length > (command === "scan" || command === "mask" ? 1 : 0))
    throw new Error("Zu viele Argumente.");
  if (command === "mask" || command === "scan") {
    const result = shield(read(args[0]));
    if (command === "mask")
      process.stdout.write(result.masked);
    else {
      console.log(JSON.stringify({ clean: result.map.size === 0, counts: result.counts }));
      process.exitCode = result.map.size === 0 ? 0 : 1;
    }
    return;
  }
  if (command === undefined || command === "serve") {
    serve();
    return;
  }
  throw new Error("Unbekannter Befehl.");
}
try {
  main();
} catch {
  console.error("Aufruf oder lokale Verarbeitung fehlgeschlagen; keine Eingabeinhalte ausgegeben. Hilfe: --help");
  process.exitCode = 2;
}
