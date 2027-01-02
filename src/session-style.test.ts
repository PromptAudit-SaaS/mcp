import { afterAll, afterEach, describe, expect, spyOn, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ALL_TOOLS, callTool, clearSessions, configureFiles, configureTerms, LIMITS, parseTermsFile } from "./server";
import { FileError } from "./file";
import { fromSafe, placeholderLiterals, toSafe } from "./masking";

// All values are fictional. The IBAN is the public mod-97 example, the AHV number the official arithmetic example.
const base = realpathSync(mkdtempSync(join(tmpdir(), "pa-mcp-session-")));
const root = join(base, "project");
mkdirSync(root, { recursive: true });
const put = (name: string, content: string) => { writeFileSync(join(root, name), content); return name; };
afterAll(() => { configureFiles({}); rmSync(base, { recursive: true, force: true }); });
afterEach(() => { clearSessions(); configureTerms([]); configureFiles({ root }); });
configureFiles({ root });

type Payload = { masked: string; session_id: string; counts: Record<string, number>; format?: string; format_fallback?: boolean };
function mask(name: string, args: Record<string, unknown>): Payload {
  const result = callTool(name, args);
  const payload = result.structuredContent;
  if (result.isError || payload?.masked === undefined || payload.session_id === undefined) throw new Error("masking failed: " + (result.content[0]?.text ?? ""));
  expect(JSON.parse(result.content[0]?.text ?? "")).toEqual(payload);
  return payload as Payload;
}
const restore = (text: string, session_id: string) => callTool("restore_text", { text, session_id }).content[0]?.text;
const message = (name: string, args: Record<string, unknown>) => { const result = callTool(name, args); return result.isError ? result.content[0]?.text : "accepted"; };

describe("continuing a session across calls", () => {
  test("the same value keeps its placeholder over text, JSON and file calls; new values count upwards", () => {
    const first = mask("mask_text", { text: "Mail a@example.com" });
    expect(first.masked).toBe("Mail [EMAIL_1]");
    const second = mask("mask_json", { json: '{"to":"b@example.com","cc":"a@example.com","n":1.50}', session_id: first.session_id });
    expect(second.session_id).toBe(first.session_id);
    expect(second.masked).toBe('{"to":"[EMAIL_2]","cc":"[EMAIL_1]","n":1.50}');
    expect(second.counts).toEqual({ EMAIL: 2 });
    const third = mask("mask_file", { path: put("people.csv", "id,mail\n1,a@example.com\n2,c@example.com\n"), session_id: first.session_id });
    expect(third.masked).toBe("id,mail\n1,[EMAIL_1]\n2,[EMAIL_3]\n");
    expect(restore("[EMAIL_1] [EMAIL_2] [EMAIL_3]", first.session_id)).toBe("a@example.com b@example.com c@example.com");
  });
  test("without session_id every call still starts its own session and numbering", () => {
    const first = mask("mask_text", { text: "a@example.com" }), second = mask("mask_text", { text: "b@example.com" });
    expect(first.session_id).not.toBe(second.session_id);
    expect(second.masked).toBe("[EMAIL_1]");
  });
  test("two different values never share a placeholder, also when earlier input held placeholder-like text", () => {
    const first = mask("mask_text", { text: "literal [EMAIL_2] and a@example.com" });
    expect(first.masked).toBe("literal [EMAIL_2] and [EMAIL_1]");
    const second = mask("mask_text", { text: "b@example.com", session_id: first.session_id });
    expect(second.masked).toBe("[EMAIL_3]");
    expect(restore(first.masked + " " + second.masked, first.session_id)).toBe("literal [EMAIL_2] and a@example.com b@example.com");
  });
  test("masked text sent again in the same session comes back unchanged", () => {
    for (const placeholder_style of ["tag", "safe"]) {
      const first = mask("mask_text", { text: "a@example.com, CH93 0076 2011 6238 5295 7", placeholder_style });
      const again = mask("mask_text", { text: first.masked, session_id: first.session_id, placeholder_style });
      expect(again.masked).toBe(first.masked);
      expect(restore(again.masked, first.session_id)).toBe("a@example.com, CH93 0076 2011 6238 5295 7");
    }
  });
  test("an unknown, expired or cleared session_id is refused and starts no new session", () => {
    const first = mask("mask_text", { text: "a@example.com" });
    expect(message("mask_text", { text: "b@example.com", session_id: "0".repeat(32) })).toBe("Unknown or expired session.");
    expect(message("mask_json", { json: "{}", session_id: "0".repeat(32) })).toBe("Unknown or expired session.");
    expect(message("mask_text", { text: "x", session_id: 5 })).toBe("Invalid input or local processing failed.");
    expect(message("scan_text", { text: "x", session_id: first.session_id })).toBe("Invalid tool arguments.");
    callTool("clear_session", { session_id: first.session_id });
    expect(message("mask_text", { text: "b@example.com", session_id: first.session_id })).toBe("Unknown or expired session.");
  });
  test("continuing does not extend the 60 minutes counted from the first call", () => {
    const clock = spyOn(Date, "now").mockReturnValue(1_000);
    try {
      const first = mask("mask_text", { text: "a@example.com" });
      clock.mockReturnValue(1_000 + LIMITS.sessionTtlMs - 1);
      expect(mask("mask_text", { text: "b@example.com", session_id: first.session_id }).masked).toBe("[EMAIL_2]");
      clock.mockReturnValue(1_000 + LIMITS.sessionTtlMs);
      expect(message("mask_text", { text: "c@example.com", session_id: first.session_id })).toBe("Unknown or expired session.");
      expect(message("restore_text", { text: "[EMAIL_1]", session_id: first.session_id })).toBe("Unknown or expired session.");
    } finally { clock.mockRestore(); }
  });
  test("growth counts against the memory limit: other sessions are evicted first, the continued one is never dropped", () => {
    const secret = (char: string) => "DB_PASSWORD=" + char.repeat(900_000);
    const other = mask("mask_text", { text: secret("z") });
    const kept = mask("mask_text", { text: secret("a") });
    for (const char of "bcdefg") expect(mask("mask_text", { text: secret(char), session_id: kept.session_id }).session_id).toBe(kept.session_id);
    expect(restore("[SECRET_1]", other.session_id)).toBe("z".repeat(900_000));
    // Eight values of 900,000 characters plus the other session exceed 8,000,000 stored characters: the other one goes.
    expect(mask("mask_text", { text: secret("h"), session_id: kept.session_id }).session_id).toBe(kept.session_id);
    expect(message("restore_text", { text: "[SECRET_1]", session_id: other.session_id })).toBe("Unknown or expired session.");
    // A ninth value cannot fit even alone: refused, nothing of the continued session is lost.
    const bystander = mask("mask_text", { text: "a@example.com" });
    expect(message("mask_text", { text: secret("i"), session_id: kept.session_id })).toBe("Local memory limit reached.");
    expect(restore("[EMAIL_1]", bystander.session_id)).toBe("a@example.com");
    expect(restore("DB_PASSWORD=[SECRET_1]", kept.session_id)).toBe(secret("a"));
    expect(message("mask_text", { text: secret("a"), session_id: kept.session_id })).toBe("accepted");
  });
});

