import { closeSync, constants, fstatSync, lstatSync, openSync, readSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { extname, isAbsolute, join, parse, relative, resolve, sep } from "node:path";
import { transformSerializedJson } from "./shield/tool-calls";
import { maskWith, type MaskContext } from "./masking";

export const FILE_LIMITS = { bytes: 1_000_000, path: 4096, cells: 200_000, lines: 50_000 } as const;
export type FileFormat = "json" | "jsonl" | "csv" | "tsv" | "text";
/** Messages are fixed strings: safe to return to the caller, never contain file contents. */
export class FileError extends Error {}

/** Canonical project directory. The filesystem root and the home directory are refused as too broad. */
export function workspaceRoot(directory: string): string {
  let root: string;
  try { root = realpathSync(resolve(directory)); } catch { throw new FileError("Project directory not found."); }
  if (!lstatSync(root).isDirectory()) throw new FileError("Project directory not found.");
  let home = "";
  try { home = realpathSync(homedir()); } catch { /* no home directory: only the root rule applies */ }
  if (root === parse(root).root || root === home) throw new FileError("File tools need a project directory. Start the server with --root <directory>.");
  return root;
}

export interface WorkspaceFile { text: string; bytes: number; extension: string }

/** Lexical containment is decided before any filesystem access, so paths outside the root reveal nothing. */
export function readWorkspaceFile(root: string, path: string): WorkspaceFile {
  if (path.length < 1 || path.length > FILE_LIMITS.path || path.includes("\0")) throw new FileError("Invalid path.");
  const target = resolve(root, path);
  const inside = relative(root, target);
  if (inside === "" || inside === ".." || inside.startsWith(".." + sep) || isAbsolute(inside)) throw new FileError("Path is outside the project directory.");
  let current = root;
  for (const part of inside.split(sep)) {
    current = join(current, part);
    let link: boolean;
    try { link = lstatSync(current).isSymbolicLink(); } catch { throw new FileError("File not found."); }
    if (link) throw new FileError("Symbolic links are not read.");
  }
  let fd: number;
  try { fd = openSync(target, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0)); }
  catch { throw new FileError("File could not be opened."); }
  try {
    // Validate the opened descriptor, not the pathname: the entry may have been replaced after the checks above.
    const stat = fstatSync(fd);
    if (!stat.isFile()) throw new FileError("Not a regular file.");
    if (stat.size > FILE_LIMITS.bytes) throw new FileError("File exceeds the 1 MB limit.");
    const chunks: Buffer[] = [];
    let bytes = 0;
    while (true) {
      const chunk = Buffer.alloc(65_536);
      const size = readSync(fd, chunk, 0, chunk.length, null);
      if (size === 0) break;
      bytes += size;
      if (bytes > FILE_LIMITS.bytes) throw new FileError("File exceeds the 1 MB limit.");
      chunks.push(chunk.subarray(0, size));
    }
    const data = Buffer.concat(chunks);
    if (data.includes(0)) throw new FileError("File is not UTF-8 text.");
    let text: string;
    try { text = new TextDecoder("utf-8", { fatal: true }).decode(data); } catch { throw new FileError("File is not UTF-8 text."); }
    return { text, bytes, extension: extname(target).toLowerCase() };
  } finally { closeSync(fd); }
}

const FORMATS: Readonly<Record<string, FileFormat>> = { ".json": "json", ".jsonl": "jsonl", ".ndjson": "jsonl", ".csv": "csv", ".tsv": "tsv", ".tab": "tsv" };
export function formatOf(extension: string): FileFormat { return FORMATS[extension] ?? "text"; }

/** Most frequent candidate outside quotes on the first non-empty line; comma when undecided. */
export function csvDelimiter(raw: string): string {
  const counts = new Map<string, number>([[",", 0], [";", 0], ["\t", 0], ["|", 0]]);
  let quoted = false, seen = false;
  for (let i = 0; i < raw.length && i < 65_536; i++) {
    const char = raw[i] ?? "";
    if (char === '"') quoted = !quoted;
    else if (!quoted && (char === "\n" || char === "\r")) { if (seen) break; }
    else { seen = true; if (!quoted && counts.has(char)) counts.set(char, (counts.get(char) ?? 0) + 1); }
  }
  let best = ",", most = 0;
  for (const [char, count] of counts) if (count > most) { best = char; most = count; }
  return best;
}

/**
 * Rewrites cell values only. Delimiters, line endings and quoting of untouched cells stay byte-identical;
 * a rewritten cell is quoted when its new value needs it. Malformed quoting throws rather than guessing.
 */
