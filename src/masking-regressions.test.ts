import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { maskInput } from "./masking";
import { unshield } from "./shield/index";

test("MCP text masking reserves tokens and restores Unicode emails and cards", () => {
  const input = "[EMAIL_1] élève@example.invalid Position 5 4242 4242 4242 4242 6";
  for (const terms of [undefined, []]) {
    const result = maskInput(input, false, terms);
    expect(result.masked).toBe("[EMAIL_1] [EMAIL_2] Position 5 [CREDIT_CARD_1] 6");
    expect(unshield(result.masked, result.map)).toBe(input);
  }
});

test("MCP JSON keeps existing tokens and numeric fields unchanged", () => {
  const input = '{"literal":"[EMAIL_1]","email":"élève@example.invalid","note":"5 4242 4242 4242 4242 6","amount":5}';
  const result = maskInput(input, true);
  expect(result.masked).toBe('{"literal":"[EMAIL_1]","email":"[EMAIL_2]","note":"5 [CREDIT_CARD_1] 6","amount":5}');
  expect(unshield(result.masked, result.map)).toBe(input);
});

test("actual CLI scan reports Unicode emails and cards beside numbers as matches", () => {
  for (const input of ["élève@example.invalid", "5 4242 4242 4242 4242", "4242 4242 4242 4242 5"]) {
    const result = spawnSync("bun", [new URL("./cli.ts", import.meta.url).pathname, "scan"], {
      cwd: process.cwd(), input, encoding: "utf8", timeout: 10_000,
    });
    expect(result.status).toBe(1);
    expect(result.stdout).not.toContain(input);
  }
});