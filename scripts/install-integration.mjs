#!/usr/bin/env node
// Installation and integration checks for a real npm installation of @promptaudit/mcp.
// Plain Node, no dependencies, fictional data only. Runs on Windows, macOS and Linux:
//   node scripts/install-integration.mjs <tarball | directory with one .tgz | published version> [--report <file>]
// Every check runs and is reported; any "fail" makes the exit code 1. "skip" and "info" never hide a failure.
import { spawn, spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir, platform, release, tmpdir, arch } from "node:os";
import { dirname, join, parse, resolve, sep } from "node:path";

const NAME = "@promptaudit/mcp";
const WINDOWS = process.platform === "win32";
const args = process.argv.slice(2);
const reportIndex = args.indexOf("--report");
const reportFile = reportIndex >= 0 ? args[reportIndex + 1] : undefined;
const source = args.find((value, index) => !value.startsWith("--") && (reportIndex < 0 || index !== reportIndex + 1));
if (!source) { console.error("Usage: install-integration.mjs <tarball | directory | version> [--report <file>]"); process.exit(2); }

// A version number installs the published package from npm; anything else must be a local tarball.
const published = /^\d+\.\d+\.\d+$/.test(source);
let spec = `${NAME}@${source}`;
if (!published) {
  let file = resolve(source);
  if (statSync(file).isDirectory()) {
    const found = readdirSync(file).filter((entry) => entry.endsWith(".tgz"));
    if (found.length !== 1) { console.error("Expected exactly one .tgz in the directory."); process.exit(2); }
    file = join(file, found[0]);
  }
  spec = file;
}

// Fictional fixtures, assembled at run time so that no scanner reads them as real data.
const EMAIL = ["anna.muster", "example.com"].join("@");
const EMAIL_2 = ["jan.beispiel", "example.org"].join("@");
const TERM = "Projekt Nordlicht";

const results = [];
const record = (status, name, detail = "") => { results.push({ status, name, detail }); console.log(`${status.toUpperCase().padEnd(4)} ${name}${detail ? " — " + detail : ""}`); };
async function check(name, body) {
  try { const detail = await body(); record("pass", name, typeof detail === "string" ? detail : ""); }
  catch (error) {
    if (error instanceof Skip) record("skip", name, error.message);
    else record("fail", name, error instanceof Error ? error.message : String(error));
  }
}
class Skip extends Error {}
const must = (condition, message) => { if (!condition) throw new Error(message); };
const equal = (actual, expected, label) => { if (actual !== expected) throw new Error(`${label}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`); };

const quote = (value) => (/[\s"&()^]/.test(value) ? `"${value}"` : value);
/** Through the system shell, the way a person types it: needed for npm and npx, which are .cmd files on Windows. */
function shell(command, parts, options = {}) {
  return spawnSync([command, ...parts.map(quote)].join(" "), { shell: true, encoding: "utf8", timeout: 240_000, ...options });
}
/** Direct process start without a shell. */
function direct(command, parts, options = {}) {
  return spawnSync(command, parts, { encoding: "utf8", timeout: 120_000, ...options });
}

/** Minimal MCP client over stdio: newline-delimited JSON-RPC, one pending promise per id. */
class Client {
  constructor(command, parts, options = {}) {
    this.child = options.shell
      ? spawn([command, ...parts.map(quote)].join(" "), { shell: true, stdio: ["pipe", "pipe", "pipe"], ...options })
      : spawn(command, parts, { stdio: ["pipe", "pipe", "pipe"], ...options });
    this.pending = new Map(); this.buffer = ""; this.next = 1; this.stderr = ""; this.failure = undefined;
    this.child.stdout.setEncoding("utf8");
    this.child.stdout.on("data", (chunk) => {
      this.buffer += chunk;
      let index;
      while ((index = this.buffer.indexOf("\n")) >= 0) {
        const line = this.buffer.slice(0, index).trim(); this.buffer = this.buffer.slice(index + 1);
        if (!line) continue;
        let message; try { message = JSON.parse(line); } catch { this.failure = "Non-JSON output on protocol stdout."; continue; }
        const waiting = this.pending.get(message.id); if (waiting) { this.pending.delete(message.id); waiting(message); }
      }
    });
    this.child.stderr.setEncoding("utf8");
    this.child.stderr.on("data", (chunk) => { this.stderr += chunk; });
    this.child.on("error", (error) => { this.failure = error.code ?? error.message; for (const waiting of this.pending.values()) waiting({ error: { message: this.failure } }); });
    this.exited = new Promise((done) => this.child.on("close", (code) => { this.code = code; for (const waiting of this.pending.values()) waiting({ error: { message: `Server exited with code ${code}.` } }); done(code); }));
  }
  request(method, params, timeout = 60_000) {
    const id = this.next++;
    return new Promise((done, fail) => {
      const timer = setTimeout(() => { this.pending.delete(id); fail(new Error(`No answer to ${method} within ${timeout / 1000} s.`)); }, timeout);
      this.pending.set(id, (message) => { clearTimeout(timer); if (message.error) fail(new Error(`${method}: ${message.error.message}`)); else done(message.result); });
      if (this.failure) { clearTimeout(timer); fail(new Error(this.failure)); return; }
      this.child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, ...(params === undefined ? {} : { params }) }) + "\n");
    });
  }
  async start() {
    const result = await this.request("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "install-integration", version: "1" } });
    this.child.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) + "\n");
    return result;
  }
  async tool(name, input) {
    const result = await this.request("tools/call", { name, arguments: input });
    return { error: result.isError === true, text: result.content?.[0]?.text ?? "", data: result.structuredContent };
  }
  async stop() { this.child.stdin.end(); const timer = setTimeout(() => this.child.kill(), 10_000); const code = await this.exited; clearTimeout(timer); return code; }
}

