import { closeSync, constants, fstatSync, lstatSync, mkdirSync, openSync, readSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, resolve } from "node:path";
import { git, rejectSymlinks } from "./scan";

export interface HookResult { status: "preview" | "written" | "unchanged" }

/** Read and validate the same opened object; never re-open a checked pathname. */
export function existingHook(path: string, content: string): boolean {
  let fd: number;
  try {
    fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return false;
    throw error;
  }
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.size > 16_384) {
      throw new Error("Existing hook preserved; manual integration required.");
    }
    // Bound the actual read too: the file can grow after fstat.
    const data = Buffer.alloc(16_385);
    let bytes = 0;
    while (bytes < data.length) {
      const count = readSync(fd, data, bytes, data.length - bytes, null);
      if (count === 0) break;
      bytes += count;
    }
    if (bytes > 16_384 || data.subarray(0, bytes).toString("utf8") !== content) {
      throw new Error("Existing hook preserved; manual integration required.");
    }
    if ((stat.mode & 0o111) === 0 && process.platform !== "win32") throw new Error("Existing hook is not executable.");
    return true;
  } finally { closeSync(fd); }
}

/** Exclusive creation and descriptor-based writing preserve an existing destination. */
export function createHook(path: string, content: string): void {
  const fd = openSync(path, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | (constants.O_NOFOLLOW ?? 0), 0o700);
  try { writeFileSync(fd, content); } finally { closeSync(fd); }
}

function quote(value: string): string {
  if (/[\r\n\0]/.test(value)) throw new Error("Unsupported executable path.");
  return "'" + value.replace(/'/g, "'\\''") + "'";
}

/** Local executable only: commit-time package downloads would violate the intended boundary. */
export function hookSource(node: string, cli: string): string {
  if (!isAbsolute(node) || !isAbsolute(cli)) throw new Error("Absolute local executable paths required.");
  return `#!/bin/sh\n# PromptAudit local pre-commit v1; supported patterns only.\nexec ${quote(node)} ${quote(cli)} scan --staged\n`;
}

export function installHook(cwd: string, node: string, cli: string, write = false): HookResult {
  // Existing hooksPath may belong to another tool. Refuse rather than changing it.
  const config = git(["config", "--null", "--list"], cwd).toString("utf8");
  if (config.split("\0").some(line => line.split("\n", 1)[0]?.toLowerCase() === "core.hookspath")) {
    throw new Error("Custom core.hooksPath exists; hook not changed.");
  }
  git(["rev-parse", "--show-toplevel"], cwd); // Refuse bare repositories and non-repositories.
  const path = resolve(cwd, git(["rev-parse", "--git-path", "hooks/pre-commit"], cwd).toString("utf8").trimEnd());
  const content = hookSource(node, cli);
  rejectSymlinks(path);
  for (const executable of [node, cli]) {
    rejectSymlinks(executable);
    if (!lstatSync(executable).isFile()) throw new Error("Local executable missing.");
  }
  if (existingHook(path, content)) {
    return { status: "unchanged" };
  }
  if (!write) return { status: "preview" };
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  rejectSymlinks(path);
  createHook(path, content);
  return { status: "written" };
}
