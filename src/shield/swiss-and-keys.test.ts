import { describe, expect, test } from "bun:test";
import { isValidAhv, shield, unshield } from "./index";
import { createMaskSession } from "./session";

// All values are fictional. Key fixtures are assembled at run time so no key-shaped literal sits in the source.
const google = "AI" + "za" + "B".repeat(35);
const hugging = "hf" + "_" + "a1B2".repeat(9);
const gitlab = "glpat" + "-" + "x9".repeat(10);
const npmToken = "npm" + "_" + "Ab3".repeat(12);

describe("Swiss AHV number", () => {
  test("valid check digit is masked in dotted and compact form, in both masking paths", () => {
    expect(isValidAhv("756.6523.5720.40")).toBe(true);
    for (const options of [undefined, {}]) {
      const result = options === undefined ? shield("AHV 756.6523.5720.40 und 7566523572040.") : shield("AHV 756.6523.5720.40 und 7566523572040.", options);
      expect(result.masked).toBe("AHV [AHV_1] und [AHV_2].");
      expect(result.counts).toEqual({ AHV: 2 });
      expect(unshield(result.masked, result.map)).toBe("AHV 756.6523.5720.40 und 7566523572040.");
    }
  });
  test("wrong check digit, other prefixes and longer numbers stay untouched", () => {
    for (const text of [
      "756.6523.5720.41",              // wrong check digit
      "123.6523.5720.40",              // not an AHV prefix
      "Bestellung 7566523572041",      // 13 digits, wrong check digit
      "Artikel 75665235720401",        // 14 digits
      "Version 1.756.6523.5720.40",    // part of a longer dotted number
      "756.6523.5720.40.1",
      "Total 756.65 CHF",
    ]) expect(shield(text).masked).toBe(text);
  });
  test("a Swiss IBAN is still one IBAN, a card still one card", () => {
    expect(shield("CH93 0076 2011 6238 5295 7").counts).toEqual({ IBAN: 1 });
    expect(shield("4242 4242 4242 4242").counts).toEqual({ CREDIT_CARD: 1 });
  });
});

describe("additional key prefixes", () => {
  test("Google, Hugging Face, GitLab and npm keys are masked as API_KEY and restored", () => {
    const source = `g=${google} h ${hugging} l ${gitlab} n ${npmToken}`;
    const result = shield(source);
    expect(result.masked).toBe("g=[API_KEY_1] h [API_KEY_2] l [API_KEY_3] n [API_KEY_4]");
    expect(unshield(result.masked, result.map)).toBe(source);
  });
  test("short, prefixed-only and embedded look-alikes stay untouched", () => {
    for (const text of [
      "AIza-short",
      "AI" + "za" + "B".repeat(36),          // one character too long for the fixed length
      "hf_model_name",
      "thf" + "_" + "a1B2".repeat(9),        // prefix inside a word
      "glpat-short",
      "npm_install",
      "npm" + "_" + "Ab3".repeat(13),        // too long for the fixed length
      "run npm_config_registry",
    ]) expect(shield(text).masked).toBe(text);
  });
});

describe("continued mapping", () => {
  test("a seeded value keeps its placeholder, new values count upwards, counts cover this call only", () => {
    const seed = new Map([["[EMAIL_1]", "a@example.com"], ["[EMAIL_4]", "d@example.com"]]);
    const session = createMaskSession(["x"], {}, seed);
    expect(session.mask("a@example.com b@example.com")).toBe("[EMAIL_1] [EMAIL_5]");
    expect(session.counts).toEqual({ EMAIL: 2 });
    expect(session.restore("[EMAIL_4] [EMAIL_5]")).toBe("d@example.com b@example.com");
    session.clear();
  });
  test("without a seed the behaviour is unchanged and malformed seeds are refused", () => {
    const session = createMaskSession(["[EMAIL_1]"]);
    expect(session.mask("a@example.com a@example.com")).toBe("[EMAIL_2] [EMAIL_2]");
    expect(session.counts).toEqual({ EMAIL: 1 });
    expect(() => createMaskSession([], {}, new Map([["EMAIL_1", "a@example.com"]]))).toThrow();
  });
});
