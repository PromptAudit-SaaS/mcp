import { afterEach, expect, test } from 'bun:test';
import { callTool, clearSessions } from './server';
afterEach(clearSessions);

test('eigene Begriffe gelten nur im Aufruf; ganze Wörter, ohne Gross-/Kleinschreibung', () => {
  const args = { text: 'Orion ORION Orionis', custom_terms: ['Orion'] };
  const result = callTool('mask_text', args);
  expect(result.structuredContent?.masked).toBe('[TERM_1] [TERM_2] Orionis');
  expect(callTool('scan_text', args).structuredContent?.counts.TERM).toBe(2);
  expect(callTool('scan_text', { text: 'Orion' }).structuredContent?.clean).toBe(true);
});
test('1000 Begriffe mit 256 Zeichen erlaubt; 1001, 257, leere und falsche Begriffe verweigert', () => {
  expect(callTool('mask_text', { text: '', custom_terms: Array(1000).fill('a'.repeat(256)) }).isError).toBeUndefined();
  for (const custom_terms of [Array(1001).fill('x'), ['x'.repeat(257)], [''], [1], 'secret']) {
    expect(callTool('mask_text', { text: 'secret', custom_terms }).isError).toBe(true);
  }
});
test('JSON schützt nur Werte und bewahrt Zahlenlexeme, Schlüssel und Leerraum', () => {
  const json = '{ "jane@example.com": "jane@example.com", "n":9007199254740993, "e":1.00e+03, "a":["Orion",true,null] }';
  const result = callTool('mask_json', { json, custom_terms: ['Orion'] });
  const masked = result.structuredContent?.masked;
  const session_id = result.structuredContent?.session_id;
  expect(masked).toBe('{ "jane@example.com": "[EMAIL_1]", "n":9007199254740993, "e":1.00e+03, "a":["[TERM_1]",true,null] }');
  expect(callTool('restore_json', { json: masked, session_id }).content[0]?.text).toBe(json);
});
test('JSON-Wiederherstellung escaped Anführungszeichen und Zeilenumbrüche', () => {
  const value = 'Orion "intern"\nvertraulich';
  const json = JSON.stringify({ value });
  const result = callTool('mask_json', { json, custom_terms: [value] });
  expect(JSON.stringify(result)).not.toContain('vertraulich');
  const restored = callTool('restore_json', { json: result.structuredContent?.masked, session_id: result.structuredContent?.session_id });
  expect(restored.content[0]?.text).toBe(json);
});
test('JSON reserviert vorhandene Platzhalter und teilt Zuordnung über alle Werte', () => {
  const result = callTool('mask_json', { json: '["[EMAIL_1]","jane@example.com","jane@example.com"]' });
  expect(result.structuredContent?.masked).toBe('["[EMAIL_1]","[EMAIL_2]","[EMAIL_2]"]');
  expect(result.structuredContent?.counts.EMAIL).toBe(1);
  const escaped = callTool('mask_json', { json: '["\\u005bEMAIL_1]","jane@example.com"]' });
  expect(escaped.structuredContent?.masked).toBe('["\\u005bEMAIL_1]","[EMAIL_2]"]');
});
test('defektes und zu tiefes JSON, zusätzliche Felder und unbekannte Sitzungen werden verweigert', () => {
  for (const json of ['{', '{"a":1,}', '['.repeat(65) + '0' + ']'.repeat(65)]) {
    expect(callTool('mask_json', { json }).isError).toBe(true);
  }
  expect(callTool('mask_json', { json: '{}', unexpected: true }).isError).toBe(true);
  expect(callTool('restore_json', { json: '{}', session_id: 'unknown' }).isError).toBe(true);
  const result = callTool('mask_json', { json: '"Orion"', custom_terms: ['Orion'] });
  expect(callTool('restore_json', { json: '{', session_id: result.structuredContent?.session_id }).isError).toBe(true);
  clearSessions();
  expect(callTool('restore_json', { json: '"[TERM_1]"', session_id: result.structuredContent?.session_id }).isError).toBe(true);
});
test('names after titles in several languages are masked and restored; the title stays', () => {
  const text = 'Frau Dr. Ilse Zorven, Monsieur de Zorvin, Señor Zorvén and Sr. Manager stay readable.';
  const result = callTool('mask_text', { text });
  expect(result.structuredContent?.masked).toBe('Frau Dr. [NAME_1], Monsieur [NAME_2], Señor [NAME_3] and Sr. Manager stay readable.');
  expect(callTool('scan_text', { text }).structuredContent?.counts.NAME).toBe(3);
  const session_id = result.structuredContent?.session_id;
  expect(callTool('restore_text', { text: result.structuredContent?.masked, session_id }).content[0]?.text).toBe(text);
});