describe("clear_session", () => {
  test("removes one session at once, reports only a status and leaves other sessions alone", () => {
    const first = mask("mask_text", { text: "a@example.com" }), second = mask("mask_text", { text: "b@example.com" });
    const cleared = callTool("clear_session", { session_id: first.session_id });
    expect(cleared).toEqual({ content: [{ type: "text", text: "Session cleared." }], structuredContent: { cleared: true } });
    expect(JSON.stringify(cleared)).not.toContain("example.com");
    expect(message("restore_text", { text: first.masked, session_id: first.session_id })).toBe("Unknown or expired session.");
    expect(restore(second.masked, second.session_id)).toBe("b@example.com");
    expect(callTool("clear_session", { session_id: first.session_id })).toEqual({ content: [{ type: "text", text: "Unknown or expired session; nothing to clear." }], structuredContent: { cleared: false } });
  });
  test("the expiry timer of a cleared session is cancelled", () => {
    const cancelled = spyOn(globalThis, "clearTimeout");
    try {
      const first = mask("mask_text", { text: "a@example.com" });
      const before = cancelled.mock.calls.length;
      callTool("clear_session", { session_id: first.session_id });
      expect(cancelled.mock.calls.length).toBe(before + 1);
    } finally { cancelled.mockRestore(); }
  });
  test("wrong arguments are refused without echoing them", () => {
    for (const input of [null, {}, { session_id: 1 }, { session_id: "a".repeat(65) }, { session_id: "a", text: "secret-value" }]) {
      const result = callTool("clear_session", input);
      expect(result.isError).toBe(true);
      expect(JSON.stringify(result)).not.toContain("secret-value");
    }
  });
  test("the description states what it returns and that erasure is not guaranteed", () => {
    const description = ALL_TOOLS.find((tool) => tool.name === "clear_session")?.description ?? "";
    for (const part of ["Session cleared.", "Unknown or expired session; nothing to clear.", "`cleared`", "does not guarantee physical memory erasure"]) expect(description).toContain(part);
  });
});

