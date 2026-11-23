#!/usr/bin/env node
// src/cli.ts
import { createInterface } from "node:readline";
import { readFileSync } from "node:fs";

// ../shield/src/validators.ts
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

// ../shield/src/index.ts
var DEFAULT_DETECTORS = [
  { category: "PRIVATE_KEY", pattern: /-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----[\s\S]*?-----END (?:[A-Z]+ )?PRIVATE KEY-----/g },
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
var VERSION = "0.1.0";
var SESSION_TTL_MS = 60 * 60 * 1000;
var MAX_SESSIONS = 500;
var MAX_TEXT = 1e6;
var sessions = new Map;
function newId() {
  const b = new Uint8Array(12);
  crypto.getRandomValues(b);
  return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
}
function prune(now = Date.now()) {
  for (const [id, s] of sessions)
    if (s.expires < now)
      sessions.delete(id);
  while (sessions.size > MAX_SESSIONS)
    sessions.delete(sessions.keys().next().value);
}
function text(v, field) {
  if (typeof v !== "string")
    throw new Error(`'${field}' must be a string`);
  if (v.length > MAX_TEXT)
    throw new Error(`'${field}' exceeds ${MAX_TEXT} characters`);
  return v;
}
var summary = (c) => Object.entries(c).map(([k, n]) => `${k}: ${n}`).join(", ") || "none";
var TOOLS = [
  {
    name: "mask_text",
    description: "Locally replace PII and secrets (API keys, private keys, JWTs, IBAN, cards, SSN, e-mail, phone, names after titles) with placeholders like [EMAIL_1]. Use before sending user text to any model or external tool. Returns masked text and a session_id; originals stay in this local process.",
    inputSchema: { type: "object", properties: { text: { type: "string", description: "Text to mask." } }, required: ["text"], additionalProperties: false },
    annotations: { readOnlyHint: true, openWorldHint: false }
  },
  {
    name: "scan_text",
    description: "Report which sensitive categories occur in a text (counts only, no values, text unchanged).",
    inputSchema: { type: "object", properties: { text: { type: "string" } }, required: ["text"], additionalProperties: false },
    annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false }
  },
  {
    name: "restore_text",
    description: "Put the original values back into text containing placeholders from a mask_text session. Warning: the result contains the originals and becomes visible to the calling client/model; only use it for the final output shown to the user.",
    inputSchema: { type: "object", properties: { text: { type: "string" }, session_id: { type: "string" } }, required: ["text", "session_id"], additionalProperties: false },
    annotations: { readOnlyHint: true, openWorldHint: false }
  }
];
function callTool(name, args) {
  prune();
  if (name === "mask_text") {
    const r = shield(text(args["text"], "text"));
    const id = newId();
    sessions.set(id, { map: r.map, expires: Date.now() + SESSION_TTL_MS });
    return { content: [{ type: "text", text: r.masked }], structuredContent: { masked: r.masked, session_id: id, counts: r.counts } };
  }
  if (name === "scan_text") {
    const r = shield(text(args["text"], "text"));
    return { content: [{ type: "text", text: `Found: ${summary(r.counts)}` }], structuredContent: { counts: r.counts, clean: r.map.size === 0 } };
  }
  if (name === "restore_text") {
    const s = sessions.get(text(args["session_id"], "session_id"));
    if (!s)
      return { isError: true, content: [{ type: "text", text: "Unknown or expired session_id." }] };
    const out = unshield(text(args["text"], "text"), s.map);
    return { content: [{ type: "text", text: out }] };
  }
  return { isError: true, content: [{ type: "text", text: `Unknown tool: ${name}` }] };
}
function handle(msg) {
  const ok = (result) => ({ jsonrpc: "2.0", id: msg.id ?? null, result });
  const err = (code, message) => ({ jsonrpc: "2.0", id: msg.id ?? null, error: { code, message } });
  if (msg.id === undefined)
    return null;
  switch (msg.method) {
    case "initialize":
      return ok({
        protocolVersion: msg.params?.["protocolVersion"] ?? "2025-06-18",
        capabilities: { tools: {} },
        serverInfo: { name: "promptaudit", title: "PromptAudit Shield", version: VERSION },
        instructions: "Call mask_text on any user content before it leaves this machine; work with placeholders; call restore_text only for the final answer to the user."
      });
    case "ping":
      return ok({});
    case "tools/list":
      return ok({ tools: TOOLS });
    case "tools/call": {
      const p = msg.params ?? {};
      try {
        return ok(callTool(String(p["name"]), p["arguments"] ?? {}));
      } catch (e) {
        return ok({ isError: true, content: [{ type: "text", text: e.message }] });
      }
    }
    default:
      return err(-32601, `Method not found: ${msg.method}`);
  }
}

// src/cli.ts
var HELP = `promptaudit-mcp ${VERSION} — local PII & secret masking

Usage:
  promptaudit-mcp                 start MCP server on stdio (Claude Desktop, Cursor, ...)
  promptaudit-mcp mask [file]     print masked text (stdin if no file)
  promptaudit-mcp scan [file]     print category counts as JSON; exit 1 if anything found (CI)
  promptaudit-mcp --version | --help`;
var read = (f) => readFileSync(f ?? 0, "utf8");
var [cmd, file] = process.argv.slice(2);
if (cmd === "--help" || cmd === "-h")
  console.log(HELP);
else if (cmd === "--version" || cmd === "-v")
  console.log(VERSION);
else if (cmd === "mask")
  process.stdout.write(shield(read(file)).masked);
else if (cmd === "scan") {
  const r = shield(read(file));
  console.log(JSON.stringify({ clean: r.map.size === 0, counts: r.counts }));
  process.exit(r.map.size === 0 ? 0 : 1);
} else if (cmd === undefined || cmd === "serve") {
  const rl = createInterface({ input: process.stdin });
  rl.on("line", (line) => {
    if (!line.trim())
      return;
    let out;
    try {
      out = handle(JSON.parse(line));
    } catch {
      out = { jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } };
    }
    if (out)
      process.stdout.write(JSON.stringify(out) + `
`);
  });
} else {
  console.error(HELP);
  process.exit(2);
}
