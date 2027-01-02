import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { MAX_RPC_CHARACTERS } from "./server";

const folder = mkdtempSync(join(tmpdir(), "pa-mcp-cli-"));
const bundle = join(folder, "cli.mjs");
beforeAll(() => {
  const result = spawnSync("bun", ["build", fileURLToPath(new URL("./cli.ts", import.meta.url)), "--outfile", bundle, "--target", "node", "--format", "esm"], { encoding: "utf8" });
  if (result.status !== 0) throw new Error("CLI-Bündelung fehlgeschlagen");
});
afterAll(() => rmSync(folder, { recursive: true, force: true }));

function run(args: string[], input = "", env: NodeJS.ProcessEnv = process.env) {
  return spawnSync("node", [bundle, ...args], { encoding: "utf8", input, env, timeout: 10_000, maxBuffer: 10_000_000 });
}

describe("CLI im echten Node-Prozess", () => {
  test("Version und Statuscodes 0/1/2 mit fiktiven Daten", () => {
    expect(run(["--version"]).stdout.trim()).toBe("0.3.0");
    expect(run(["scan"], "Hallo Welt").status).toBe(0);
    const scan = run(["scan"], "jane@example.com");
    expect(scan.status).toBe(1);
    expect(JSON.parse(scan.stdout)).toEqual({ clean: false, counts: { EMAIL: 1 } });
    expect(scan.stdout).not.toContain("jane@example.com");
    const missing = run(["scan", join(folder, "missing")]);
    expect(missing.status).toBe(2);
    expect(missing.stdout).toBe("");
    expect(run(["unknown"]).status).toBe(2);
  });
  test("scan explains pattern-only results without changing JSON or exit codes", () => {
    const file = join(folder, "pattern-free.txt");
    writeFileSync(file, "ordinary project text");
    for (const args of [["scan"], ["scan", file]]) {
      const result = run(args, "ordinary project text");
      expect(result.status).toBe(0);
      expect(JSON.parse(result.stdout)).toHaveProperty("clean", true);
      expect(result.stderr).toContain("No known pattern found");
      expect(result.stderr).toContain("not proof");
    }
    const hit = run(["scan"], "fictional@example.invalid");
    expect(hit.status).toBe(1);
    expect(hit.stderr).toContain("Known patterns found");
    expect(hit.stderr).not.toContain("fictional@example.invalid");
  });
  test("init distinguishes invalid JSON, invalid shape and conflicts without leaking or writing", () => {
    const home = join(folder, "invalid-home");
    const cursor = join(home, ".cursor");
    mkdirSync(cursor, { recursive: true });
    const file = join(cursor, "mcp.json");
    const env = { ...process.env, HOME: home, USERPROFILE: home };
    for (const [source, message] of [
      ["broken fictional-private-value", "Invalid JSON configuration"],
      ['{"mcpServers":[]}', "must be JSON objects"],
      ['{"mcpServers":{"promptaudit":{"command":"fictional-private-value"}}}', "Conflicting PromptAudit entry"],
    ]) {
      if (source === undefined || message === undefined) throw new Error("Missing fixture");
      writeFileSync(file, source);
      for (const flags of [[], ["--write"]]) {
        const result = run(["init", "--client", "cursor", ...flags], "", env);
        expect(result.status).toBe(2);
        expect(result.stdout).toBe("");
        expect(result.stderr).toContain(message);
        expect(result.stderr).not.toContain("fictional-private-value");
        expect(readFileSync(file, "utf8")).toBe(source);
        expect(readdirSync(cursor)).toEqual(["mcp.json"]);
      }
    }
  });
  test("Datei wird maskiert ohne das Original zu verändern", () => {
    const file = join(folder, "fixture.txt");
    const source = "DB_PASSWORD=fictional-secret\nKontakt jane@example.com";
    writeFileSync(file, source);
    const result = run(["mask", file]);
    expect(result.status).toBe(0);
    expect(result.stdout).not.toContain("fictional-secret");
    expect(result.stdout).not.toContain("jane@example.com");
    expect(readFileSync(file, "utf8")).toBe(source);
  });
  test("überlange Eingabe wird nicht ausgegeben", () => {
    const result = run(["mask"], "x".repeat(1_000_001));
    expect(result.status).toBe(2);
    expect(result.stdout).toBe("");
  });
  test("init ist ohne --write schreibfrei; --write sichert und erhält bestehende Server", () => {
    const home = join(folder, "home");
    const cursor = join(home, ".cursor");
    mkdirSync(cursor, { recursive: true });
    const file = join(cursor, "mcp.json");
    const original = '{"mcpServers":{"existing":{"command":"local"}}}';
    writeFileSync(file, original);
    const env = { ...process.env, HOME: home, USERPROFILE: home };
    expect(run(["init", "--client", "cursor"], "", env).status).toBe(0);
    expect(readFileSync(file, "utf8")).toBe(original);
    expect(readdirSync(cursor)).toEqual(["mcp.json"]);
    expect(run(["init", "--client", "cursor", "--write"], "", env).status).toBe(0);
    expect(JSON.parse(readFileSync(file, "utf8"))).toHaveProperty("mcpServers.existing.command", "local");
    expect(JSON.parse(readFileSync(file, "utf8"))).toHaveProperty("mcpServers.promptaudit.args", ["-y", "@promptaudit/mcp@0.3.0"]);
    const backup = readdirSync(cursor).find((name) => name.includes("backup"));
    if (!backup) throw new Error("Sicherung fehlt");
    expect(readFileSync(join(cursor, backup), "utf8")).toBe(original);
    expect(run(["init", "--client", "invented", "--write"], "", env).status).toBe(2);
  });
  test("stdio verweigert defekte und übergrosse Zeilen und verarbeitet danach weiter", () => {
    const ping = JSON.stringify({ jsonrpc: "2.0", id: 8, method: "ping" });
    const result = run([], `broken\n${"x".repeat(MAX_RPC_CHARACTERS + 1)}\n${ping}\n`);
    const replies = result.stdout.trim().split("\n").map((line: string) => JSON.parse(line) as Record<string, unknown>);
    expect(result.status).toBe(0);
    expect(replies).toHaveLength(3);
    expect(replies[0]).toHaveProperty("error.code", -32700);
    expect(replies[1]).toHaveProperty("error.code", -32700);
    expect(replies[2]).toEqual({ jsonrpc: "2.0", id: 8, result: {} });
    expect(result.stderr).toBe("");
  });
  test("initialize → tools/list → mask → restore innerhalb desselben stdio-Prozesses", async () => {
    const child = spawn("node", [bundle], { stdio: ["pipe", "pipe", "pipe"] });
    let pending = "";
    const queue: Record<string, unknown>[] = [];
    let waiter: ((reply: Record<string, unknown>) => void) | undefined;
    let stderr = "";
    child.stderr.on("data", (chunk: Buffer) => { stderr += chunk.toString(); });
    child.stdout.on("data", (chunk: Buffer) => {
      pending += chunk.toString();
      let newline = pending.indexOf("\n");
      while (newline >= 0) {
        const reply = JSON.parse(pending.slice(0, newline)) as Record<string, unknown>;
        pending = pending.slice(newline + 1);
        if (waiter) { const resolveReply = waiter; waiter = undefined; resolveReply(reply); }
        else queue.push(reply);
        newline = pending.indexOf("\n");
      }
    });
    const request = async (id: number, method: string, params: Record<string, unknown> = {}) => {
      child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
      const next = queue.shift();
      if (next) return next;
      return new Promise<Record<string, unknown>>((resolveReply, reject) => {
        const timeout = setTimeout(() => reject(new Error("Keine stdio-Antwort")), 3_000);
        waiter = (reply) => { clearTimeout(timeout); resolveReply(reply); };
      });
    };
    try {
      expect(await request(1, "initialize", { protocolVersion: "2025-06-18" })).toHaveProperty("result.serverInfo.version", "0.3.0");
      const listing = await request(2, "tools/list");
      expect(listing).toHaveProperty("result.tools");
      const masked = await request(3, "tools/call", { name: "mask_text", arguments: { text: "jane@example.com" } });
      const result = masked["result"] as { content: { text: string }[]; structuredContent: { masked: string; session_id: string } };
      const textReply = result.content[0]?.text;
      if (textReply === undefined) throw new Error("Missing text response");
      const textResult = JSON.parse(textReply) as { masked: string; session_id: string };
      expect(textResult).toEqual(result.structuredContent);
      expect(JSON.stringify(masked)).not.toContain("jane@example.com");
      const restored = await request(4, "tools/call", { name: "restore_text", arguments: { text: textResult.masked, session_id: textResult.session_id } });
      expect(restored).toHaveProperty("result.content.0.text", "jane@example.com");
      const json = '{"project":"Orion","amount":9007199254740993}';
      const jsonReply = await request(5, "tools/call", { name: "mask_json", arguments: { json, custom_terms: ["Orion"] } });
      const jsonResult = jsonReply["result"] as { content: { text: string }[]; structuredContent: { masked: string; session_id: string } };
      const jsonText = jsonResult.content[0]?.text;
      if (jsonText === undefined) throw new Error("Missing JSON text response");
      const jsonPayload = JSON.parse(jsonText) as { masked: string; session_id: string };
      expect(jsonPayload).toEqual(jsonResult.structuredContent);
      expect(jsonPayload.masked).toBe('{"project":"[TERM_1]","amount":9007199254740993}');
      const jsonRestored = await request(6, "tools/call", { name: "restore_json", arguments: { json: jsonPayload.masked, session_id: jsonPayload.session_id } });
      expect(jsonRestored).toHaveProperty("result.content.0.text", json);
      expect(stderr).toBe("");
    } finally { child.stdin.end(); child.kill(); }
  });
});
describe("file tools in the real Node process", () => {
  const project = join(folder, "project");
  const call = (id: number, name: string, path: string) => JSON.stringify({ jsonrpc: "2.0", id, method: "tools/call", params: { name, arguments: { path } } });
  const list = JSON.stringify({ jsonrpc: "2.0", id: 9, method: "tools/list" });
  const serve = (args: string[], lines: string[], cwd: string) => {
    const result = spawnSync("node", [bundle, ...args], { encoding: "utf8", input: lines.join("\n") + "\n", cwd, timeout: 10_000 });
    const replies = result.stdout.trim() === "" ? [] : result.stdout.trim().split("\n").map((line: string) => JSON.parse(line) as { result?: { isError?: boolean; content?: { type: string; text: string }[]; structuredContent?: Record<string, unknown>; tools?: { name: string }[] } });
    return { status: result.status, replies, stdout: result.stdout };
  };
  beforeAll(() => {
    mkdirSync(project, { recursive: true });
    writeFileSync(join(project, "customers.csv"), "id,mail,note\n1,jane@example.com,keep\n");
    writeFileSync(join(folder, "outside.txt"), "outside john@example.org");
  });
  test("--root limits reads to the project directory; the source file stays unchanged", () => {
    const { status, replies, stdout } = serve(["--root", project], [call(1, "mask_file", "customers.csv"), call(2, "scan_file", "customers.csv"), call(3, "mask_file", "../outside.txt"), call(4, "mask_file", join(folder, "outside.txt"))], folder);
    expect(status).toBe(0);
    expect(replies[0]?.result?.structuredContent).toMatchObject({ masked: "id,mail,note\n1,[EMAIL_1],keep\n", format: "csv", counts: { EMAIL: 1 } });
    const fileText = replies[0]?.result?.content?.[0]?.text;
    if (fileText === undefined) throw new Error("Missing file text response");
    expect(JSON.parse(fileText)).toEqual(replies[0]?.result?.structuredContent);
    expect(replies[1]?.result?.structuredContent).toEqual({ counts: { EMAIL: 1 }, clean: false, format: "csv", bytes: 37, lines: 2 });
    expect(replies[2]?.result).toEqual({ isError: true, content: [{ type: "text", text: "Path is outside the project directory." }] });
    expect(replies[3]?.result?.isError).toBe(true);
    expect(stdout).not.toContain("jane@example.com");
    expect(stdout).not.toContain("john@example.org");
    expect(readFileSync(join(project, "customers.csv"), "utf8")).toBe("id,mail,note\n1,jane@example.com,keep\n");
  });
  test("without --root there are no file tools, even when started inside a project directory", () => {
    const names = ["mask_text", "scan_text", "restore_text", "clear_session", "mask_json", "restore_json", "scan_json"];
    const unknown = { isError: true, content: [{ type: "text", text: "Unknown tool." }] };
    for (const args of [[], ["serve"], ["--no-files"]]) {
      const { status, replies, stdout } = serve(args, [list, call(1, "mask_file", "customers.csv"), call(2, "scan_file", "customers.csv"), JSON.stringify({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "mask_text", arguments: { text: "x" } } })], project);
      expect(status).toBe(0);
      expect(replies[0]?.result?.tools?.map(tool => tool.name)).toEqual(names);
      expect(replies[1]?.result).toEqual(unknown);
      expect(replies[2]?.result).toEqual(unknown);
      expect(replies[3]?.result?.isError).toBeUndefined();
      expect(stdout).not.toContain("jane@example.com");
    }
  });
  test("--terms-file is read once below --root and applied to every call; without --root, outside it or missing it stops the start", () => {
    writeFileSync(join(project, "terms.txt"), "# project names\nOrion\n");
    const tool = (id: number, name: string, args: Record<string, unknown>) => JSON.stringify({ jsonrpc: "2.0", id, method: "tools/call", params: { name, arguments: args } });
    for (const args of [["--root", project, "--terms-file", "terms.txt"], ["serve", "--terms-file", "terms.txt", "--root", project, "--no-files"]]) {
      const { status, replies } = serve(args, [tool(1, "mask_text", { text: "Project Orion" }), tool(2, "scan_text", { text: "orion" })], folder);
      expect(status).toBe(0);
      expect(replies[0]?.result?.structuredContent).toMatchObject({ masked: "Project [TERM_1]", counts: { TERM: 1 } });
      expect(replies[1]?.result?.structuredContent).toEqual({ counts: { TERM: 1 }, clean: false });
    }
    for (const args of [["--terms-file", "terms.txt"], ["--root", project, "--terms-file", "../outside.txt"], ["--root", project, "--terms-file", "missing.txt"], ["--root", project, "--terms-file"], ["--root", project, "--terms-file", "terms.txt", "--terms-file", "terms.txt"]]) {
      const result = serve(args, [list], project);
      expect(result.status).toBe(2);
      expect(result.stdout).toBe("");
    }
  });
  test("one stdio process: continue a session, bracket-free placeholders, clear it", () => {
    const tool = (id: number, name: string, args: Record<string, unknown>) => JSON.stringify({ jsonrpc: "2.0", id, method: "tools/call", params: { name, arguments: args } });
    const first = serve([], [tool(1, "mask_text", { text: "a@example.com" })], folder).replies[0]?.result?.structuredContent;
    expect(first).toMatchObject({ masked: "[EMAIL_1]" });
    // A session lives in one process only: the id of an earlier process is unknown to the next one.
    const stale = String(first?.["session_id"]);
    const lines = [tool(1, "mask_text", { text: "b@example.com", session_id: stale }), tool(2, "mask_text", { text: "a@example.com b@example.com", placeholder_style: "safe" })];
    const { replies } = serve([], lines, folder);
    expect(replies[0]?.result).toEqual({ isError: true, content: [{ type: "text", text: "Unknown or expired session." }] });
    expect(replies[1]?.result?.structuredContent).toMatchObject({ masked: "PA_EMAIL_001@example.invalid PA_EMAIL_002@example.invalid" });
  });
  test("an invalid explicit root or unknown option stops the start; --no-files hides the file tools", () => {
    for (const args of [["--root", "/"], ["--root", join(folder, "missing")], ["--root"], ["serve", "--unknown"], ["--root", project, "--root", project]]) {
      const result = serve(args, [list], folder);
      expect(result.status).toBe(2);
      expect(result.stdout).toBe("");
    }
    expect(serve(["--root", project], [list], folder).replies[0]?.result?.tools).toHaveLength(9);
    const hidden = serve(["serve", "--root", project, "--no-files"], [list, call(1, "mask_file", "customers.csv")], folder);
    expect(hidden.replies[0]?.result?.tools?.map(tool => tool.name)).toEqual(["mask_text", "scan_text", "restore_text", "clear_session", "mask_json", "restore_json", "scan_json"]);
    expect(hidden.replies[1]?.result).toEqual({ isError: true, content: [{ type: "text", text: "Unknown tool." }] });
  });
});