describe("placeholder_style safe", () => {
  test("bracket-free placeholders, e-mail on the reserved .invalid domain, restored with the same session", () => {
    const source = "Mail jane@example.com, IBAN CH93 0076 2011 6238 5295 7, AHV 756.6523.5720.40";
    const result = mask("mask_text", { text: source, placeholder_style: "safe" });
    expect(result.masked).toBe("Mail PA_EMAIL_001@example.invalid, IBAN PA_IBAN_001, AHV PA_AHV_001");
    expect(result.counts).toEqual({ EMAIL: 1, IBAN: 1, AHV: 1 });
    expect(restore(result.masked, result.session_id)).toBe(source);
    // Both forms of the same placeholder restore, also when a model dropped the e-mail domain.
    expect(restore("[EMAIL_1] / PA_EMAIL_001 / [IBAN_1]", result.session_id)).toBe("jane@example.com / jane@example.com / CH93 0076 2011 6238 5295 7");
  });
  test("the default form is unchanged and an unknown style is refused", () => {
    expect(mask("mask_text", { text: "jane@example.com" }).masked).toBe("[EMAIL_1]");
    expect(mask("mask_text", { text: "jane@example.com", placeholder_style: "tag" }).masked).toBe("[EMAIL_1]");
    expect(message("mask_text", { text: "jane@example.com", placeholder_style: "pseudo" })).toBe("Invalid input or local processing failed.");
    expect(message("scan_text", { text: "x", placeholder_style: "safe" })).toBe("Invalid tool arguments.");
  });
  test("YAML and SQL keep their shape: no square bracket is introduced", () => {
    const yaml = "owner:\n  mail: jane@example.com\n  iban: CH93 0076 2011 6238 5295 7\nurl: postgres://app:fictional-pass@db.internal:5432/app\n";
    const result = mask("mask_file", { path: put("config.yaml", yaml), placeholder_style: "safe" });
    expect(result.masked).toBe("owner:\n  mail: PA_EMAIL_001@example.invalid\n  iban: PA_IBAN_001\nurl: PA_DATABASE_URL_001\n");
    expect(result.masked).not.toMatch(/[[\]]/);
    expect(restore(result.masked, result.session_id)).toBe(yaml);
    const sql = mask("mask_text", { text: "INSERT INTO c (mail) VALUES ('jane@example.com');", placeholder_style: "safe" });
    expect(sql.masked).toBe("INSERT INTO c (mail) VALUES ('PA_EMAIL_001@example.invalid');");
  });
  test("a placeholder that touches a letter, digit or underscore keeps its brackets and still restores", () => {
    const source = "Ref x+41 79 555 01 23y";
    const result = mask("mask_text", { text: "call +41 79 555 01 23x", placeholder_style: "safe" });
    expect(result.masked).toBe("call [PHONE_1]x");
    expect(restore(result.masked, result.session_id)).toBe("call +41 79 555 01 23x");
    expect(source).toContain("+41");
  });
  test("bracket-free text that was already in the input is never restored to a real value", () => {
    const source = "note PA_IBAN_001 and PA_EMAIL_002@example.invalid, real CH93 0076 2011 6238 5295 7 and jane@example.com";
    for (const placeholder_style of ["tag", "safe"]) {
      const result = mask("mask_text", { text: source, placeholder_style });
      expect(result.masked).not.toContain("CH93");
      expect(result.masked).not.toContain("jane@");
      expect(result.masked).toContain("note PA_IBAN_001 and ");
      expect(restore(result.masked, result.session_id)).toBe(source);
    }
  });
  test("JSON values use the safe form and restore_json escapes the originals", () => {
    const source = '{"mail":"jane@example.com","note":"say \\"hi\\" to Frau Muster","n":1e3}';
    const result = mask("mask_json", { json: source, placeholder_style: "safe" });
    expect(result.masked).toBe('{"mail":"PA_EMAIL_001@example.invalid","note":"say \\"hi\\" to Frau PA_NAME_001","n":1e3}');
    expect(callTool("restore_json", { json: result.masked, session_id: result.session_id }).content[0]?.text).toBe(source);
  });
  test("the two forms convert only placeholders the session knows", () => {
    const known = (tag: string) => tag === "[API_KEY_12]" || tag === "[EMAIL_1]";
    expect(toSafe("[API_KEY_12] [API_KEY_13] a[EMAIL_1]", known)).toBe("PA_API_KEY_012 [API_KEY_13] a[EMAIL_1]");
    expect(fromSafe("PA_API_KEY_012 PA_API_KEY_12 PA_API_KEY_013 xPA_EMAIL_001", known)).toBe("[API_KEY_12] PA_API_KEY_12 PA_API_KEY_013 xPA_EMAIL_001");
    expect(placeholderLiterals("[EMAIL_1] [EMAIL_7] PA_IBAN_003 PA_IBAN_3", known)).toEqual(["[EMAIL_7]", "[IBAN_3]"]);
  });
  test("restoring the bracket-free form stays inside the output limit", () => {
    const result = mask("mask_text", { text: "DB_PASSWORD=" + "p".repeat(20_000), placeholder_style: "safe" });
    expect(result.masked).toBe("DB_PASSWORD=PA_SECRET_001");
    expect(callTool("restore_text", { text: "PA_SECRET_001 ".repeat(99), session_id: result.session_id }).isError).toBeUndefined();
    expect(message("restore_text", { text: "PA_SECRET_001 ".repeat(101), session_id: result.session_id })).toBe("Restored output exceeds the size limit.");
  });
});