// A directory name with a space, as in "Program Files" or "Application Support".
const work = realpathSync(mkdtempSync(join(tmpdir(), "promptaudit install ")));
const unresolved = join(tmpdir(), work.slice(work.lastIndexOf(sep) + 1));
const project = join(work, "project");
const cli = join(project, "node_modules", "@promptaudit", "mcp", "dist", "cli.js");
const node = process.execPath;
let version = published ? source : "";

console.log(`Platform: ${platform()} ${release()} ${arch()} · Node ${process.version} · source: ${published ? spec : "local tarball"}`);
mkdirSync(project, { recursive: true });
writeFileSync(join(project, "package.json"), JSON.stringify({ name: "install-check", private: true, version: "1.0.0" }));

await check("npm install into an empty project", () => {
  const run = shell("npm", ["install", "--no-audit", "--no-fund", spec], { cwd: project });
  must(run.status === 0, `npm exited with ${run.status}: ${(run.stderr ?? "").slice(-300)}`);
  const manifest = JSON.parse(readFileSync(join(dirname(dirname(cli)), "package.json"), "utf8"));
  equal(manifest.name, NAME, "package name");
  if (published) equal(manifest.version, source, "installed version"); else version = manifest.version;
  return `version ${manifest.version}`;
});
if (!existsSync(cli)) { record("fail", "installed entry point exists", "dist/cli.js is missing; remaining checks cannot run"); finish(); }

await check("installation adds no other package", () => {
  const top = readdirSync(join(project, "node_modules")).filter((entry) => !entry.startsWith("."));
  equal(JSON.stringify(top), JSON.stringify(["@promptaudit"]), "node_modules");
  equal(JSON.stringify(readdirSync(join(project, "node_modules", "@promptaudit"))), JSON.stringify(["mcp"]), "scope directory");
});

await check("command shim created by npm", () => {
  const bin = join(project, "node_modules", ".bin");
  if (WINDOWS) { must(existsSync(join(bin, "promptaudit-mcp.cmd")), "promptaudit-mcp.cmd is missing"); return "promptaudit-mcp.cmd"; }
  must((statSync(join(bin, "promptaudit-mcp")).mode & 0o111) !== 0, "shim is not executable");
  return "executable link";
});

await check("installed command reports its version (npx, system shell)", () => {
  const run = shell("npx", ["--no-install", "promptaudit-mcp", "--version"], { cwd: project });
  equal(run.status, 0, "exit code"); equal(run.stdout.trim(), version, "version");
  return run.stdout.trim();
});

await check("mask from standard input through the installed command", () => {
  const run = shell("npx", ["--no-install", "promptaudit-mcp", "mask"], { cwd: project, input: `Contact ${EMAIL} today.\r\n` });
  equal(run.status, 0, "exit code"); equal(run.stdout, "Contact [EMAIL_1] today.\r\n", "masked output");
});

