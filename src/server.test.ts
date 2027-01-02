import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { callTool, clearSessions, configureFiles, handle, LIMITS, ALL_TOOLS as TOOLS } from "./server";

afterEach(clearSessions);
function mask(source: string) {
  const result = callTool("mask_text", { text: source });
  const masked = result.structuredContent?.masked;
  const session = result.structuredContent?.session_id;
  if (masked === undefined || session === undefined) throw new Error("Maskierung fehlgeschlagen");
  return { masked, session };
}

describe("MCP-Werkzeuge", () => {
  test("text-only clients restore using only the mask response content", () => {
    const source = "Contact jane@example.com";
    const result = callTool("mask_text", { text: source });
    const content = result.content[0]?.text;
    if (content === undefined) throw new Error("Missing MCP text response");
    const payload = JSON.parse(content) as { masked: string; session_id: string; counts: Record<string, number> };
    expect<unknown>(payload).toEqual(result.structuredContent);
    expect(payload.counts).toEqual({ EMAIL: 1 });
    expect(payload.session_id).toMatch(/^[a-f0-9]{32}$/);
    expect(content).not.toContain("jane@example.com");
    expect(callTool("restore_text", { text: payload.masked, session_id: payload.session_id }).content[0]?.text).toBe(source);
  });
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
    expect(TOOLS.map((tool) => tool.annotations.idempotentHint)).toEqual([false, true, true, true, false, true, true, false, true]);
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
  test("Node-Zufallsquelle: Sitzungsreferenz entsteht ohne globales WebCrypto", () => {
    const holder = globalThis as { crypto?: unknown };
    const original = Object.getOwnPropertyDescriptor(globalThis, "crypto");
    Object.defineProperty(globalThis, "crypto", { value: undefined, configurable: true, writable: true });
    try {
      expect(holder.crypto).toBeUndefined();
      expect(mask("a@example.com").session).toMatch(/^[a-f0-9]{32}$/);
    } finally { if (original) Object.defineProperty(globalThis, "crypto", original); }
  });
  test("abgelaufene Sitzung wird ohne weiteren Werkzeugaufruf entfernt", () => {
    const timers = spyOn(globalThis, "setTimeout");
    try {
      const result = mask("a@example.com");
      const call = timers.mock.calls.find((entry) => entry[1] === LIMITS.sessionTtlMs);
      const expire = call?.[0];
      if (typeof expire !== "function") throw new Error("Ablauf-Timer fehlt");
      // Die Uhr bleibt stehen: nur der Timer selbst darf die Zuordnung entfernen.
      const clock = spyOn(Date, "now").mockReturnValue(Date.now());
      try {
        expire();
        expect(callTool("restore_text", { text: result.masked, session_id: result.session }).content[0]?.text).toBe("Unknown or expired session.");
      } finally { clock.mockRestore(); }
    } finally { timers.mockRestore(); }
  });
  test("jede angenommene Maskierung lässt sich zurückwandeln; zu grosse Ausgabe wird fest abgelehnt", () => {
    const fits = "a@b.co ".repeat(90_000);
    const result = mask(fits);
    expect(result.masked.length).toBeGreaterThan(fits.length);
    expect(result.masked.length).toBeLessThanOrEqual(LIMITS.text);
    expect(callTool("restore_text", { text: result.masked, session_id: result.session }).content[0]?.text).toBe(fits);
    const refused = callTool("mask_text", { text: "a@b.co ".repeat(140_000) });
    expect(refused.isError).toBe(true);
    expect(refused.content[0]?.text).toBe("Masked output exceeds the size limit; split the input.");
    expect(refused.structuredContent).toBeUndefined();
  });
  test("Rückwandlung begrenzt die vergrösserte Ausgabe vor der Zusammensetzung", () => {
    const secret = "p".repeat(20_000);
    const result = mask("DB_PASSWORD=" + secret);
    const token = result.masked.slice("DB_PASSWORD=".length);
    expect(token).toMatch(/^\[[A-Z_]+_\d+\]$/);
    const within = callTool("restore_text", { text: token.repeat(99), session_id: result.session });
    expect(within.isError).toBeUndefined();
    expect(within.content[0]?.text.length).toBe(99 * secret.length);
    for (const repeats of [101, 1_000]) {
      const refused = callTool("restore_text", { text: token.repeat(repeats), session_id: result.session });
      expect(refused.isError).toBe(true);
      expect(refused.content[0]?.text).toBe("Restored output exceeds the size limit.");
    }
    const json = callTool("restore_json", { json: JSON.stringify({ values: Array.from({ length: 101 }, () => token) }), session_id: result.session });
    expect(json.isError).toBe(true);
    expect(json.content[0]?.text).toBe("Restored output exceeds the size limit.");
  });
  test("JSON-Rückwandlung zählt die Escape-Vergrösserung mit", () => {
    const secret = "\u0001".repeat(60_000);
    const masked = callTool("mask_json", { json: JSON.stringify({ k: "DB_PASSWORD=" + secret }) });
    const payload = masked.structuredContent;
    if (payload?.masked === undefined || payload.session_id === undefined) throw new Error("Maskierung fehlgeschlagen");
    const token = /\[[A-Z_]+_\d+\]/.exec(payload.masked)?.[0];
    if (token === undefined) throw new Error("Platzhalter fehlt");
    const single = callTool("restore_json", { json: JSON.stringify({ k: token }), session_id: payload.session_id });
    expect(single.isError).toBeUndefined();
    const refused = callTool("restore_json", { json: JSON.stringify({ values: Array.from({ length: 6 }, () => token) }), session_id: payload.session_id });
    expect(refused.content[0]?.text).toBe("Restored output exceeds the size limit.");
  });
  test("leere Eingabe und explizites Leeren funktionieren", () => {
    expect(mask("").masked).toBe("");
    const result = mask("a@example.com");
    clearSessions();
    expect(callTool("restore_text", { text: result.masked, session_id: result.session }).isError).toBe(true);
  });
});