describe("a file that does not have the structure of its extension", () => {
  test("is masked as plain text and says so; intact and plain files carry no flag", () => {
    const broken = mask("mask_file", { path: put("broken.csv", 'id,mail\n1,"jane@example.com\n') });
    expect(broken).toMatchObject({ masked: 'id,mail\n1,"[EMAIL_1]\n', format: "text", format_fallback: true });
    const scan = callTool("scan_file", { path: put("broken.json", '{"mail": "jane@example.com"') });
    expect(scan.structuredContent).toMatchObject({ counts: { EMAIL: 1 }, format: "text", format_fallback: true });
    expect("format_fallback" in mask("mask_file", { path: put("fine.csv", "id,mail\n1,jane@example.com\n") })).toBe(false);
    expect("format_fallback" in mask("mask_file", { path: put("notes.txt", "jane@example.com\n") })).toBe(false);
  });
});

describe("terms loaded at server start", () => {
  test("one term per line; blank lines, comments, duplicates and a byte-order mark are skipped", () => {
    expect(parseTermsFile("\uFEFF# project names\nOrion\n\n  Falcon Nine  \r\nOrion\n")).toEqual(["Orion", "Falcon Nine"]);
    expect(parseTermsFile("")).toEqual([]);
  });
  test("more than 1,000 terms or a term above 256 characters is refused with a fixed message", () => {
    const refused = (content: string) => { try { parseTermsFile(content); } catch (error) { return error instanceof FileError ? error.message : "other"; } return "accepted"; };
    expect(refused(Array.from({ length: 1001 }, (_, i) => "term" + i).join("\n"))).toBe("Terms file must hold at most 1,000 terms of 1–256 characters, one per line.");
    expect(refused("x".repeat(257))).toBe("Terms file must hold at most 1,000 terms of 1–256 characters, one per line.");
    expect(refused(Array.from({ length: 1000 }, (_, i) => "term" + i).join("\n"))).toBe("accepted");
  });
  test("they apply to every mask and scan call, in addition to custom_terms and the built-in rules", () => {
    configureTerms(["Orion"]);
    expect(mask("mask_text", { text: "Project orion, jane@example.com" }).masked).toBe("Project [TERM_1], [EMAIL_1]");
    expect(mask("mask_text", { text: "Orion and Falcon", custom_terms: ["Falcon"] }).masked).toBe("[TERM_1] and [TERM_2]");
    expect(callTool("scan_json", { json: '{"p":"Orion"}' }).structuredContent).toEqual({ counts: { TERM: 1 }, clean: false });
    expect(mask("mask_file", { path: put("plan.txt", "Orion\n") }).masked).toBe("[TERM_1]\n");
    configureTerms([]);
    expect(callTool("scan_text", { text: "Orion" }).structuredContent).toEqual({ counts: {}, clean: true });
  });
  test("both lists together may hold at most 1,000 terms", () => {
    configureTerms(["Orion"]);
    const many = Array.from({ length: 1000 }, (_, i) => "term" + i);
    expect(message("mask_text", { text: "x", custom_terms: many })).toBe("Terms loaded at start and custom_terms together exceed 1,000 terms.");
    expect(message("mask_text", { text: "x", custom_terms: many.slice(1) })).toBe("accepted");
  });
});

describe("Swiss AHV number through the tools", () => {
  test("a valid number is masked and counted, a wrong check digit is left alone", () => {
    expect(mask("mask_text", { text: "AHV 756.6523.5720.40" }).masked).toBe("AHV [AHV_1]");
    expect(callTool("scan_text", { text: "Nr. 756.6523.5720.41" }).structuredContent).toEqual({ counts: {}, clean: true });
  });
});