const data = join(project, "data");
mkdirSync(data);
const csv = `name,email\r\nAnna,${EMAIL}\r\nJan,${EMAIL_2}\r\n`;
writeFileSync(join(data, "customers.csv"), csv);
writeFileSync(join(project, "clean.txt"), "Nothing to see here.\r\n");
writeFileSync(join(project, "Zürich Kunden.csv"), `name;email\nAnna;${EMAIL}\n`);
writeFileSync(join(project, "terms.txt"), `# fictional project name\r\n${TERM}\r\n`);
writeFileSync(join(work, "outside.txt"), `outside marker ${EMAIL}\n`);

await check("scan exit codes: 0 clean, 1 match, 2 missing file", () => {
  const clean = direct(node, [cli, "scan", "clean.txt"], { cwd: project });
  const match = direct(node, [cli, "scan", join("data", "customers.csv")], { cwd: project });
  const missing = direct(node, [cli, "scan", "absent.txt"], { cwd: project });
  equal(clean.status, 0, "clean"); equal(match.status, 1, "match"); equal(missing.status, 2, "missing");
  equal(JSON.parse(match.stdout).counts.EMAIL, 2, "email count");
  must(!match.stdout.includes(EMAIL) && !match.stderr.includes(EMAIL), "scan output disclosed a value");
});

await check("scan a directory given as an absolute path", () => {
  const run = direct(node, [cli, "scan", data], { cwd: work });
  equal(run.status, 1, "exit code"); equal(JSON.parse(run.stdout).files, 1, "files");
});

if (unresolved !== work) {
  // Informational: the temporary directory of this machine is reached through a link (usual on macOS).
  const run = direct(node, [cli, "scan", join(unresolved, "project", "clean.txt")], { cwd: work });
  record("info", "scan through a linked parent directory", run.status === 0 ? "accepted" : `refused with exit code ${run.status} (links fail closed)`);
}

await check("server over stdio without --root lists seven tools", async () => {
  const client = new Client(node, [cli], { cwd: project });
  try {
    const hello = await client.start(); equal(hello.serverInfo.version, version, "server version");
    const names = (await client.request("tools/list")).tools.map((tool) => tool.name);
    equal(names.length, 7, "tool count"); must(!names.includes("mask_file"), "file tool present without --root");
    must(!client.failure, client.failure ?? "");
  } finally { equal(await client.stop(), 0, "server exit code"); }
});

await check("installed command starts the server through the system shell", async () => {
  const client = new Client("npx", ["--no-install", "promptaudit-mcp"], { cwd: project, shell: true });
  try { equal((await client.start()).serverInfo.version, version, "server version"); await client.request("ping"); }
  finally { await client.stop(); }
});

await check("too broad project directories are refused at start", () => {
  const root = direct(node, [cli, "--root", parse(project).root], { cwd: project, input: "" });
  const home = direct(node, [cli, "--root", homedir()], { cwd: project, input: "" });
  equal(root.status, 2, `filesystem root ${parse(project).root}`); equal(home.status, 2, "home directory");
});

const server = new Client(node, [cli, "--root", project, "--terms-file", "terms.txt"], { cwd: work });
let started = false;
await check("server with --root and --terms-file lists nine tools", async () => {
  await server.start(); started = true;
  equal((await server.request("tools/list")).tools.length, 9, "tool count");
});

