import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { configPath, mergeConfig, SERVER_CONFIG, setupClient } from "./setup";

const homes: string[] = [];
function environment() { const home = mkdtempSync(join(tmpdir(), "pa-mcp-")); homes.push(home); return { home, platform: "linux" }; }
afterEach(() => { for (const home of homes.splice(0)) rmSync(home, { recursive: true, force: true }); });

describe("Sichere Einrichtung", () => {
  test("Vorschau schreibt weder Datei noch Verzeichnis", () => {
    const env = environment();
    const result = setupClient("cursor", env, false, true);
    expect(result.status).toBe("preview");
    expect(existsSync(join(env.home, ".cursor"))).toBe(false);
    expect(setupClient("cursor", env).status).toBe("not-found");
  });
  test("explizites Schreiben erstellt ausschliesslich den gewählten Client", () => {
    const env = environment();
    const result = setupClient("cursor", env, true, true);
    expect(JSON.parse(readFileSync(result.path, "utf8"))).toEqual({ mcpServers: { promptaudit: SERVER_CONFIG } });
    expect(existsSync(configPath("claude", env))).toBe(false);
    expect(existsSync(configPath("windsurf", env))).toBe(false);
  });
  test("bestehende Server und Optionen bleiben erhalten; Sicherung ist originalgetreu", () => {
    const env = environment();
    const path = configPath("windsurf", env);
    mkdirSync(join(env.home, ".codeium", "windsurf"), { recursive: true });
    const source = '{"other":true,"mcpServers":{"other":{"command":"local","env":{"TOKEN":"fictional"}}}}';
    writeFileSync(path, source);
    const result = setupClient("windsurf", env, true);
    if (!result.backup) throw new Error("Sicherung fehlt");
    expect(readFileSync(result.backup, "utf8")).toBe(source);
    expect(JSON.parse(readFileSync(path, "utf8"))).toEqual({ other: true, mcpServers: { other: { command: "local", env: { TOKEN: "fictional" } }, promptaudit: SERVER_CONFIG } });
    expect(setupClient("windsurf", env, true).status).toBe("unchanged");
  });
  test("Konflikte und defektes JSON bleiben unverändert", () => {
    const env = environment();
    const path = configPath("cursor", env);
    mkdirSync(join(env.home, ".cursor"));
    for (const source of ['{"mcpServers":{"promptaudit":{"command":"other"}}}', "broken", "[]", '{"mcpServers":[]}']) {
      writeFileSync(path, source);
      expect(() => setupClient("cursor", env, true)).toThrow();
      expect(readFileSync(path, "utf8")).toBe(source);
    }
  });
  test("symbolische Links zu Datei oder Elternverzeichnis werden nicht verändert", () => {
    const env = environment();
    const target = join(env.home, "target"); mkdirSync(target);
    symlinkSync(target, join(env.home, ".cursor"));
    expect(() => setupClient("cursor", env, true, true)).toThrow();
    expect(existsSync(join(target, "mcp.json"))).toBe(false);
    rmSync(join(env.home, ".cursor")); mkdirSync(join(env.home, ".cursor"));
    const file = join(target, "file.json"); writeFileSync(file, "{}");
    symlinkSync(file, configPath("cursor", env));
    expect(() => setupClient("cursor", env, true)).toThrow();
    expect(readFileSync(file, "utf8")).toBe("{}");
  });
  test("überlange Konfiguration wird verweigert", () => {
    const env = environment(); mkdirSync(join(env.home, ".cursor"));
    writeFileSync(configPath("cursor", env), " ".repeat(1_000_001));
    expect(() => setupClient("cursor", env, true)).toThrow();
  });
  test("Clientpfade für macOS, Windows und Linux sowie fehlendes APPDATA", () => {
    const env = environment();
    expect(configPath("claude", { ...env, platform: "darwin" })).toBe(join(env.home, "Library", "Application Support", "Claude", "claude_desktop_config.json"));
    expect(configPath("claude", { ...env, platform: "win32", appData: join(env.home, "Roaming") })).toBe(join(env.home, "Roaming", "Claude", "claude_desktop_config.json"));
    expect(() => configPath("claude", { ...env, platform: "win32" })).toThrow();
    expect(configPath("claude", env)).toBe(join(env.home, ".config", "Claude", "claude_desktop_config.json"));
  });
  test("Zusatzoptionen in bestehendem PromptAudit-Eintrag werden nicht stillschweigend entfernt", () => {
    expect(() => mergeConfig(JSON.stringify({ mcpServers: { promptaudit: { ...SERVER_CONFIG, env: { EXTRA: "fictional" } } } }))).toThrow();
  });
});