import { afterAll, expect, test } from "bun:test";
import { chmodSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHook, existingHook } from "./hook";

const folder = realpathSync(mkdtempSync(join(tmpdir(), "pa-hook-descriptor-")));
afterAll(() => rmSync(folder, { recursive: true, force: true }));

test("exclusive hook creation preserves existing bytes", () => {
  const path = join(folder, "exclusive");
  createHook(path, "original");
  expect(() => createHook(path, "replacement")).toThrow();
  expect(readFileSync(path, "utf8")).toBe("original");
  expect(existingHook(path, "original")).toBe(true);
  expect(() => existingHook(path, "replacement")).toThrow();
});

test("hook descriptors reject symlinks and oversized files", () => {
  const target = join(folder, "target");
  const link = join(folder, "link");
  createHook(target, "original");
  symlinkSync(target, link);
  expect(() => createHook(link, "replacement")).toThrow();
  if (process.platform !== "win32") expect(() => existingHook(link, "original")).toThrow();
  expect(readFileSync(target, "utf8")).toBe("original");
  writeFileSync(target, "x".repeat(16_385));
  expect(() => existingHook(target, "x".repeat(16_385))).toThrow();
  expect(existingHook(join(folder, "missing"), "original")).toBe(false);
});

test("hook descriptors reject directories and non-executable hooks", () => {
  expect(() => existingHook(folder, "original")).toThrow();
  const path = join(folder, "mode");
  createHook(path, "original");
  chmodSync(path, 0o600);
  if (process.platform !== "win32") expect(() => existingHook(path, "original")).toThrow();
});
