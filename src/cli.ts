import { realpathSync } from "node:fs";
import { homedir } from "node:os";
import { resolve } from "node:path";
import { shield } from "./shield/index";
import { clearSessions, configureFiles, configureTerms, handle, MAX_RPC_CHARACTERS, parseTermsFile, VERSION } from "./server";
import { readWorkspaceFile, workspaceRoot } from "./file";
import { CLIENTS, setupClient, SetupError, type Client } from "./setup";
import { readText, scanPath, scanStaged } from "./scan";
import { installHook } from "./hook";

const HELP = `promptaudit-mcp ${VERSION} — local masking of personal data and secrets

Usage:
  promptaudit-mcp                     start the MCP server over stdio
  promptaudit-mcp serve [--root <directory>] [--no-files] [--terms-file <path>]
                                      file tools exist only with --root and read below it;
                                      --terms-file needs --root and names a text file below it
                                      (one term per line), applied to every mask and scan call
  promptaudit-mcp mask [file]         output masked text (stdin if no file is supplied)
  promptaudit-mcp scan [path]         scan stdin, a file or directory; categories only
  promptaudit-mcp scan --staged       inspect full staged changed files, not working copies
  promptaudit-mcp hook install [--write | --dry-run]   preview by default
  promptaudit-mcp init                 preview setup without changes
  promptaudit-mcp init --client cursor|claude|windsurf|all [--write]
  promptaudit-mcp --version | --help

Scan exit codes: 0 no supported match, 1 matches, 2 incomplete/error.
clean: true means no known pattern matched, not that the input is free of secrets.
JSON stays on stdout; the pattern-only summary is written to stderr.
Directories skip .git and node_modules; binary files and symlinks fail closed.
Hooks use this local installation, never npx at commit time. Existing hooks are preserved.
Only explicitly supplied content is processed; no automatic interception.
--write changes configuration with a backup. npx may download the package from npm.`;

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

function scanNotice(clean: boolean): void {
  console.error(clean ? "No known pattern found; this is not proof that the input is free of secrets." : "Known patterns found; review the category counts.");
}

function main(): void {
  const [command, ...args] = process.argv.slice(2);
  if (command === "--help" || command === "-h") { console.log(HELP); return; }
  if (command === "--version" || command === "-v") { console.log(VERSION); return; }
  if (command === "hook") {
    if (args[0] !== "install" || args.length > 2 || (args[1] !== undefined && args[1] !== "--write" && args[1] !== "--dry-run")) {
      throw new Error("Unknown hook option.");
    }
    const script = process.argv[1];
    if (!script) throw new Error("Local CLI path missing.");
    const result = installHook(process.cwd(), realpathSync(process.execPath), realpathSync(resolve(script)), args[1] === "--write");
    console.log(JSON.stringify(result));
    return;
  }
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
  if ((command === "scan" || command === "mask") && args.length > 1) throw new Error("Too many arguments.");
  if (command === "mask" || command === "scan") {
    const path = args[0];
    if (path?.startsWith("--") && !(command === "scan" && path === "--staged")) throw new Error("Unknown scan option.");
    if (command === "scan" && path !== undefined) {
      const report = path === "--staged" ? scanStaged(process.cwd()) : scanPath(path);
      console.log(JSON.stringify(report));
      scanNotice(report.clean);
      process.exitCode = report.clean ? 0 : 1;
      return;
    }
    const result = shield(readText(path).text);
    try {
      if (command === "mask") process.stdout.write(result.masked);
      else { console.log(JSON.stringify({ clean: result.map.size === 0, counts: result.counts })); scanNotice(result.map.size === 0); process.exitCode = result.map.size === 0 ? 0 : 1; }
    } finally { result.map.clear(); }
    return;
  }
  if (command === undefined || command === "serve" || command === "--root" || command === "--no-files" || command === "--terms-file") {
    const options = command === "serve" || command === undefined ? args : [command, ...args];
    let root: string | undefined, enabled = true, termsFile: string | undefined;
    for (let i = 0; i < options.length; i++) {
      if (options[i] === "--no-files") enabled = false;
      else if (options[i] === "--root" && options[i + 1] !== undefined && root === undefined) root = options[++i];
      else if (options[i] === "--terms-file" && options[i + 1] !== undefined && termsFile === undefined) termsFile = options[++i];
      else throw new Error("Unknown server option.");
    }
    // Without --root there are no file tools. A --root that is missing or too broad stops the start.
    configureFiles({ enabled, ...(root === undefined ? {} : { root }) });
    // The terms file is read once at start, under the same rules as a project file; a missing or invalid one stops the start.
    if (termsFile !== undefined) {
      if (root === undefined) throw new Error("--terms-file needs --root.");
      configureTerms(parseTermsFile(readWorkspaceFile(workspaceRoot(root), termsFile).text));
    }
    serve();
    return;
  }
  throw new Error("Unknown command.");
}
try { main(); } catch (error) { console.error(error instanceof SetupError ? error.message : "Invocation or local processing failed; no input contents disclosed. Help: --help"); process.exitCode = 2; }
