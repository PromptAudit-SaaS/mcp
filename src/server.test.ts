import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { callTool, clearSessions, handle, LIMITS, ALL_TOOLS as TOOLS } from "./server";

afterEach(clearSessions);
function mask(source: string) {
  const result = callTool("mask_text", { text: source });
  const masked = result.structuredContent?.masked;
  const session = result.structuredContent?.session_id;
  if (masked === undefined || session === undefined) throw new Error("Maskierung fehlgeschlagen");
  return { masked, session };
}

describe("MCP-Werkzeuge", () => {
  test("maskiert Personendaten und Schlüssel reversibel ohne Originale in der Antwort", () => {
    const source = "Key sk-proj-abcdefghijklmnopqrstuvwx mail jane@example.com";
    const result = mask(source);
    expect(JSON.stringify(result)).not.toContain("jane@example.com");
    expect(result.masked).not.toContain("sk-proj-");
    expect(callTool("restore_text", { text: result.masked, session_id: result.session }).content[0]?.text).toBe(source);
  });
  test("scan gibt nur Kategorien zurück und lässt Eingabe unverändert", () => {
    const source = "jane@example.com";
    const result = callTool("scan_text", { text: source });
    expect(result.structuredContent?.counts.EMAIL).toBe(1);
    expect(result.structuredContent?.clean).toBe(false);
    expect(JSON.stringify(result)).not.toContain(source);
    expect(source).toBe("jane@example.com");
  });
  test("scan markiert unauffälligen Text ohne Sitzung", () => {
    const result = callTool("scan_text", { text: "Hallo Welt" });
    expect(result.structuredContent).toEqual({ counts: {}, clean: true });
  });
  test("Wiederherstellung bleibt an die einzelne Sitzung gebunden", () => {
    const a = mask("a@example.com"), b = mask("b@example.com");
    expect(a.session).not.toBe(b.session);
    expect(callTool("restore_text", { text: a.masked, session_id: b.session }).content[0]?.text).toBe("b@example.com");
    expect(callTool("restore_text", { text: a.masked, session_id: "unknown" }).isError).toBe(true);
  });
  test("Maskieren erzeugt neue Sitzungen, scan und restore sind innerhalb einer gültigen Sitzung idempotent", () => {
    const first = mask("a@example.com"), second = mask("a@example.com");
    expect(first.session).not.toBe(second.session);
    expect(callTool("scan_text", { text: "a@example.com" })).toEqual(callTool("scan_text", { text: "a@example.com" }));
    const args = { text: first.masked, session_id: first.session };
    expect(callTool("restore_text", args)).toEqual(callTool("restore_text", args));
    expect(TOOLS.map((tool) => tool.annotations.idempotentHint)).toEqual([false, true, true, false, true]);
  });
  test("Sitzung endet nach exakt 60 Minuten ab Erstellung, Abrufe verlängern sie nicht", () => {
    const clock = spyOn(Date, "now").mockReturnValue(1_000);
    try {
      const result = mask("a@example.com");
      clock.mockReturnValue(1_000 + 60 * 60 * 1_000 - 1);
      expect(callTool("restore_text", { text: result.masked, session_id: result.session }).isError).toBeUndefined();
      clock.mockReturnValue(1_000 + 60 * 60 * 1_000);
      expect(callTool("restore_text", { text: result.masked, session_id: result.session }).isError).toBe(true);
    } finally { clock.mockRestore(); }
  });
  test("höchstens 500 Sitzungen; älteste wird verdrängt", () => {
    const first = mask("a@example.com");
    for (let i = 0; i < 500; i++) mask("Text");
    expect(callTool("restore_text", { text: first.masked, session_id: first.session }).isError).toBe(true);
  });
  test("Speichergrenze verdrängt alte Zuordnungen", () => {
    const source = "DB_PASSWORD=" + "a".repeat(900_000);
    const first = mask(source);
    for (let i = 0; i < 9; i++) mask(source);
    expect(callTool("restore_text", { text: first.masked, session_id: first.session }).isError).toBe(true);
  });
  test("verweigert falsche, zusätzliche und überlange Argumente ohne Eingabewerte zu spiegeln", () => {
    for (const input of [null, [], { text: 1 }, { text: "x", unexpected: "secret" }, { text: "x".repeat(LIMITS.text + 1) }]) {
      expect(callTool("mask_text", input).isError).toBe(true);
    }
    expect(callTool("restore_text", { text: "x", session_id: "a".repeat(65) }).isError).toBe(true);
    expect(JSON.stringify(callTool("secret-name", {}))).not.toContain("secret-name");
  });
  test("leere Eingabe und explizites Leeren funktionieren", () => {
    expect(mask("").masked).toBe("");
    const result = mask("a@example.com");
    clearSessions();
    expect(callTool("restore_text", { text: result.masked, session_id: result.session }).isError).toBe(true);
  });
});

describe("JSON-RPC", () => {
  test("deklariert genau fünf Werkzeuge und alle vier Hinweise", () => {
    expect(TOOLS.map((tool) => tool.name)).toEqual(["mask_text", "scan_text", "restore_text", "mask_json", "restore_json"]);
    for (const tool of TOOLS) {
      expect(tool.annotations.readOnlyHint).toBe(true);
      expect(tool.annotations.destructiveHint).toBe(false);
      expect(tool.annotations.openWorldHint).toBe(false);
      expect(typeof tool.annotations.title).toBe("string");
      for (const field of Object.values(tool.inputSchema.properties)) {
        expect(typeof (field as { description?: unknown }).description).toBe("string");
      }
    }
    expect(handle({ jsonrpc: "2.0", id: 1, method: "tools/list" })?.result).toEqual({ tools: TOOLS });
  });
  test("handelt unterstützte Protokollversion aus und spiegelt keine beliebige Version", () => {
    const init = (version: string) => handle({ jsonrpc: "2.0", id: 0, method: "initialize", params: { protocolVersion: version } })?.result;
    expect(init("2024-11-05")).toHaveProperty("protocolVersion", "2024-11-05");
    expect(init("invented")).toHaveProperty("protocolVersion", "2025-06-18");
  });
  test("Werkzeugaufruf verarbeitet Fehlargumente als Werkzeugfehler", () => {
    expect(handle({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "mask_text", arguments: { text: false } } })?.result).toHaveProperty("isError", true);
    expect(handle({ jsonrpc: "2.0", id: 1, method: "tools/call", params: {} })?.error?.code).toBe(-32602);
  });
  test("Notifications ohne Antwort; unbekannte Methode und defekte Anfragen abgelehnt", () => {
    expect(handle({ jsonrpc: "2.0", method: "notifications/initialized" })).toBeNull();
    expect(handle({ jsonrpc: "2.0", id: 2, method: "unknown" })?.error?.code).toBe(-32601);
    for (const input of [null, [], 1, { method: "ping" }, { jsonrpc: "2.0", id: {}, method: "ping" }, { jsonrpc: "2.0", id: 1, method: "ping", params: [] }]) expect(handle(input)?.error?.code).toBe(-32600);
    expect(handle({ jsonrpc: "2.0", id: "request", method: "ping" })).toEqual({ jsonrpc: "2.0", id: "request", result: {} });
  });
});