export function transformCsv(raw: string, delimiter: string, transform: (value: string) => string): string {
  let out = "", cursor = 0, i = 0, cells = 0;
  const ends = (index: number) => index >= raw.length || raw[index] === delimiter || raw[index] === "\n" || raw[index] === "\r";
  const quote = (value: string) => '"' + value.replace(/"/g, '""') + '"';
  while (i < raw.length) {
    if (raw[i] === "\n" || raw[i] === "\r") { i++; continue; }
    // One record: cells separated by the delimiter until a line break outside quotes.
    while (true) {
      if (++cells > FILE_LIMITS.cells) throw new RangeError("Cell budget exceeded.");
      const start = i;
      if (raw[i] === '"') {
        i++;
        while (i < raw.length && (raw[i] !== '"' || raw[i + 1] === '"')) i += raw[i] === '"' ? 2 : 1;
        if (i >= raw.length) throw new SyntaxError("Unterminated quoted cell.");
        i++;
        if (!ends(i)) throw new SyntaxError("Text after closing quote.");
        const value = raw.slice(start + 1, i - 1).replace(/""/g, '"');
        const next = transform(value);
        if (next !== value) { out += raw.slice(cursor, start) + quote(next); cursor = i; }
      } else {
        while (!ends(i)) i++;
        const value = raw.slice(start, i);
        const next = transform(value);
        if (next !== value) {
          // Quote only when masking introduced a character that would change the table; literal quotes that were already there stay as they are.
          const unsafe = next.includes(delimiter) || /[\r\n]/.test(next) || (next.includes('"') && !value.includes('"'));
          out += raw.slice(cursor, start) + (unsafe ? quote(next) : next); cursor = i;
        }
      }
      if (raw[i] !== delimiter) break;
      i++;
      if (i >= raw.length) { cells++; break; } // trailing delimiter: final empty cell, nothing to rewrite
    }
  }
  return out + raw.slice(cursor);
}

/** Cells per record; used to prove that masking kept the table shape. */
export function csvShape(raw: string, delimiter: string): number[] {
  const shape: number[] = [];
  let i = 0;
  while (i < raw.length) {
    if (raw[i] === "\n" || raw[i] === "\r") { i++; continue; }
    let cells = 0;
    while (true) {
      cells++;
      if (raw[i] === '"') {
        i++;
        while (i < raw.length && (raw[i] !== '"' || raw[i + 1] === '"')) i += raw[i] === '"' ? 2 : 1;
        i++;
      }
      while (i < raw.length && raw[i] !== delimiter && raw[i] !== "\n" && raw[i] !== "\r") i++;
      if (raw[i] !== delimiter) break;
      i++;
      if (i >= raw.length) { cells++; break; }
    }
    shape.push(cells);
  }
  return shape;
}

function transformJsonLines(raw: string, transform: (value: string) => string): string {
  const lines = raw.split("\n");
  if (lines.length > FILE_LIMITS.lines) throw new RangeError("Line budget exceeded.");
  return lines.map(line => {
    const carriage = line.endsWith("\r");
    const body = carriage ? line.slice(0, -1) : line;
    return body.trim() === "" ? line : transformSerializedJson(body, transform) + (carriage ? "\r" : "");
  }).join("\n");
}

/** `fallback` is true when the extension promised a structure (CSV, TSV, JSON, JSON Lines) that the content did not have. */
export interface MaskedFile { masked: string; map: Map<string, string>; counts: ReturnType<typeof maskWith>["counts"]; format: FileFormat; fallback: boolean }

/**
 * Structure-aware masking by file extension. A file that does not parse in its declared format is masked
 * as plain text and reported as "text": masking is never skipped, only the structure promise is dropped.
 */
export function maskFileText(text: string, extension: string, terms?: readonly string[], context?: MaskContext): MaskedFile {
  const format = formatOf(extension);
  if (format !== "text") {
    try {
      if (format === "json") return { ...maskWith(transform => transformSerializedJson(text, transform), terms, context), format, fallback: false };
      if (format === "jsonl") return { ...maskWith(transform => transformJsonLines(text, transform), terms, context), format, fallback: false };
      const delimiter = format === "tsv" ? "\t" : csvDelimiter(text);
      const result = maskWith(transform => transformCsv(text, delimiter, transform), terms, context);
      const before = csvShape(text, delimiter), after = csvShape(result.masked, delimiter);
      if (before.length !== after.length || before.some((cells, row) => cells !== after[row])) { result.map.clear(); throw new FileError("Table structure check failed."); }
      return { ...result, format, fallback: false };
    } catch (error) {
      if (error instanceof FileError) throw error;
      // Not valid for the declared format (or over a structural budget): fall through to plain text.
    }
  }
  try { return { ...maskWith(transform => transform(text), terms, context), format: "text", fallback: format !== "text" }; }
  catch (error) {
    if (error instanceof RangeError && error.message === "Placeholder limit exceeded.") throw new FileError("File has more than 10,000 distinct detected values.");
    throw error;
  }
}
