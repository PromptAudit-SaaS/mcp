import { describe, expect, test } from "bun:test";
import { shield, unshield, withShield, shieldMessages, shieldJson } from "./index";

describe("placeholder reservation", () => {
  for (const options of [undefined, {}]) {
    test(`preserves literal tokens and unique counts (${options ? "options" : "default"})`, () => {
      const input = "Text [EMAIL_1] [EMAIL_2] and fixture@example.invalid twice fixture@example.invalid";
      const result = shield(input, options);
      expect(result.masked).toBe("Text [EMAIL_1] [EMAIL_2] and [EMAIL_3] twice [EMAIL_3]");
      expect(result.counts.EMAIL).toBe(1);
      expect(unshield(result.masked, result.map)).toBe(input);
    });
  }
  test("reserves tokens in messages and JSON keys", () => {
    const messages = shieldMessages([{ role: "user", content: "[EMAIL_1]" }, { role: "user", content: "fixture@example.invalid" }]);
    expect(messages.messages[1]?.content).toBe("[EMAIL_2]");
    expect(messages.restore("[EMAIL_1] [EMAIL_2]")).toBe("[EMAIL_1] fixture@example.invalid");
    messages.clear();
    const raw = '{"[EMAIL_1]":"fixture@example.invalid","literal":"[EMAIL_2]"}';
    const json = shieldJson(raw);
    expect(json.json).toBe('{"[EMAIL_1]":"[EMAIL_3]","literal":"[EMAIL_2]"}');
    expect(json.restore(json.json)).toBe(raw);
    json.clear();
  });
  test("withShield preserves existing placeholders", async () => {
    const input = "[EMAIL_1] fixture@example.invalid";
    expect(await withShield(input, async masked => { expect(masked).toBe("[EMAIL_1] [EMAIL_2]"); return masked; })).toBe(input);
  });
});

describe("cards beside list numbers", () => {
  for (const options of [undefined, {}]) {
    for (const [input, expected] of [
      ["Position 5 4242 4242 4242 4242", "Position 5 [CREDIT_CARD_1]"],
      ["4242 4242 4242 4242 5", "[CREDIT_CARD_1] 5"],
      ["Position 5: 4242 4242 4242 4242", "Position 5: [CREDIT_CARD_1]"],
      ["5 4242 4242 4242 4242 6", "5 [CREDIT_CARD_1] 6"],
      ["5 4242-4242-4242-4242 6", "5 [CREDIT_CARD_1] 6"],
      ["5 4242424242424242 6", "5 [CREDIT_CARD_1] 6"],
    ] as const) {
      test(`${input} (${options ? "options" : "default"})`, () => {
        if (input === undefined) throw new Error("Missing fixture");
        const result = shield(input, options);
        expect(result.masked).toBe(expected);
        expect(result.counts.CREDIT_CARD).toBe(1);
        expect(unshield(result.masked, result.map)).toBe(input);
      });
    }
  }
  test("does not mask invalid cards, contiguous larger numbers or ordinary amounts", () => {
    for (const input of ["5 4242 4242 4242 4243", "54242424242424242", "42424242424242425", "CHF 1250.00 order 12345678"]) {
      expect(shield(input).masked).toBe(input);
    }
  });
  test("custom detectors keep their own match and validation semantics", () => {
    const input = "Position 5 4242 4242 4242 4242";
    const detector = { category: "CREDIT_CARD" as const, pattern: /4242/g, validate: () => false };
    expect(shield(input, [detector]).masked).toBe(input);
    expect(shield(input, { detectors: [detector] }).masked).toBe(input);
  });
  test("session paths and JSON keep adjacent numbers unchanged", () => {
    const input = "5 4242 4242 4242 4242 6";
    const messages = shieldMessages([{role:"user",content:input}]);
    expect(messages.messages[0]?.content).toBe("5 [CREDIT_CARD_1] 6");
    messages.clear();
    const raw = JSON.stringify({note:input,amount:5});
    const json = shieldJson(raw);
    expect(json.json).toBe('{"note":"5 [CREDIT_CARD_1] 6","amount":5}');
    expect(json.restore(json.json)).toBe(raw);
    json.clear();
  });
});

describe("Unicode emails", () => {
  for (const email of ["jürg.müller@example.ch", "äöü@example.invalid", "élève@example.invalid", "a\u0308o\u0308u\u0308@example.invalid", "e\u0301le\u0300ve@example.invalid", "δοκιμή@example.invalid", "fixture@büro.example", "fixture+tag@example.invalid"]) {
    for (const options of [undefined, {}]) {
      test(`${email} (${options ? "options" : "default"})`, () => {
        const input = `Mail: ${email}.`;
        const result = shield(input, options);
        expect(result.masked).toBe("Mail: [EMAIL_1].");
        expect(result.map.get("[EMAIL_1]")).toBe(email);
        expect(unshield(result.masked, result.map)).toBe(input);
      });
    }
  }
  test("Unicode emails work through messages and JSON without normalising originals", () => {
    const email = "e\u0301le\u0300ve@example.invalid";
    const messages = shieldMessages([{role:"user",content:email}]);
    expect(messages.messages[0]?.content).toBe("[EMAIL_1]");
    expect(messages.restore("[EMAIL_1]")).toBe(email);
    messages.clear();
    const raw = JSON.stringify({email});
    const json = shieldJson(raw);
    expect(json.json).toBe('{"email":"[EMAIL_1]"}');
    expect(json.restore(json.json)).toBe(raw);
    json.clear();
  });
  test("plain words and incomplete emails stay unchanged", () => {
    for (const input of ["äöü é 中文", "fixture@", "@example.invalid", "fixture@example", "1234 CHF"]) expect(shield(input).masked).toBe(input);
  });
});
