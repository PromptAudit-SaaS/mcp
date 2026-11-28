import { lstatSync, existsSync, readFileSync, mkdirSync, writeFileSync, renameSync, unlinkSync } from "node:fs";
import { dirname, join, resolve, parse } from "node:path";
import { randomUUID } from "node:crypto";

export type Client = "claude" | "cursor" | "windsurf";
export interface SetupEnvironment { home: string; platform: string; appData?: string }
export interface SetupResult { client: Client; path: string; status: "preview" | "written" | "unchanged" | "not-found"; backup?: string }
export const CLIENTS: readonly Client[] = ["claude", "cursor", "windsurf"];
export const SERVER_CONFIG = { command: "npx", args: ["-y", "@promptaudit/mcp@0.1.2"] };
const MAX_CONFIG_BYTES = 1_000_000;

export function configPath(client: Client, env: SetupEnvironment): string {
  if (client === "cursor") return join(env.home, ".cursor", "mcp.json");
  if (client === "windsurf") return join(env.home, ".codeium", "windsurf", "mcp_config.json");
  if (env.platform === "darwin") return join(env.home, "Library", "Application Support", "Claude", "claude_desktop_config.json");
  if (env.platform === "win32") {
    if (!env.appData) throw new Error("APPDATA fehlt; Claude-Konfiguration nicht geändert.");
    return join(env.appData, "Claude", "claude_desktop_config.json");
  }
  return join(env.home, ".config", "Claude", "claude_desktop_config.json");
}

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function mergeConfig(source: string): { content: string; unchanged: boolean } {
  let config: unknown;
  try { config = JSON.parse(source); } catch { throw new Error("Ungültige JSON-Konfiguration; keine Änderung."); }
  if (!object(config)) throw new Error("Konfiguration muss ein JSON-Objekt sein.");
  const servers = config["mcpServers"] ?? {};
  if (!object(servers)) throw new Error("mcpServers muss ein JSON-Objekt sein.");
  const existing = servers["promptaudit"];
  if (existing !== undefined) {
    if (object(existing) && existing["command"] === SERVER_CONFIG.command &&
      JSON.stringify(existing["args"]) === JSON.stringify(SERVER_CONFIG.args) &&
      Object.keys(existing).every((key) => key === "command" || key === "args")) {
      return { content: source, unchanged: true };
    }
    throw new Error("Abweichender PromptAudit-Eintrag vorhanden; keine Überschreibung.");
  }
  return { content: JSON.stringify({ ...config, mcpServers: { ...servers, promptaudit: SERVER_CONFIG } }, null, 2) + "\n", unchanged: false };
}

function rejectSymlinks(path: string): void {
  let current = resolve(path);
  while (current !== parse(current).root) {
    try {
      if (lstatSync(current).isSymbolicLink()) throw new Error("Symbolischer Link im Konfigurationspfad; keine Änderung.");
    } catch (error) {
      if (!object(error) || error["code"] !== "ENOENT") throw error;
    }
    current = dirname(current);
  }
}

/** Preview by default. Explicit client selection may create a missing configuration. */
export function setupClient(client: Client, env: SetupEnvironment, write = false, explicit = false): SetupResult {
  const path = configPath(client, env);
  rejectSymlinks(path);
  if (!explicit && !existsSync(dirname(path))) return { client, path, status: "not-found" };
  const present = existsSync(path);
  if (present && (!lstatSync(path).isFile() || lstatSync(path).size > MAX_CONFIG_BYTES)) {
    throw new Error("Konfiguration ist keine kleine reguläre Datei; keine Änderung.");
  }
  const source = present ? readFileSync(path, "utf8") : "{}";
  const merged = mergeConfig(source);
  if (merged.unchanged) return { client, path, status: "unchanged" };
  if (!write) return { client, path, status: "preview" };
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  rejectSymlinks(path);
  if (existsSync(path) !== present || (present && readFileSync(path, "utf8") !== source)) {
    throw new Error("Konfiguration wurde zwischenzeitlich geändert; bitte erneut prüfen.");
  }
  const suffix = randomUUID();
  const backup = present ? `${path}.promptaudit-backup-${suffix}` : undefined;
  if (backup) writeFileSync(backup, source, { flag: "wx", mode: 0o600 });
  const temporary = `${path}.promptaudit-${suffix}.tmp`;
  try {
    writeFileSync(temporary, merged.content, { flag: "wx", mode: 0o600 });
    renameSync(temporary, path);
  } finally {
    if (existsSync(temporary)) unlinkSync(temporary);
  }
  return { client, path, status: "written", ...(backup ? { backup } : {}) };
}