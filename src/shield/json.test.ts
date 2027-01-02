/** Fictional data only. Each case states one contract of shieldJson. */
import { describe, test, expect } from 'bun:test';
import { shieldJson, JSON_LIMITS } from './index';

const email = 'person@example.invalid';
const iban = 'GB82 WEST 1234 5698 7654 32';

describe('shieldJson masks values only', () => {
  test('keys, number lexemes, literals and whitespace stay byte-identical', () => {
    const raw = `{\n  "contact" : "${email}",\n  "amount": 1250.00, "big": 12345678901234567890, "exp": 1e3,\n  "ok": true, "none": null,\n  "list": [ "${iban}", "plain" ]\n}`;
    const s = shieldJson(raw);
    expect(s.json).toBe(`{\n  "contact" : "[EMAIL_1]",\n  "amount": 1250.00, "big": 12345678901234567890, "exp": 1e3,\n  "ok": true, "none": null,\n  "list": [ "[IBAN_1]", "plain" ]\n}`);
    expect(s.counts).toEqual({ EMAIL: 1, IBAN: 1 });
    expect(s.restore(s.json)).toBe(raw);
    s.clear();
  });
  test('keys are not masked, even when they hold a detectable value', () => {
    const s = shieldJson(`{"${email}":"${email}"}`);
    expect(s.json).toBe(`{"${email}":"[EMAIL_1]"}`);
    s.clear();
  });
  test('the same value shares one placeholder and is counted once', () => {
    const s = shieldJson(JSON.stringify({ a: email, b: [email, { c: `cc ${email}` }] }));
    expect(s.json).toBe('{"a":"[EMAIL_1]","b":["[EMAIL_1]",{"c":"cc [EMAIL_1]"}]}');
    expect(s.counts).toEqual({ EMAIL: 1 });
    s.clear();
  });
  test('custom terms apply to values', () => {
    const s = shieldJson('{"project":"Project Alpha","limit":10}', { customTerms: ['Project Alpha'] });
    expect(s.json).toBe('{"project":"[TERM_1]","limit":10}');
    s.clear();
  });
  test('normalization also rewrites a value without a match; other literals keep their escapes', () => {
    const s = shieldJson('{"a":"caf\\u00e9","b":"zero\\u200bwidth"}');
    expect(s.json).toBe('{"a":"caf\\u00e9","b":"zerowidth"}');
    expect(s.counts).toEqual({});
    s.clear();
  });
  test('a document without matches is returned unchanged', () => {
    const raw = '{ "note" : "nothing here", "n" : 0.10 }';
    const s = shieldJson(raw);
    expect(s.json).toBe(raw); expect(s.counts).toEqual({});
    s.clear();
  });
  test('escaped string literals are decoded before detection', () => {
    const s = shieldJson('{"mail":"person\\u0040example.invalid"}');
    expect(s.json).toBe('{"mail":"[EMAIL_1]"}');
    expect(s.restoreText('[EMAIL_1]')).toBe(email);
    s.clear();
  });
});

describe('placeholders already present are never reissued', () => {
  test('in a value, in a key and in an escaped literal', () => {
    const s = shieldJson(`{"[EMAIL_1]":"x","v":"[EMAIL_2]","e":"\\u005bEMAIL_3]","m":"${email}"}`);
    expect(s.json).toBe('{"[EMAIL_1]":"x","v":"[EMAIL_2]","e":"\\u005bEMAIL_3]","m":"[EMAIL_4]"}');
    expect(s.restoreText('[EMAIL_1] [EMAIL_2] [EMAIL_3] [EMAIL_4]')).toBe(`[EMAIL_1] [EMAIL_2] [EMAIL_3] ${email}`);
    s.clear();
  });
});

describe('restoration', () => {
  test('originals with quotes, backslashes and line breaks are re-escaped into valid JSON', () => {
    const original = 'say "hi"\\now\nplease';
    const raw = JSON.stringify({ text: original, n: 1 });
    const s = shieldJson(raw, { customTerms: [original], wholeWords: false });
    expect(s.json).toBe('{"text":"[TERM_1]","n":1}');
    const restored = s.restore('{"answer":"Quote: [TERM_1]"}');
    expect(JSON.parse(restored)).toEqual({ answer: `Quote: ${original}` });
    s.clear();
  });
  test('a reply with a different shape is restored; its keys and unknown placeholders stay untouched', () => {
    const s = shieldJson(`{"to":"${email}"}`);
    expect(s.restore('{"[EMAIL_1]":["[EMAIL_1]","[EMAIL_9]",7]}')).toBe(`{"[EMAIL_1]":["${email}","[EMAIL_9]",7]}`);
    s.clear();
  });
  test('restore refuses text that is not valid JSON; restoreText accepts plain text', () => {
    const s = shieldJson(`{"to":"${email}"}`);
    expect(() => s.restore('Reply for [EMAIL_1]')).toThrow();
    expect(s.restoreText('Reply for [EMAIL_1]')).toBe(`Reply for ${email}`);
    s.clear();
  });
  test('output growth is bounded before the result is assembled', () => {
    const long = 'x'.repeat(4000);
    const s = shieldJson(JSON.stringify({ v: long }), { detectors: [{ category: 'SECRET', pattern: /x{4000}/g }] });
    expect(s.json).toBe('{"v":"[SECRET_1]"}');
    const many = '[SECRET_1]'.repeat(600);
    expect(() => s.restoreText(many)).toThrow('Restored output limit exceeded.');
    expect(() => s.restore(JSON.stringify({ v: many }))).toThrow('Restored output limit exceeded.');
    expect(s.restoreText('[SECRET_1]'.repeat(100)).length).toBe(400_000);
    s.clear();
  });
  test('a cleared session restores nothing', () => {
    const s = shieldJson(`{"to":"${email}"}`);
    s.clear();
    expect(() => s.restore('{"a":"[EMAIL_1]"}')).toThrow('cleared');
    expect(() => s.restoreText('[EMAIL_1]')).toThrow('cleared');
  });
});

describe('refusals', () => {
  test('invalid, truncated and non-string input', () => {
    expect(() => shieldJson(`{"to":"${email}"`)).toThrow();
    expect(() => shieldJson(`{'to':'${email}'}`)).toThrow();
    expect(() => shieldJson({ to: email } as never)).toThrow('Expected serialized JSON text.');
  });
  test('depth and size limits', () => {
    expect(() => shieldJson('[[["x"]]]', { maxDepth: 2 })).toThrow('depth');
    expect(() => shieldJson(JSON.stringify('y'.repeat(JSON_LIMITS.input)))).toThrow('JSON text limit exceeded.');
    const s = shieldJson('"ok"');
    expect(() => s.restore(JSON.stringify('y'.repeat(JSON_LIMITS.restoreInput)))).toThrow('JSON text limit exceeded.');
    s.clear();
  });
  test('the largest accepted document is masked and restored', () => {
    const filler = 'y'.repeat(JSON_LIMITS.input - 60);
    const raw = JSON.stringify({ a: email, f: filler });
    expect(raw.length).toBeLessThanOrEqual(JSON_LIMITS.input);
    const s = shieldJson(raw);
    expect(s.json.startsWith('{"a":"[EMAIL_1]"')).toBe(true);
    expect(s.restore(s.json)).toBe(raw);
    s.clear();
  });
});
