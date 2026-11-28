import { closeSync, openSync, readSync } from "node:fs";
import { homedir } from "node:os";
import { shield } from "./shield/index";
import { clearSessions, handle, LIMITS, MAX_RPC_CHARACTERS, VERSION } from "./server";
import { CLIENTS, setupClient, type Client } from "./setup";

const HELP = `promptaudit-mcp ${VERSION} — local masking of personal data and secrets

Usage:
  promptaudit-mcp                     start the MCP server over stdio
  promptaudit-mcp mask [file]         output masked text (stdin if no file is supplied)
  promptaudit-mcp scan [file]         categories as JSON; exit 1 for matches, 2 for errors
  promptaudit-mcp init                 preview setup without changes
  promptaudit-mcp init --client cursor|claude|windsurf|all [--write]
  promptaudit-mcp --version | --help

Only explicitly supplied content is processed; no automatic interception.
--write changes configuration with a backup. npx may download the package from npm.`;

function read(file?: string): string {
  const fd = file ? openSync(file, "r") : 0;
  const chunks: Buffer[] = [];
  let total = 0;
  try {
    while (true) {
      const chunk = Buffer.alloc(16_384);
      const size = readSync(fd, chunk, 0, chunk.length, null);
      if (size === 0) break;
      total += size;
      if (total > LIMITS.text * 4) throw new Error("Input limit exceeded.");
      chunks.push(chunk.subarray(0, size));
    }
    const source = Buffer.concat(chunks).toString("utf8");
    if (source.length > LIMITS.text) throw new Error("Input limit exceeded.");
    return source;
  } finally { if (file) closeSync(fd); }
}

function serve(): void {
  let pending = "";
  let discarding = false;
  const parseError = () => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Invalid or oversized JSON input." } }) + "\n");
  const dispatch = (line: string) => {
    if (!line.trim()) return;
    try { const out = handle(JSON.parse(line)); if (out) process.stdout.write(JSON.stringify(out) + "\n"); }
    catch { parseError(); }
  };
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", (chunk: string) => {
    const pieces = chunk.split("\n");
    pieces.forEach((piece, index) => {
      if (!discarding) {
        if (pending.length + piece.length > MAX_RPC_CHARACTERS) { pending = ""; discarding = true; parseError(); }
        else pending += piece;
      }
      if (index < pieces.length - 1) {
        if (!discarding) dispatch(pending);
        pending = ""; discarding = false;
      }
    });
  });
  process.stdin.on("end", () => { if (!discarding) dispatch(pending); clearSessions(); });
  for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => { clearSessions(); process.exit(0); });
}

function main(): void {
  const [command, ...args] = process.argv.slice(2);
  if (command === "--help" || command === "-h") { console.log(HELP); return; }
  if (command === "--version" || command === "-v") { console.log(VERSION); return; }
  if (command === "init") {
    let chosen: Client | "all" = "all";
    let write = false;
    for (let i = 0; i < args.length; i++) {
      if (args[i] === "--write") write = true;
      else if (args[i] === "--client") {
        const client = args[++i];
        if (client !== "all" && !CLIENTS.some((candidate) => candidate === client)) throw new Error("Unknown client.");
        chosen = client as Client | "all";
      } else throw new Error("Unknown setup option.");
    }
    const env = { home: homedir(), platform: process.platform, ...(process.env["APPDATA"] ? { appData: process.env["APPDATA"] } : {}) };
    const clients = chosen === "all" ? CLIENTS : [chosen];
    for (const client of clients) {
      const result = setupClient(client, env, write, chosen !== "all");
      const labels = { preview: "Preview – no changes", written: "Configuration saved", unchanged: "Already configured", "not-found": "No configuration directory found" };
      console.log(`${client}: ${labels[result.status]}`);
      if (result.backup) console.log("Backup created alongside the original configuration.");
    }
    if (!write) console.log("Run again with --write to make changes. No automatic prompt masking in the client.");
    return;
  }
  if (args.length > (command === "scan" || command === "mask" ? 1 : 0)) throw new Error("Too many arguments.");
  if (command === "mask" || command === "scan") {
    const result = shield(read(args[0]));
    if (command === "mask") process.stdout.write(result.masked);
    else { console.log(JSON.stringify({ clean: result.map.size === 0, counts: result.counts })); process.exitCode = result.map.size === 0 ? 0 : 1; }
    return;
  }
  if (command === undefined || command === "serve") { serve(); return; }
  throw new Error("Unknown command.");
}
try { main(); } catch { console.error("Invocation or local processing failed; no input contents disclosed. Help: --help"); process.exitCode = 2; }
