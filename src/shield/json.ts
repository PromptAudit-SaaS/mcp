import { createMaskSession, type MaskCategory } from './session';
import { transformSerializedJson, type StructuredOptions } from './tool-calls';

/** Upper bounds in UTF-16 code units; exceeding one fails instead of returning partial output. */
export const JSON_LIMITS = { input: 524_288, restoreInput: 1_048_576, restored: 2_097_152 } as const;
const PLACEHOLDER = /\[[A-Z_]+_\d+\]/g;

export interface ShieldJsonResult {
  /** Masked serialized JSON. Keys, number lexemes and whitespace are unchanged. */
  json: string;
  /** Unique detected values per category, not occurrences. */
  counts: Partial<Record<MaskCategory, number>>;
  /** Serialized JSON in, serialized JSON out: placeholders in string values are replaced and re-escaped; keys stay untouched. */
  restore(json: string): string;
  /** Plain text containing placeholders, such as a model reply. Returns originals to the caller. */
  restoreText(text: string): string;
  /** Ends this session; it does not securely erase JavaScript strings or caller-owned inputs. */
  clear(): void;
}

/**
 * Masks the string values of serialized JSON text without a parse/stringify round trip.
 * Keys are not masked by contract. Invalid JSON and exceeded limits are refused, never passed through.
 */
export function shieldJson(raw: string, options: StructuredOptions = {}): ShieldJsonResult {
  if (typeof raw !== 'string') throw new TypeError('Expected serialized JSON text.');
  if (raw.length > JSON_LIMITS.input) throw new RangeError('JSON text limit exceeded.');
  const values: string[] = [];
  transformSerializedJson(raw, value => { values.push(value); return value; }, options);
  // Placeholder-like text anywhere in the document, keys included, is reserved and never reissued.
  const session = createMaskSession([...values, raw], options);
  let json: string;
  try { json = transformSerializedJson(raw, session.mask, options); }
  catch (error) { session.clear(); throw error; }

  /** Size is settled before any string is assembled, so a crafted reply cannot force a huge allocation. */
  const bounded = (text: string, budget: { used: number }, escaped: boolean, sizes: Map<string, number>): string => {
    for (const match of text.matchAll(PLACEHOLDER)) {
      const key = match[0];
      let size = sizes.get(key);
      if (size === undefined) {
        const original = session.restore(key);
        size = (escaped ? JSON.stringify(original).length - 2 : original.length) - key.length;
        sizes.set(key, size);
      }
      budget.used += size;
      if (budget.used > JSON_LIMITS.restored) throw new RangeError('Restored output limit exceeded.');
    }
    return session.restore(text);
  };
  return {
    json,
    counts: session.counts,
    restore(masked: string) {
      if (typeof masked !== 'string') throw new TypeError('Expected serialized JSON text.');
      if (masked.length > JSON_LIMITS.restoreInput) throw new RangeError('JSON text limit exceeded.');
      const budget = { used: masked.length }, sizes = new Map<string, number>();
      return transformSerializedJson(masked, value => bounded(value, budget, true, sizes), options);
    },
    restoreText(text: string) {
      if (typeof text !== 'string') throw new TypeError('Expected text.');
      if (text.length > JSON_LIMITS.restoreInput) throw new RangeError('Text limit exceeded.');
      return bounded(text, { used: text.length }, false, new Map<string, number>());
    },
    clear: session.clear,
  };
}
