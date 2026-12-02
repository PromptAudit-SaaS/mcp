import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, mkdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { hookSource } from "./hook";
import { SCAN_LIMITS, stagedHashes } from "./scan";

const folder = realpathSync(mkdtempSync(join(tmpdir(), "pa-local-checks-")));
const bundle = join(folder, "local cli's.mjs");
const env = { ...process.env, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null", GIT_AUTHOR_NAME: "Fixture", GIT_COMMITTER_NAME: "Fixture", GIT_AUTHOR_EMAIL: "fixture@example.invalid", GIT_COMMITTER_EMAIL: "fixture@example.invalid" };
const probe = spawnSync("git", ["init", "--quiet", join(folder, "capability-probe")], { env, encoding: "utf8", timeout: 10_000 });
const sandboxRefusal = probe.status !== 0 && probe.stderr.includes("'git init' is not allowed");
if (probe.status !== 0 && (!sandboxRefusal || process.env["REQUIRE_GIT_FIXTURES"] === "1")) {
  throw new Error("Git fixture creation unavailable; integration checks cannot run.");
}
if (sandboxRefusal) console.warn("Git integration checks SKIPPED: sandbox prohibits temporary repositories. CI requires them.");
const gitDescribe = sandboxRefusal ? describe.skip : describe;
beforeAll(() => {
  const build = spawnSync("bun", ["build", fileURLToPath(new URL("./cli.ts", import.meta.url)), "--outfile", bundle, "--target", "node", "--format", "esm"], { encoding: "utf8" });
  if (build.status !== 0) throw new Error("Fixture bundle failed.");
});
afterAll(() => rmSync(folder, { recursive: true, force: true }));
function run(args: string[], cwd = folder, input: string | Buffer = "") {
  return spawnSync("node", [bundle, ...args], { cwd, input, env, encoding: "utf8", timeout: 15_000 });
}
function command(cwd: string, args: string[]) {
  return spawnSync("git", args, { cwd, env, encoding: "utf8", timeout: 15_000 });
}
function git(cwd: string, args: string[]): string {
  const result = command(cwd, args);
  if (result.status !== 0) throw new Error("Fixture Git operation failed.");
  return result.stdout;
}
function repo(): string {
  const cwd = mkdtempSync(join(folder, "repo-"));
  git(cwd, ["init", "--quiet"]);
  return cwd;
}

describe("bounded local scanner", () => {
  test("index parser preserves unusual names and accepts SHA-1 and SHA-256 blobs", () => {
    const first = "a".repeat(40);
    const second = "b".repeat(64);
    expect(stagedHashes(["with\ttab\n.txt", "-option.txt"], `100644 ${first} 0\twith\ttab\n.txt\0` + `100755 ${second} 0\t-option.txt\0`)).toEqual([first, second]);
  });
  test("index parser refuses linked, submodule, unmerged or missing entries", () => {
    for (const mode of ["120000", "160000", "100644"]) {
      const stage = mode === "100644" ? "2" : "0";
      expect(() => stagedHashes(["file"], `${mode} ${"a".repeat(40)} ${stage}\tfile\0`)).toThrow();
    }
    expect(() => stagedHashes(["file"], "")).toThrow();
    expect(() => stagedHashes(["file", "file"], "")).toThrow();
  });
  test("hook scripts reject relative paths and shell control characters", () => {
    expect(() => hookSource("/usr/bin/node\nmalicious", "/local/cli.mjs")).toThrow();
    expect(() => hookSource("node", "/local/cli.mjs")).toThrow();
    const script = hookSource("/local/node", "/local/cli's.mjs");
    expect(script).toContain("'/local/cli'\\''s.mjs'");
    expect(script).toContain("scan --staged");
  });
  test("stdin preserves 0/1/2 and never echoes matches", () => {
    expect(run(["scan"], folder, "ordinary text").status).toBe(0);
    const result = run(["scan"], folder, "DB_PASSWORD=fictional-only-secret");
    expect(result.status).toBe(1);
    expect(JSON.parse(result.stdout)).toEqual({ clean: false, counts: { SECRET: 1 } });
    expect(result.stdout + result.stderr).not.toContain("fictional-only-secret");
    expect(run(["scan"], folder, Buffer.from([0xff])).status).toBe(2);
  });
  test("directory inspection includes dotfiles and skips .git and node_modules", () => {
    const cwd = mkdtempSync(join(folder, "directory-"));
    writeFileSync(join(cwd, ".env"), "DB_PASSWORD=fictional-only-secret");
    for (const ignored of [".git", "node_modules"]) {
      mkdirSync(join(cwd, ignored));
      writeFileSync(join(cwd, ignored, "binary"), Buffer.from([0]));
    }
    const result = run(["scan", cwd]);
    expect(result.status).toBe(1);
    expect(JSON.parse(result.stdout)).toEqual({ clean: false, counts: { SECRET: 1 }, files: 1 });
    expect(readFileSync(join(cwd, ".env"), "utf8")).toBe("DB_PASSWORD=fictional-only-secret");
  });
  test("symlinks are rejected, including linked parent directories", () => {
    const cwd = mkdtempSync(join(folder, "links-"));
    writeFileSync(join(cwd, "original"), "ordinary text");
    symlinkSync(join(cwd, "original"), join(cwd, "linked"));
    symlinkSync(cwd, join(folder, "directory-link"));
    expect(run(["scan", join(cwd, "linked")]).status).toBe(2);
    expect(run(["scan", join(folder, "directory-link", "original")]).status).toBe(2);
    expect(run(["scan", cwd]).status).toBe(2);
  });
  test("binary or oversized input returns 2 without a partial clean report", () => {
    const cwd = mkdtempSync(join(folder, "binary-"));
    writeFileSync(join(cwd, "a.txt"), "ordinary text");
    writeFileSync(join(cwd, "b.bin"), Buffer.from([0, 1]));
    const result = run(["scan", cwd]);
    expect(result.status).toBe(2);
    expect(result.stdout).toBe("");
    expect(run(["scan"], folder, "x".repeat(SCAN_LIMITS.characters + 1)).status).toBe(2);
  });
  test("file count is bounded and unknown options fail", () => {
    const cwd = mkdtempSync(join(folder, "many-"));
    for (let i = 0; i <= SCAN_LIMITS.files; i++) writeFileSync(join(cwd, `${i}.txt`), "ordinary text");
    expect(run(["scan", cwd]).status).toBe(2);
    expect(run(["scan", "--unknown"]).status).toBe(2);
    expect(run(["scan", "--staged", "extra"]).status).toBe(2);
  });
  test("total-byte and depth budgets refuse incomplete scans", () => {
    const total = mkdtempSync(join(folder, "total-"));
    for (let i = 0; i < 9; i++) writeFileSync(join(total, `${i}.txt`), "x".repeat(1_000_000));
    const result = run(["scan", total]);
    expect(result.status).toBe(2);
    expect(result.stdout).toBe("");
    const deep = mkdtempSync(join(folder, "deep-"));
    mkdirSync(join(deep, ...Array.from({ length: SCAN_LIMITS.depth + 1 }, () => "nested")), { recursive: true });
    expect(run(["scan", deep]).status).toBe(2);
    expect(run(["mask", deep]).status).toBe(2);
  });
});

gitDescribe("real staged-index checks", () => {
  test("first commit reads staged data, not cleaned working-tree copies", () => {
    const cwd = repo();
    const file = join(cwd, "config.txt");
    writeFileSync(file, "DB_PASSWORD=fictional-only-secret");
    git(cwd, ["add", "--", "config.txt"]);
    writeFileSync(file, "ordinary text");
    const result = run(["scan", "--staged"], cwd);
    expect(result.status).toBe(1);
    expect(JSON.parse(result.stdout)).toEqual({ clean: false, counts: { SECRET: 1 }, files: 1 });
    expect(result.stdout + result.stderr).not.toContain("fictional-only-secret");
    expect(git(cwd, ["show", ":config.txt"])).toBe("DB_PASSWORD=fictional-only-secret");
  });
  test("a staged change between regular file and link is selected and refused in both directions", () => {
    const cwd = repo();
    writeFileSync(join(cwd, "target.txt"), "ordinary text");
    writeFileSync(join(cwd, "switch"), "ordinary text");
    git(cwd, ["add", "--", "target.txt", "switch"]);
    git(cwd, ["commit", "--quiet", "-m", "Fictional fixture"]);
    rmSync(join(cwd, "switch"));
    symlinkSync("target.txt", join(cwd, "switch"));
    git(cwd, ["add", "--", "switch"]);
    expect(git(cwd, ["diff", "--cached", "--name-status"])).toContain("T\tswitch");
    expect(run(["scan", "--staged"], cwd).status).toBe(2);
    git(cwd, ["commit", "--quiet", "--no-verify", "-m", "Fictional link"]);
    rmSync(join(cwd, "switch"));
    writeFileSync(join(cwd, "switch"), "DB_PASSWORD=fictional-only-secret");
    git(cwd, ["add", "--", "switch"]);
    expect(git(cwd, ["diff", "--cached", "--name-status"])).toContain("T\tswitch");
    const result = run(["scan", "--staged"], cwd);
    expect(result.status).toBe(1);
    expect(JSON.parse(result.stdout)).toEqual({ clean: false, counts: { SECRET: 1 }, files: 1 });
  });
  test("unstaged secrets are outside staged scope", () => {
    const cwd = repo();
    writeFileSync(join(cwd, "config.txt"), "ordinary text");
    git(cwd, ["add", "--", "config.txt"]);
    writeFileSync(join(cwd, "config.txt"), "DB_PASSWORD=fictional-only-secret");
    expect(run(["scan", "--staged"], cwd).status).toBe(0);
  });
  test("deletions and an empty index do not scan removed content", () => {
    const cwd = repo();
    expect(JSON.parse(run(["scan", "--staged"], cwd).stdout)).toEqual({ clean: true, counts: {}, files: 0 });
    writeFileSync(join(cwd, "removed.txt"), "DB_PASSWORD=fictional-only-secret");
    git(cwd, ["add", "--", "removed.txt"]);
    git(cwd, ["commit", "--quiet", "-m", "Fictional fixture"]);
    git(cwd, ["rm", "--quiet", "--", "removed.txt"]);
    expect(run(["scan", "--staged"], cwd).status).toBe(0);
  });
  test("spaces, tabs, newlines and leading dashes remain safe Git path data", () => {
    const cwd = repo();
    for (const name of ["with space.txt", "with\ttab.txt", "with\nnewline.txt", "-option.txt"]) {
      writeFileSync(join(cwd, name), "jane@example.com");
      git(cwd, ["add", "--", name]);
    }
    const result = run(["scan", "--staged"], cwd);
    expect(result.status).toBe(1);
    expect(JSON.parse(result.stdout)).toEqual({ clean: false, counts: { EMAIL: 4 }, files: 4 });
  });
  test("binary and symlink staged entries fail closed", () => {
    const binary = repo();
    writeFileSync(join(binary, "file.bin"), Buffer.from([0, 1]));
    git(binary, ["add", "--", "file.bin"]);
    expect(run(["scan", "--staged"], binary).status).toBe(2);
    const linked = repo();
    symlinkSync("missing", join(linked, "link"));
    git(linked, ["add", "--", "link"]);
    expect(run(["scan", "--staged"], linked).status).toBe(2);
  });
  test("linked worktree and nested invocation inspect the correct index", () => {
    const cwd = repo();
    git(cwd, ["commit", "--allow-empty", "--quiet", "-m", "Fixture base"]);
    const worktree = join(folder, "linked worktree");
    git(cwd, ["worktree", "add", "--quiet", "-b", "fixture-branch", worktree]);
    mkdirSync(join(worktree, "nested"));
    writeFileSync(join(worktree, "nested", "config.txt"), "DB_PASSWORD=fictional-only-secret");
    git(worktree, ["add", "--", "nested/config.txt"]);
    expect(run(["scan", "--staged"], join(worktree, "nested")).status).toBe(1);
    expect(run(["scan", "--staged"], cwd).status).toBe(0);
  });
});

gitDescribe("local pre-commit installation", () => {
  test("preview writes nothing; explicit install is idempotent", () => {
    const cwd = repo();
    const path = join(cwd, ".git", "hooks", "pre-commit");
    expect(JSON.parse(run(["hook", "install"], cwd).stdout)).toEqual({ status: "preview" });
    expect(existsSync(path)).toBe(false);
    expect(run(["hook", "install", "--dry-run"], cwd).status).toBe(0);
    expect(existsSync(path)).toBe(false);
    expect(JSON.parse(run(["hook", "install", "--write"], cwd).stdout)).toEqual({ status: "written" });
    expect(JSON.parse(run(["hook", "install", "--write"], cwd).stdout)).toEqual({ status: "unchanged" });
    expect(readFileSync(path, "utf8")).toContain("scan --staged");
    expect(readFileSync(path, "utf8")).not.toContain("npx");
  });
  test("existing hooks are neither replaced nor executed during installation", () => {
    const cwd = repo();
    const path = join(cwd, ".git", "hooks", "pre-commit");
    const content = "#!/bin/sh\ntouch unexpected-execution\n";
    writeFileSync(path, content, { mode: 0o700 });
    expect(run(["hook", "install", "--write"], cwd).status).toBe(2);
    expect(readFileSync(path, "utf8")).toBe(content);
    expect(existsSync(join(cwd, "unexpected-execution"))).toBe(false);
  });
  test("custom hooksPath and linked hook destinations are preserved", () => {
    const custom = repo();
    git(custom, ["config", "core.hooksPath", "custom-hooks"]);
    expect(run(["hook", "install", "--write"], custom).status).toBe(2);
    expect(existsSync(join(custom, "custom-hooks"))).toBe(false);
    const cwd = repo();
    const target = join(folder, "external-hook");
    writeFileSync(target, "original");
    symlinkSync(target, join(cwd, ".git", "hooks", "pre-commit"));
    expect(run(["hook", "install", "--write"], cwd).status).toBe(2);
    expect(readFileSync(target, "utf8")).toBe("original");
  });
  test("actual commit is refused for a match, accepted after staged replacement", () => {
    const cwd = repo();
    expect(run(["hook", "install", "--write"], cwd).status).toBe(0);
    writeFileSync(join(cwd, "config.txt"), "DB_PASSWORD=fictional-only-secret");
    git(cwd, ["add", "--", "config.txt"]);
    const blocked = command(cwd, ["commit", "--quiet", "-m", "Must be refused"]);
    expect(blocked.status).not.toBe(0);
    expect(blocked.stdout + blocked.stderr).not.toContain("fictional-only-secret");
    expect(command(cwd, ["rev-parse", "--verify", "HEAD"]).status).not.toBe(0);
    writeFileSync(join(cwd, "config.txt"), "ordinary text");
    git(cwd, ["add", "--", "config.txt"]);
    expect(command(cwd, ["commit", "--quiet", "-m", "Accepted fixture"]).status).toBe(0);
    expect(git(cwd, ["show", "HEAD:config.txt"])).toBe("ordinary text");
  });
  test("processing error also prevents a real commit", () => {
    const cwd = repo();
    expect(run(["hook", "install", "--write"], cwd).status).toBe(0);
    writeFileSync(join(cwd, "binary.bin"), Buffer.from([0, 1]));
    git(cwd, ["add", "--", "binary.bin"]);
    expect(command(cwd, ["commit", "--quiet", "-m", "Incomplete check"]).status).not.toBe(0);
    expect(command(cwd, ["rev-parse", "--verify", "HEAD"]).status).not.toBe(0);
  });
  test("invalid options and shell control characters are refused", () => {
    const cwd = repo();
    expect(run(["hook", "install", "--write", "--dry-run"], cwd).status).toBe(2);
    expect(run(["hook", "unknown"], cwd).status).toBe(2);
    expect(() => hookSource("/usr/bin/node\nmalicious", "/local/cli.mjs")).toThrow();
    expect(() => hookSource("node", "/local/cli.mjs")).toThrow();
  });
  test("missing local runtime blocks rather than downloading a replacement", () => {
    const cwd = repo();
    const path = join(cwd, ".git", "hooks", "pre-commit");
    writeFileSync(path, hookSource(join(folder, "missing-node"), bundle), { mode: 0o700 });
    chmodSync(path, 0o700);
    git(cwd, ["add", "--all"]);
    expect(command(cwd, ["commit", "--allow-empty", "--quiet", "-m", "No runtime"]).status).not.toBe(0);
  });
});