if (started) {
  let session = "";
  await check("mask, continue the session, restore", async () => {
    const first = await server.tool("mask_text", { text: `Write to ${EMAIL}.` });
    equal(first.data.masked, "Write to [EMAIL_1].", "first mask"); session = first.data.session_id;
    const second = await server.tool("mask_text", { text: `${EMAIL_2} and again ${EMAIL}`, session_id: session });
    equal(second.data.masked, "[EMAIL_2] and again [EMAIL_1]", "continued mask"); equal(second.data.session_id, session, "session id");
    const restored = await server.tool("restore_text", { text: "Reply to [EMAIL_1] and [EMAIL_2].", session_id: session });
    equal(restored.text, `Reply to ${EMAIL} and ${EMAIL_2}.`, "restored text");
  });

  await check("clear the session; it cannot be restored or continued afterwards", async () => {
    equal((await server.tool("clear_session", { session_id: session })).data.cleared, true, "cleared");
    must((await server.tool("restore_text", { text: "[EMAIL_1]", session_id: session })).error, "restore after clearing succeeded");
    must((await server.tool("mask_text", { text: EMAIL, session_id: session })).error, "continuation after clearing succeeded");
  });

  await check("bracket-free placeholders restore", async () => {
    const masked = await server.tool("mask_text", { text: `Mail ${EMAIL}`, placeholder_style: "safe" });
    equal(masked.data.masked, "Mail PA_EMAIL_001@example.invalid", "safe placeholder");
    equal((await server.tool("restore_text", { text: masked.data.masked, session_id: masked.data.session_id })).text, `Mail ${EMAIL}`, "restored");
  });

  await check("term from the startup terms file (CRLF line endings) is masked", async () => {
    const masked = await server.tool("mask_text", { text: `Status of ${TERM}?` });
    must(!masked.data.masked.includes(TERM), "term stayed in the output"); equal(Object.values(masked.data.counts).reduce((sum, value) => sum + value, 0), 1, "count");
  });

  await check("mask_file keeps a CRLF table byte-identical outside the masked cells", async () => {
    const forward = await server.tool("mask_file", { path: "data/customers.csv" });
    equal(forward.data.masked, "name,email\r\nAnna,[EMAIL_1]\r\nJan,[EMAIL_2]\r\n", "masked table"); equal(forward.data.format, "csv", "format");
    const native = await server.tool("mask_file", { path: join("data", "customers.csv") });
    equal(native.data.masked, forward.data.masked, `native separator ${JSON.stringify(sep)}`);
  });

  await check("file name with a space and a non-ASCII letter", async () => {
    const masked = await server.tool("mask_file", { path: "Zürich Kunden.csv" });
    must(!masked.error, masked.text); equal(masked.data.masked, "name;email\nAnna;[EMAIL_1]\n", "masked table");
    const scanned = await server.tool("scan_file", { path: "Zürich Kunden.csv" }); equal(scanned.data.counts.EMAIL, 1, "scan count");
  });

  await check("paths outside the project directory are refused without disclosure", async () => {
    const outside = join(work, "outside.txt");
    const attempts = ["../outside.txt", "data/../../outside.txt", outside, join("..", "outside.txt"), "../absent.txt"];
    if (WINDOWS) attempts.push("..\\outside.txt", "data\\..\\..\\outside.txt", outside.replace(/\\/g, "/"), "\\\\?\\" + outside, outside.slice(2), "\\\\localhost\\c$\\Windows\\win.ini");
    else attempts.push("/etc/hosts", "//etc/hosts");
    for (const path of attempts) {
      for (const tool of ["mask_file", "scan_file"]) {
        const answer = await server.tool(tool, { path });
        must(answer.error, `${tool} accepted ${JSON.stringify(path)}`);
        equal(answer.text, "Path is outside the project directory.", `${tool} ${JSON.stringify(path)}`);
      }
    }
    return `${attempts.length} paths × 2 tools`;
  });

  await check("a link inside the project directory is not followed", async () => {
    try { symlinkSync(join(work, "outside.txt"), join(project, "link.txt"), "file"); }
    catch (error) { throw new Skip(`this account may not create links (${error.code})`); }
    const answer = await server.tool("mask_file", { path: "link.txt" });
    must(answer.error, "link was read"); equal(answer.text, "Symbolic links are not read.", "answer");
  });

  await check("directories and missing files are refused", async () => {
    must((await server.tool("mask_file", { path: "data" })).error, "directory accepted");
    equal((await server.tool("mask_file", { path: "absent.csv" })).text, "File not found.", "missing file");
  });

  await check("protocol stdout stayed clean and the server exits with 0", async () => {
    must(!server.failure, server.failure ?? ""); equal(await server.stop(), 0, "exit code"); equal(server.stderr, "", "stderr");
  });
}

// Client configuration, written into a private home directory so that the real one is never touched.
const home = join(work, "home dir");
const appData = join(home, "AppData", "Roaming");
mkdirSync(appData, { recursive: true });
const homeEnv = { ...process.env, HOME: home, USERPROFILE: home, APPDATA: appData };
const claudeConfig = process.platform === "darwin" ? join(home, "Library", "Application Support", "Claude", "claude_desktop_config.json")
  : WINDOWS ? join(appData, "Claude", "claude_desktop_config.json") : join(home, ".config", "Claude", "claude_desktop_config.json");
let configured;

