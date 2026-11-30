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
    expect(run(["--version"]).stdout.trim()).toBe("0.1.4");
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
    expect(JSON.parse(readFileSync(file, "utf8"))).toHaveProperty("mcpServers.promptaudit.args", ["-y", "@promptaudit/mcp@0.1.4"]);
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
      expect(await request(1, "initialize", { protocolVersion: "2025-06-18" })).toHaveProperty("result.serverInfo.version", "0.1.4");
      const listing = await request(2, "tools/list");
      expect(listing).toHaveProperty("result.tools");
      const masked = await request(3, "tools/call", { name: "mask_text", arguments: { text: "jane@example.com" } });
      const result = masked["result"] as { structuredContent: { masked: string; session_id: string } };
      expect(JSON.stringify(masked)).not.toContain("jane@example.com");
      const restored = await request(4, "tools/call", { name: "restore_text", arguments: { text: result.structuredContent.masked, session_id: result.structuredContent.session_id } });
      expect(restored).toHaveProperty("result.content.0.text", "jane@example.com");
      const json = '{"project":"Orion","amount":9007199254740993}';
      const jsonReply = await request(5, "tools/call", { name: "mask_json", arguments: { json, custom_terms: ["Orion"] } });
      const jsonResult = jsonReply["result"] as { structuredContent: { masked: string; session_id: string } };
      expect(jsonResult.structuredContent.masked).toBe('{"project":"[TERM_1]","amount":9007199254740993}');
      const jsonRestored = await request(6, "tools/call", { name: "restore_json", arguments: { json: jsonResult.structuredContent.masked, session_id: jsonResult.structuredContent.session_id } });
      expect(jsonRestored).toHaveProperty("result.content.0.text", json);
      expect(stderr).toBe("");
    } finally { child.stdin.end(); child.kill(); }
  });
});