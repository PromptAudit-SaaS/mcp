/** The examples printed in README.md, with the same fictional data. A changed result must change the README. */
import { test, expect } from 'bun:test';
import { readFileSync } from 'node:fs';
import { shield, unshield, shieldMessages, shieldJson } from './index';

const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string; files: string[] };
/** Text of the n-th fenced block with the given language tag. */
function block(lang: string, n: number): string {
  const found = [...readme.matchAll(new RegExp('```' + lang + '\\n([\\s\\S]*?)\\n```', 'g'))][n];
  if (!found?.[1]) throw new Error(`README block ${lang} #${n} is missing.`);
  return found[1];
}

test('"See it work": the printed before block masks to the printed after block and restores', () => {
  const before = block('text', 0), after = block('text', 1);
  const { masked, map } = shield(before);
  expect(masked).toBe(after);
  expect(unshield('Send the offer to [NAME_1] at [EMAIL_1].', map)).toBe('Send the offer to Jane Miller at jane.miller@example.com.');
  expect(readme).toContain("// 'Send the offer to Jane Miller at jane.miller@example.com.'");
});

test('Quick start 2: chat messages are masked as printed and the reply is restored', () => {
  const user = 'Draft a reminder for Ms Jane Miller, jane.miller@example.com, IBAN GB82 WEST 1234 5698 7654 32.';
  const maskedUser = 'Draft a reminder for Ms [NAME_1], [EMAIL_1], IBAN [IBAN_1].';
  expect(readme).toContain(`{ role: 'user', content: '${user}' }`);
  expect(readme).toContain(`// '${maskedUser}'`);
  const session = shieldMessages([{ role: 'system', content: 'You are a helpful assistant.' }, { role: 'user', content: user }]);
  expect(session.messages[0]?.content).toBe('You are a helpful assistant.');
  expect(session.messages[1]?.content).toBe(maskedUser);
  expect(session.restore('Dear Ms [NAME_1], payment to [IBAN_1] is open.')).toBe('Dear Ms Jane Miller, payment to GB82 WEST 1234 5698 7654 32 is open.');
  session.clear();
});

test('Quick start 3 and the JSON section: printed input, output and restorations', () => {
  const input = /shieldJson\(`([\s\S]*?)`\)/.exec(readme)?.[1];
  if (!input) throw new Error('README JSON input is missing.');
  const session = shieldJson(input);
  expect(session.json).toBe(block('json', 0));
  session.clear();
  const short = shieldJson('{"to":"fictional@example.invalid","limit":10}');
  expect(short.json).toBe('{"to":"[EMAIL_1]","limit":10}');
  expect(short.restore('{"sent":"[EMAIL_1]"}')).toBe('{"sent":"fictional@example.invalid"}');
  expect(short.restoreText('Sent to [EMAIL_1].')).toBe('Sent to fictional@example.invalid.');
  short.clear();
  for (const line of ["'{\"to\":\"[EMAIL_1]\",\"limit\":10}'", "'{\"sent\":\"fictional@example.invalid\"}'", "'Sent to fictional@example.invalid.'"]) expect(readme).toContain(line);
});

test('the README does not depend on files left out of the package and names the version that added shieldJson', () => {
  expect(readme).not.toMatch(/\]\(\.\/assets\//);
  expect(pkg.files).not.toContain('assets');
  expect(readme).toContain('Added in 0.2.0.');
});
