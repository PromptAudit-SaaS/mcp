import { afterAll, afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { shield } from "./shield/index";
import { csvDelimiter, csvShape, FILE_LIMITS, FileError, maskFileText, readWorkspaceFile, transformCsv, workspaceRoot } from "./file";
import { activeTools, callTool, clearSessions, configureFiles, handle } from "./server";

// All values are fictional. Card number is the public Luhn-valid test number.
const base = realpathSync(mkdtempSync(join(tmpdir(), "pa-mcp-file-")));
const root = join(base, "project");
const outside = join(base, "outside.txt");
const put = (name: string, content: string | Uint8Array) => { writeFileSync(join(root, name), content); return name; };
mkdirSync(join(root, "data"), { recursive: true });
writeFileSync(outside, "outside jane@example.com");
afterAll(() => { configureFiles({}); rmSync(base, { recursive: true, force: true }); });
afterEach(() => { clearSessions(); configureFiles({ root }); });
configureFiles({ root });

function refusal(path: string, at = root): string {
  try { readWorkspaceFile(at, path); } catch (error) { if (error instanceof FileError) return error.message; throw error; }
  return "read";
}

describe("project directory boundary", () => {
  test("paths outside the project directory are refused before any filesystem access", () => {
    for (const path of ["../outside.txt", "data/../../outside.txt", outside, "..", ".", "/etc/passwd", join(root, "..", "outside.txt")]) {
      expect(refusal(path)).toBe("Path is outside the project directory.");
    }
    // Same answer whether or not the outside file exists: no existence oracle.
    expect(refusal("../does-not-exist.txt")).toBe("Path is outside the project directory.");
  });
  test("relative and absolute paths inside the project directory are read", () => {
    put("data/note.txt", "hello");
    expect(readWorkspaceFile(root, "data/note.txt").text).toBe("hello");
    expect(readWorkspaceFile(root, join(root, "data", "note.txt")).text).toBe("hello");
    expect(readWorkspaceFile(root, "data/../data/note.txt").bytes).toBe(5);
  });
  test("symbolic links to files and through directories are refused", () => {
    symlinkSync(outside, join(root, "link.txt"));
    symlinkSync(base, join(root, "linked-dir"));
    expect(refusal("link.txt")).toBe("Symbolic links are not read.");
    expect(refusal("linked-dir/outside.txt")).toBe("Symbolic links are not read.");
  });
  test("directories, missing files, invalid paths, binary, non-UTF-8 and oversized files are refused", () => {
    expect(refusal("data")).toBe("Not a regular file.");
    expect(refusal("missing.txt")).toBe("File not found.");
    expect(refusal("")).toBe("Invalid path.");
    expect(refusal("a\0b")).toBe("Invalid path.");
    expect(refusal("x".repeat(FILE_LIMITS.path + 1))).toBe("Invalid path.");
    expect(refusal(put("binary.bin", new Uint8Array([104, 0, 105])))).toBe("File is not UTF-8 text.");
    expect(refusal(put("latin1.txt", new Uint8Array([0xe4, 0xf6, 0xfc])))).toBe("File is not UTF-8 text.");
    expect(refusal(put("large.txt", "x".repeat(FILE_LIMITS.bytes + 1)))).toBe("File exceeds the 1 MB limit.");
    expect(readWorkspaceFile(root, put("limit.txt", "x".repeat(FILE_LIMITS.bytes))).bytes).toBe(FILE_LIMITS.bytes);
  });
  test("filesystem root and home directory are refused as project directory", () => {
    expect(() => workspaceRoot("/")).toThrow(FileError);
    expect(() => workspaceRoot(homedir())).toThrow(FileError);
    expect(() => workspaceRoot(join(base, "missing"))).toThrow(FileError);
    expect(workspaceRoot(root)).toBe(root);
  });
});

describe("CSV and TSV keep their table structure", () => {
  test("a credential URL no longer swallows the following columns", () => {
    const csv = "id,dsn,note\n1,postgres://user:fictional@db.example.com/app,keep\n";
    // Plain text masking merges two columns: the reason for cell-wise masking.
    expect(shield(csv).masked).toBe("id,dsn,note\n1,[DATABASE_URL_1]\n");
    const result = maskFileText(csv, ".csv");
    expect(result.format).toBe("csv");
    expect(result.masked).toBe("id,dsn,note\n1,[DATABASE_URL_1],keep\n");
    expect(csvShape(result.masked, ",")).toEqual([3, 3]);
  });
  test("tab-separated digit columns are not merged into one card number", () => {
    const tsv = "left\tright\n41111111\t11111111\n";
    expect(shield(tsv).masked).not.toBe(tsv);
    const result = maskFileText(tsv, ".tsv");
    expect(result.format).toBe("tsv");
    expect(result.masked).toBe(tsv);
    expect(result.counts).toEqual({});
  });
  test("delimiters, quoting, embedded line breaks and CRLF of untouched cells stay byte-identical", () => {
    const csv = 'name;mail;comment\r\n"Doe; Jane";jane@example.com;"said ""hi""\nsecond line"\r\n;;\r\nlast;x@example.org;';
    expect(csvDelimiter(csv)).toBe(";");
    const result = maskFileText(csv, ".csv");
    expect(result.masked).toBe('name;mail;comment\r\n"Doe; Jane";[EMAIL_1];"said ""hi""\nsecond line"\r\n;;\r\nlast;[EMAIL_2];');
    expect(csvShape(result.masked, ";")).toEqual(csvShape(csv, ";"));
    expect(csvShape(csv, ";")).toEqual([3, 3, 3, 3]);
  });
  test("masked values inside quoted cells are re-escaped; repeated values share one placeholder", () => {
    const csv = 'a,b\n"mail ""jane@example.com"" twice",jane@example.com\n';
    const result = maskFileText(csv, ".csv");
    expect(result.masked).toBe('a,b\n"mail ""[EMAIL_1]"" twice",[EMAIL_1]\n');
    expect(result.counts).toEqual({ EMAIL: 1 });
  });
  test("a full-width comma folded by normalization cannot create a new column", () => {
    const csv = "a,b\njane@example.com，x,y\n";
    const result = maskFileText(csv, ".csv");
    expect(result.masked).toBe('a,b\n"[EMAIL_1],x",y\n');
    expect(csvShape(result.masked, ",")).toEqual([2, 2]);
  });
  test("malformed quoting is masked as plain text and reported as text", () => {
    const csv = 'a,b\n"unterminated,jane@example.com\n';
    const result = maskFileText(csv, ".csv");
    expect(result.format).toBe("text");
    expect(result.masked).not.toContain("jane@example.com");
    expect(() => transformCsv('"a"b,c', ",", value => value)).toThrow();
  });
  test("an untouched table is returned unchanged", () => {
    const csv = 'x,y\n1,"two, three"\n\n4,5';
    expect(transformCsv(csv, ",", value => value)).toBe(csv);
    expect(maskFileText(csv, ".csv").masked).toBe(csv);
  });
});

describe("JSON, JSON Lines and plain text files", () => {
  test("JSON keys, number lexemes and whitespace stay unchanged", () => {
    const json = '{\n  "contact": "jane@example.com",\n  "amount": 9007199254740993,\n  "jane@example.com": true\n}\n';
    const result = maskFileText(json, ".json");
    expect(result.format).toBe("json");
    expect(result.masked).toBe('{\n  "contact": "[EMAIL_1]",\n  "amount": 9007199254740993,\n  "jane@example.com": true\n}\n');
  });
  test("JSON Lines are masked per line with shared placeholders and preserved line endings", () => {
    const lines = '{"mail":"jane@example.com"}\r\n\r\n{"mail":"jane@example.com","n":1.50}\n';
    const result = maskFileText(lines, ".jsonl");
    expect(result.format).toBe("jsonl");
    expect(result.masked).toBe('{"mail":"[EMAIL_1]"}\r\n\r\n{"mail":"[EMAIL_1]","n":1.50}\n');
    expect(maskFileText('{"a":1}\nnot json jane@example.com\n', ".ndjson")).toMatchObject({ format: "text", counts: { EMAIL: 1 } });
  });
  test("invalid JSON is still masked, as plain text", () => {
    const result = maskFileText('{ // comment\n "mail": "jane@example.com" }', ".json");
    expect(result.format).toBe("text");
    expect(result.masked).not.toContain("jane@example.com");
  });
  test("more than 10,000 distinct detected values are refused with a reason, not partially masked", () => {
    const many = Array.from({ length: 10_001 }, (_, index) => `u${index}@example.com`).join("\n");
    expect(() => maskFileText(many, ".csv")).toThrow("File has more than 10,000 distinct detected values.");
    expect(maskFileText(many.slice(0, many.lastIndexOf("\n")), ".txt").counts).toEqual({ EMAIL: 10_000 });
  });
  test("placeholder-like text already in a file is never reused", () => {
    const source = "see [EMAIL_1] and jane@example.com";
    const result = maskFileText(source, ".md");
    expect(result.masked).toBe("see [EMAIL_1] and [EMAIL_2]");
    expect([...result.map]).toEqual([["[EMAIL_2]", "jane@example.com"]]);
  });
});

describe("mask_file and scan_file tools", () => {
  test("mask_file returns masked content and metadata, never originals, and leaves the file unchanged", () => {
    const source = "DB_PASSWORD=fictional-password\nContact jane@example.com\n";
    put(".env", source);
    const result = callTool("mask_file", { path: ".env" });
    expect(result.isError).toBeUndefined();
    expect(result.structuredContent).toMatchObject({ masked: "DB_PASSWORD=[SECRET_1]\nContact [EMAIL_1]\n", counts: { SECRET: 1, EMAIL: 1 }, format: "text", bytes: source.length, lines: 2 });
    expect(JSON.stringify(result)).not.toContain("fictional-password");
    expect(JSON.stringify(result)).not.toContain("jane@example.com");
    expect(readFileSync(join(root, ".env"), "utf8")).toBe(source);
    const content = result.content[0]?.text;
    if (content === undefined) throw new Error("Missing file text response");
    const payload = JSON.parse(content) as { masked: string; session_id: string };
    expect<unknown>(payload).toEqual(result.structuredContent);
    expect(callTool("restore_text", { text: payload.masked, session_id: payload.session_id }).content[0]?.text).toBe(source);
  });
  test("a JSON file restores exactly through restore_json", () => {
    const source = '{"note":"line\\nbreak \\"jane@example.com\\"","n":1e3}';
    put("data/record.json", source);
    const result = callTool("mask_file", { path: "data/record.json" });
    expect(result.structuredContent?.format).toBe("json");
    expect(callTool("restore_json", { json: result.structuredContent?.masked, session_id: result.structuredContent?.session_id }).content[0]?.text).toBe(source);
  });
  test("custom terms apply to file cells", () => {
    put("data/projects.csv", "project,owner\nOrion,jane@example.com\n");
    const result = callTool("mask_file", { path: "data/projects.csv", custom_terms: ["Orion"] });
    expect(result.structuredContent).toMatchObject({ masked: "project,owner\n[TERM_1],[EMAIL_1]\n", format: "csv" });
  });
  test("scan_file returns categories only: no content, no matched values, no session", () => {
    put("data/list.csv", "mail\njane@example.com\njohn@example.org\n");
    const result = callTool("scan_file", { path: "data/list.csv" });
    expect(result.structuredContent).toEqual({ counts: { EMAIL: 2 }, clean: false, format: "csv", bytes: 39, lines: 3 });
    expect(JSON.stringify(result)).not.toContain("example");
    expect(callTool("scan_file", { path: put("clean.txt", "nothing here") }).structuredContent?.clean).toBe(true);
    expect(callTool("scan_file", { path: "data/list.csv" })).toEqual(result);
  });
  test("refusals name the reason without echoing path or content", () => {
    const result = callTool("mask_file", { path: "../outside.txt" });
    expect(result).toEqual({ isError: true, content: [{ type: "text", text: "Path is outside the project directory." }] });
    expect(callTool("scan_file", { path: "missing-secret-name.txt" }).content[0]?.text).toBe("File not found.");
    for (const input of [{}, { path: 1 }, { path: "clean.txt", text: "x" }, { path: "clean.txt", session_id: "x" }]) expect(callTool("mask_file", input).isError).toBe(true);
  });
  test("a too broad project directory disables reading with a clear instruction", () => {
    expect(() => configureFiles({ root: "/" })).toThrow("File tools need a project directory. Start the server with --root <directory>.");
  });
  test("without an explicit project directory there are no file tools", () => {
    configureFiles({});
    expect(activeTools().map(tool => tool.name)).toEqual(["mask_text", "scan_text", "restore_text", "clear_session", "mask_json", "restore_json", "scan_json"]);
    expect(callTool("mask_file", { path: "clean.txt" })).toEqual({ isError: true, content: [{ type: "text", text: "Unknown tool." }] });
    expect(callTool("scan_file", { path: "clean.txt" })).toEqual({ isError: true, content: [{ type: "text", text: "Unknown tool." }] });
    const init = handle({ jsonrpc: "2.0", id: 1, method: "initialize" })?.result as { instructions: string };
    expect(init.instructions).toContain("no file access");
    configureFiles({ root });
    expect(activeTools()).toHaveLength(9);
  });
  test("--no-files removes the file tools from discovery and from calls", () => {
    configureFiles({ enabled: false, root });
    expect(activeTools().map(tool => tool.name)).toEqual(["mask_text", "scan_text", "restore_text", "clear_session", "mask_json", "restore_json", "scan_json"]);
    expect(handle({ jsonrpc: "2.0", id: 1, method: "tools/list" })?.result).toEqual({ tools: activeTools() });
    expect(callTool("mask_file", { path: "clean.txt" })).toEqual({ isError: true, content: [{ type: "text", text: "Unknown tool." }] });
    expect(callTool("mask_text", { text: "jane@example.com" }).isError).toBeUndefined();
  });
});

describe("scan_json", () => {
  test("counts string values only and keeps no session", () => {
    const result = callTool("scan_json", { json: '{"jane@example.com":"x","mail":"jane@example.com","card":4111111111111111}' });
    expect(result.structuredContent).toEqual({ counts: { EMAIL: 1 }, clean: false });
    expect(JSON.stringify(result)).not.toContain("jane@example.com");
    expect(callTool("scan_json", { json: '{"a":1}' }).structuredContent).toEqual({ counts: {}, clean: true });
    expect(callTool("scan_json", { json: "{broken" }).isError).toBe(true);
  });
});