await check("init previews without changes", () => {
  const run = direct(node, [cli, "init"], { env: homeEnv, cwd: project });
  equal(run.status, 0, "exit code"); must(run.stdout.includes("claude: No configuration directory found"), run.stdout.trim());
  must(!existsSync(claudeConfig), "preview created a file");
});

await check("init --client claude --write keeps other servers, writes a backup, uses this system's location", () => {
  mkdirSync(dirname(claudeConfig), { recursive: true });
  const before = JSON.stringify({ theme: "dark", mcpServers: { other: { command: "node", args: ["other.js"] } } }, null, 2) + "\r\n";
  writeFileSync(claudeConfig, before);
  const run = direct(node, [cli, "init", "--client", "claude", "--write"], { env: homeEnv, cwd: project });
  equal(run.status, 0, "exit code"); must(run.stdout.includes("claude: Configuration saved"), run.stdout.trim() || run.stderr.trim());
  const config = JSON.parse(readFileSync(claudeConfig, "utf8"));
  equal(config.theme, "dark", "unrelated setting"); equal(config.mcpServers.other.command, "node", "unrelated server");
  configured = config.mcpServers.promptaudit; must(configured && typeof configured.command === "string" && Array.isArray(configured.args), "entry missing");
  const backups = readdirSync(dirname(claudeConfig)).filter((entry) => entry.includes(".promptaudit-backup-"));
  equal(backups.length, 1, "backup count"); equal(readFileSync(join(dirname(claudeConfig), backups[0]), "utf8"), before, "backup content");
  must(!readdirSync(dirname(claudeConfig)).some((entry) => entry.endsWith(".tmp")), "temporary file left behind");
  return claudeConfig.slice(home.length + 1);
});

await check("second init run changes nothing; a conflicting entry is not overwritten", () => {
  const again = direct(node, [cli, "init", "--client", "claude", "--write"], { env: homeEnv, cwd: project });
  must(again.stdout.includes("claude: Already configured"), again.stdout.trim() || again.stderr.trim());
  const cursor = join(home, ".cursor", "mcp.json"); mkdirSync(dirname(cursor), { recursive: true });
  const conflict = JSON.stringify({ mcpServers: { promptaudit: { command: "node", args: ["mine.js"] } } });
  writeFileSync(cursor, conflict);
  const run = direct(node, [cli, "init", "--client", "cursor", "--write"], { env: homeEnv, cwd: project });
  equal(run.status, 2, "exit code"); equal(readFileSync(cursor, "utf8"), conflict, "conflicting file");
});

await check("the written client entry starts the server (system shell, downloads from npm)", async () => {
  if (!configured) throw new Skip("no configuration entry was written");
  if (!published) throw new Skip("source tarball run: the entry names the published package, which this run does not test");
  const client = new Client(configured.command, configured.args, { cwd: home, shell: true });
  try {
    equal((await client.start()).serverInfo.version, version, "server version");
    equal((await client.tool("mask_text", { text: EMAIL })).data.masked, "[EMAIL_1]", "mask through the configured command");
  } finally { await client.stop(); }
  return `${configured.command} ${configured.args.join(" ")}`;
});

if (configured && published) {
  // Informational: some clients start the command without a shell. On Windows npx is a .cmd file.
  const client = new Client(configured.command, configured.args, { cwd: home });
  let outcome;
  try { outcome = `started, version ${(await client.start()).serverInfo.version}`; } catch (error) { outcome = `did not start (${error.message})`; }
  try { client.child.kill(); } catch { /* already gone */ }
  record("info", "the written client entry started without a shell", outcome);
}

// Pre-commit hook in a real Git repository.
const repo = join(work, "repo dir");
const emptyConfig = join(work, "gitconfig"); writeFileSync(emptyConfig, "");
const gitEnv = { ...process.env, GIT_CONFIG_GLOBAL: emptyConfig, GIT_TERMINAL_PROMPT: "0" };
const git = (parts, options = {}) => direct("git", ["-c", "user.name=Test", "-c", "user.email=test@example.invalid", "-c", "commit.gpgsign=false", ...parts], { cwd: repo, env: gitEnv, ...options });
const haveGit = direct("git", ["--version"]).status === 0;

