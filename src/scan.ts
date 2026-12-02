import { closeSync, constants, fstatSync, lstatSync, openSync, readSync, opendirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, join, parse, resolve } from "node:path";
import { shield, type Category } from "./shield/index";

export const SCAN_LIMITS = { files: 128, entries: 4096, depth: 16, bytes: 4_000_000, characters: 1_000_000, totalBytes: 8_000_000 } as const;
export interface ScanReport { clean: boolean; counts: Partial<Record<Category, number>>; files: number }

/** No shell, external diff driver, text conversion or matched-value output. */
export function git(args: readonly string[], cwd: string, maxBuffer = SCAN_LIMITS.bytes): Buffer {
  const result = spawnSync("git", ["--no-pager", ...args], {
    cwd, encoding: "buffer", timeout: 10_000, maxBuffer,
    env: { ...process.env, GIT_TERMINAL_PROMPT: "0", GIT_OPTIONAL_LOCKS: "0" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  if (result.error || result.status !== 0) throw new Error("Local Git operation failed.");
  return result.stdout;
}

export function rejectSymlinks(path: string): void {
  let current = resolve(path);
  while (true) {
    try {
      if (lstatSync(current).isSymbolicLink()) throw new Error("Symbolic links are not inspected or modified.");
    } catch (error) {
      if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) throw error;
    }
    if (current === parse(current).root) return;
    current = dirname(current);
  }
}

export function decodeText(data: Buffer): string {
  if (data.length > SCAN_LIMITS.bytes || data.includes(0)) throw new Error("Unsupported or excessive input.");
  const text = new TextDecoder("utf-8", { fatal: true }).decode(data);
  if (text.length > SCAN_LIMITS.characters) throw new Error("Character limit exceeded.");
  return text;
}

export function readText(file?: string): { text: string; bytes: number } {
  if (file !== undefined) {
    rejectSymlinks(file);
    const stat = lstatSync(file);
    if (!stat.isFile() || stat.size > SCAN_LIMITS.bytes) throw new Error("Input is not a bounded regular file.");
  }
  const fd = file === undefined ? 0 : openSync(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  const chunks: Buffer[] = [];
  let bytes = 0;
  try {
    if (file !== undefined && !fstatSync(fd).isFile()) throw new Error("Input is not a regular file.");
    while (true) {
      const chunk = Buffer.alloc(16_384);
      const size = readSync(fd, chunk, 0, chunk.length, null);
      if (size === 0) break;
      bytes += size;
      if (bytes > SCAN_LIMITS.bytes) throw new Error("Input limit exceeded.");
      chunks.push(chunk.subarray(0, size));
    }
    return { text: decodeText(Buffer.concat(chunks)), bytes };
  } finally { if (file !== undefined) closeSync(fd); }
}

function collector() {
  const counts: ScanReport["counts"] = {};
  let bytes = 0;
  let files = 0;
  return {
    add(source: string, size: number) {
      bytes += size;
      files++;
      if (bytes > SCAN_LIMITS.totalBytes || files > SCAN_LIMITS.files) throw new Error("Scan budget exceeded.");
      const result = shield(source);
      try {
        for (const category of Object.keys(result.counts) as Category[]) {
          counts[category] = (counts[category] ?? 0) + (result.counts[category] ?? 0);
        }
      } finally { result.map.clear(); }
    },
    report(): ScanReport { return { clean: Object.keys(counts).length === 0, counts, files }; },
  };
}

/** Explicit directory only. Skip repository metadata and dependencies, never follow links. */
export function scanPath(path: string): ScanReport {
  rejectSymlinks(path);
  const scan = collector();
  let entries = 0;
  let enumerated = 0;
  function visit(current: string, depth: number): void {
    if (++entries > SCAN_LIMITS.entries || depth > SCAN_LIMITS.depth) throw new Error("Traversal budget exceeded.");
    const stat = lstatSync(current);
    if (stat.isSymbolicLink()) throw new Error("Symbolic link found; scan incomplete.");
    if (stat.isDirectory()) {
      const names: string[] = [];
      const directory = opendirSync(current);
      try {
        let child = directory.readSync();
        while (child) {
          if (++enumerated > SCAN_LIMITS.entries) throw new Error("Enumeration budget exceeded.");
          if (child.name !== ".git" && child.name !== "node_modules") names.push(child.name);
          child = directory.readSync();
        }
      } finally { directory.closeSync(); }
      for (const name of names.sort()) {
        visit(join(current, name), depth + 1);
      }
    } else if (stat.isFile()) {
      if (stat.size > SCAN_LIMITS.bytes) throw new Error("Input limit exceeded.");
      const input = readText(current);
      scan.add(input.text, input.bytes);
    } else throw new Error("Unsupported file type; scan incomplete.");
  }
  visit(resolve(path), 0);
  return scan.report();
}

/** Parse NUL-framed Git paths without shell quoting or original-value disclosure. */
export function stagedHashes(paths: readonly string[], index: string): string[] {
  if (paths.length > SCAN_LIMITS.files) throw new Error("File budget exceeded.");
  const selected = new Set(paths);
  if (selected.size !== paths.length) throw new Error("Ambiguous staged paths.");
  const hashes: string[] = [];
  for (const entry of index.split("\0")) {
    const tab = entry.indexOf("\t");
    if (tab < 0 || !selected.has(entry.slice(tab + 1))) continue;
    const match = /^(100644|100755) ([a-f0-9]{40}|[a-f0-9]{64}) 0$/.exec(entry.slice(0, tab));
    const hash = match?.[2];
    if (!hash) throw new Error("Unsupported staged entry.");
    hashes.push(hash);
  }
  if (hashes.length !== paths.length) throw new Error("Incomplete staged scan.");
  return hashes;
}

export function scanStaged(cwd: string): ScanReport {
  const root = git(["rev-parse", "--show-toplevel"], cwd).toString("utf8").trimEnd();
  if (!root) throw new Error("No repository root.");
  if (git(["ls-files", "--unmerged", "-z"], root).length > 0) throw new Error("Unmerged index.");
  const indexBytes = git(["ls-files", "--stage", "-z"], root);
  const changed = git(["diff", "--cached", "--no-ext-diff", "--no-textconv", "--name-only", "--diff-filter=ACMRT", "-z", "--"], root);
  const decoder = new TextDecoder("utf-8", { fatal: true });
  const paths = decoder.decode(changed).split("\0").filter(Boolean);
  const hashes = stagedHashes(paths, decoder.decode(indexBytes));
  const scan = collector();
  for (const hash of hashes) {
    const data = git(["cat-file", "blob", hash], root);
    scan.add(decodeText(data), data.length);
  }
  if (!indexBytes.equals(git(["ls-files", "--stage", "-z"], root))) throw new Error("Index changed during inspection.");
  return scan.report();
}