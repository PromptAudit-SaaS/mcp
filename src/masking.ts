import { shield } from './shield/index';
import { createMaskSession } from './shield/session';
import { transformSerializedJson } from './shield/tool-calls';

export const TERM_LIMITS = { count: 1000, length: 256 } as const;
export function customTerms(value: unknown): string[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length > TERM_LIMITS.count) throw new TypeError('Invalid terms.');
  const terms: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string' || item.length < 1 || item.length > TERM_LIMITS.length) throw new TypeError('Invalid term.');
    terms.push(item);
  }
  return terms;
}
export function maskInput(source: string, json: boolean, terms?: readonly string[]) {
  if (!json) return terms === undefined ? shield(source) : shield(source, { customTerms: terms });
  const reserved: string[] = [];
  transformSerializedJson(source, value => { reserved.push(value); return value; });
  const session = createMaskSession(reserved, terms === undefined ? {} : { customTerms: terms });
  try {
    const map = new Map<string, string>();
    const masked = transformSerializedJson(source, value => {
      const result = session.mask(value);
      for (const token of result.match(/\[[A-Z_]+_\d+\]/g) ?? []) {
        const original = session.restore(token);
        if (original !== token) map.set(token, original);
      }
      return result;
    });
    return { masked, map, counts: session.counts };
  } finally { session.clear(); }
}