await check("hook install previews, then writes once", () => {
  if (!haveGit) throw new Skip("git is not installed");
  mkdirSync(repo);
  // Some sandboxes forbid repository creation; CI sets REQUIRE_GIT_FIXTURES=1 so that this can never be skipped there.
  if (git(["init", "-q"]).status !== 0) { if (process.env.REQUIRE_GIT_FIXTURES === "1") throw new Error("git init failed"); throw new Skip("this environment cannot create a Git repository"); }
  const preview = direct(node, [cli, "hook", "install"], { cwd: repo, env: gitEnv });
  equal(preview.status, 0, `preview exit code (${preview.stderr.trim()})`); equal(JSON.parse(preview.stdout).status, "preview", "preview");
  must(!existsSync(join(repo, ".git", "hooks", "pre-commit")), "preview wrote a hook");
  const written = direct(node, [cli, "hook", "install", "--write"], { cwd: repo, env: gitEnv });
  equal(written.status, 0, `write exit code (${written.stderr.trim()})`); equal(JSON.parse(written.stdout).status, "written", "write");
  const again = direct(node, [cli, "hook", "install", "--write"], { cwd: repo, env: gitEnv });
  equal(JSON.parse(again.stdout || "{}").status, "unchanged", `second run (${again.stderr.trim()})`);
});

await check("the hook refuses a commit with a match and accepts a clean one", () => {
  if (!haveGit) throw new Skip("git is not installed");
  if (!existsSync(join(repo, ".git", "hooks", "pre-commit"))) throw new Skip("no hook was written");
  writeFileSync(join(repo, "notes.txt"), `Call ${EMAIL}\n`);
  equal(git(["add", "notes.txt"]).status, 0, "git add");
  const refused = git(["commit", "-q", "-m", "with match"]);
  must(refused.status !== 0, "commit with a match was accepted");
  must(!(refused.stdout + refused.stderr).includes(EMAIL), "hook output disclosed the value");
  equal(git(["rev-parse", "--verify", "-q", "HEAD"]).status !== 0, true, "no commit exists");
  writeFileSync(join(repo, "notes.txt"), "Call the front desk.\n");
  equal(git(["add", "notes.txt"]).status, 0, "git add");
  const accepted = git(["commit", "-q", "-m", "clean"]);
  equal(accepted.status, 0, `clean commit (${accepted.stderr.trim().slice(-200)})`);
});

await check("a staged match is found although the working copy is clean", () => {
  if (!haveGit) throw new Skip("git is not installed");
  if (git(["rev-parse", "--verify", "-q", "HEAD"]).status !== 0) throw new Skip("no first commit exists");
  writeFileSync(join(repo, "notes.txt"), `Call ${EMAIL}\n`); equal(git(["add", "notes.txt"]).status, 0, "git add");
  writeFileSync(join(repo, "notes.txt"), "Call the front desk.\n");
  const run = direct(node, [cli, "scan", "--staged"], { cwd: repo, env: gitEnv });
  equal(run.status, 1, `exit code (${run.stderr.trim()})`);
});

finish();

function finish() {
  for (const child of [server?.child]) { try { child?.kill(); } catch { /* already gone */ } }
  try { rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* the runner removes its temporary directory */ }
  const count = (status) => results.filter((result) => result.status === status).length;
  const summary = { package: NAME, version, source: published ? "npm registry" : "source tarball", platform: platform(), release: release(), arch: arch(), node: process.version, passed: count("pass"), failed: count("fail"), skipped: count("skip"), informational: count("info"), results };
  console.log(`\n${NAME} ${version} · ${summary.platform} ${summary.release} · Node ${summary.node}: ${summary.passed} passed, ${summary.failed} failed, ${summary.skipped} skipped, ${summary.informational} informational`);
  if (reportFile) writeFileSync(reportFile, JSON.stringify(summary, null, 2) + "\n");
  if (process.env.GITHUB_STEP_SUMMARY) {
    const rows = results.map((result) => `| ${result.status} | ${result.name} | ${result.detail.replaceAll("\\", "\\\\").replaceAll("|", "\\|").replace(/\r?\n/g, " ")} |`).join("\n");
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### ${NAME} ${version} (${summary.source}) — ${summary.platform} ${summary.release} ${summary.arch}, Node ${summary.node}\n\n${summary.passed} passed, ${summary.failed} failed, ${summary.skipped} skipped, ${summary.informational} informational\n\n| Result | Check | Detail |\n|---|---|---|\n${rows}\n\n`);
  }
  process.exit(summary.failed > 0 ? 1 : 0);
}