describe("Werkzeugbeschreibungen entsprechen dem Verhalten", () => {
  const described = (name: string) => TOOLS.find((tool) => tool.name === name)?.description ?? "";
  test("Platzhalterform, gleiche Werte, Sitzungsreferenz und Zählung wie beschrieben", () => {
    const result = callTool("mask_text", { text: "a@example.com b@example.com a@example.com", custom_terms: ["Falcon"] });
    expect(result.structuredContent?.masked).toBe("[EMAIL_1] [EMAIL_2] [EMAIL_1]");
    expect(result.structuredContent?.counts).toEqual({ EMAIL: 2 });
    expect(result.structuredContent?.session_id).toMatch(/^[a-f0-9]{32}$/);
    expect(described("mask_text")).toContain("[CATEGORY_n]");
    // Eigene Begriffe ergänzen die eingebaute Erkennung und erscheinen als TERM.
    const terms = callTool("mask_text", { text: "Project Falcon, a@example.com", custom_terms: ["falcon"] });
    expect(terms.structuredContent?.masked).toBe("Project [TERM_1], [EMAIL_1]");
  });
  test("Prüfwerkzeuge liefern nur Zählung und clean, keine Sitzung", () => {
    const hit = callTool("scan_text", { text: "a@example.com" });
    expect(hit.content[0]?.text).toBe("Detected: EMAIL: 1");
    expect(hit.structuredContent).toEqual({ counts: { EMAIL: 1 }, clean: false });
    const none = callTool("scan_json", { json: '{"note":"hello"}' });
    expect(none.content[0]?.text).toBe("No known pattern found");
    expect(none.structuredContent).toEqual({ counts: {}, clean: true });
  });
  test("Rückwandlung: unbekannte Platzhalter bleiben, Sitzung bleibt nutzbar, feste Fehlermeldung", () => {
    const { masked, session } = mask("a@example.com");
    const once = callTool("restore_text", { text: `${masked} [EMAIL_9]`, session_id: session });
    expect(once.content[0]?.text).toBe("a@example.com [EMAIL_9]");
    expect(once.structuredContent).toBeUndefined();
    expect(callTool("restore_text", { text: masked, session_id: session }).content[0]?.text).toBe("a@example.com");
    expect(callTool("restore_text", { text: masked, session_id: "0".repeat(32) }).content[0]?.text).toBe("Unknown or expired session.");
    expect(described("restore_text")).toContain("Unknown or expired session.");
  });
  test("jedes Werkzeug nennt Einsatz, Alternative und Rückgabe; Maskierwerkzeuge nennen das passende Rückwandlungswerkzeug", () => {
    for (const tool of TOOLS) {
      expect(tool.description).toMatch(/Use it /);
      expect(tool.description).toMatch(/Returns /);
      const kind = tool.name.split("_")[1];
      // clear_session has no sibling of its kind; it names the restore tools that stop working afterwards.
      if (tool.name === "clear_session") { expect(tool.description).toContain("restore_text"); expect(tool.description).toContain("restore_json"); continue; }
      const siblings = TOOLS.filter((other) => other.name !== tool.name && (other.name.startsWith(tool.name.split("_")[0] + "_") || other.name.endsWith("_" + kind)));
      expect(siblings.some((other) => tool.description.includes(other.name))).toBe(true);
    }
    expect(described("mask_text")).toContain("restore_text");
    expect(described("mask_json")).toContain("restore_json");
    expect(described("mask_file")).toContain("restore_json");
  });
});

describe("JSON-RPC", () => {
  test("deklariert genau neun Werkzeuge und alle vier Hinweise", () => {
    expect(TOOLS.map((tool) => tool.name)).toEqual(["mask_text", "scan_text", "restore_text", "clear_session", "mask_json", "restore_json", "scan_json", "mask_file", "scan_file"]);
    // Glama-Hinweis: Sitzungsdauer steht bereits beim Maskieren im Schema, nicht erst beim Wiederherstellen.
    for (const tool of TOOLS.filter((entry) => entry.name.startsWith("mask_"))) expect(tool.description).toContain("expires at most 60 minutes after creation");
    for (const tool of TOOLS) {
      // Nur clear_session verändert den Zustand: es entfernt eine Zuordnung endgültig.
      expect(tool.annotations.readOnlyHint).toBe(tool.name !== "clear_session");
      expect(tool.annotations.destructiveHint).toBe(tool.name === "clear_session");
      expect(tool.annotations.openWorldHint).toBe(false);
      expect(typeof tool.annotations.title).toBe("string");
      for (const field of Object.values(tool.inputSchema.properties)) {
        expect(typeof (field as { description?: unknown }).description).toBe("string");
      }
    }
    // Ohne ausdrücklich genannten Projektordner werden die beiden Dateiwerkzeuge nicht angeboten.
    configureFiles({});
    expect(handle({ jsonrpc: "2.0", id: 1, method: "tools/list" })?.result).toEqual({ tools: TOOLS.filter((tool) => !tool.name.endsWith("_file")) });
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
