import { existsSync, lstatSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, resolve } from "node:path";
import { git, rejectSymlinks } from "./scan";

export interface HookResult { status: "preview" | "written" | "unchanged" }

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
  if (existsSync(path)) {
    if (!lstatSync(path).isFile() || lstatSync(path).size > 16_384 || readFileSync(path, "utf8") !== content) {
      throw new Error("Existing hook preserved; manual integration required.");
    }
    if ((lstatSync(path).mode & 0o111) === 0 && process.platform !== "win32") throw new Error("Existing hook is not executable.");
    return { status: "unchanged" };
  }
  if (!write) return { status: "preview" };
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  rejectSymlinks(path);
  writeFileSync(path, content, { flag: "wx", mode: 0o700 });
  return { status: "written" };
}