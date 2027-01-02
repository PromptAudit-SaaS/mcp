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
export type PlaceholderStyle = 'tag' | 'safe';
export const PLACEHOLDER_STYLES: readonly PlaceholderStyle[] = ['tag', 'safe'];
/** Continues an earlier mapping and/or returns bracket-free placeholders. Absent: one fresh session in bracket form. */
export interface MaskContext { seed?: ReadonlyMap<string, string>; reserved?: readonly string[]; style?: PlaceholderStyle }

const TAG = /\[([A-Z_]+)_(\d+)\]/g;
// Bracket-free form: PA_CATEGORY_00n, and PA_EMAIL_00n@example.invalid for e-mail addresses (reserved, undeliverable domain).
const SAFE = /(?<![A-Za-z0-9_])PA_([A-Z][A-Z_]*)_(\d{3,})(@example\.invalid)?(?![A-Za-z0-9_])/g;
const wordChar = (char: string | undefined) => char !== undefined && /[A-Za-z0-9_]/.test(char);
const tagOf = (category: string, digits: string) => String(Number(digits)).padStart(3, '0') === digits ? `[${category}_${Number(digits)}]` : undefined;

/** Bracket form -> bracket-free form for placeholders of this session. One that touches a letter, digit or underscore keeps its brackets, so it stays restorable. */
export function toSafe(text: string, known: (tag: string) => boolean): string {
  return text.replace(TAG, (tag: string, category: string, n: string, offset: number, whole: string) => {
    if (!known(tag) || wordChar(whole[offset - 1]) || wordChar(whole[offset + tag.length])) return tag;
    return `PA_${category}_${n.padStart(3, '0')}${category === 'EMAIL' ? '@example.invalid' : ''}`;
  });
}
/** Bracket-free form -> bracket form, only for placeholders the session knows; everything else stays literal text. */
export function fromSafe(text: string, known: (tag: string) => boolean): string {
  return text.replace(SAFE, (match: string, category: string, digits: string, suffix: string | undefined) => {
    const tag = tagOf(category, digits);
    if (tag === undefined || !known(tag)) return match;
    return category === 'EMAIL' ? tag : tag + (suffix ?? '');
  });
}
/** Placeholder-like text (either form) that the session does not know: reserved, so that no real value ever receives it. */
export function placeholderLiterals(text: string, known: (tag: string) => boolean): string[] {
  const found = new Set<string>();
  for (const match of text.matchAll(TAG)) if (!known(match[0])) found.add(match[0]);
  for (const match of text.matchAll(SAFE)) {
    const tag = tagOf(match[1] ?? '', match[2] ?? '');
    if (tag !== undefined && !known(tag)) found.add(tag);
  }
  return [...found];
}

/** One session for every value span: a dry pass reserves placeholder-like input, the second pass masks. */
export function maskWith(rewrite: (transform: (value: string) => string) => string, terms?: readonly string[], context?: MaskContext) {
  const reserved: string[] = [...(context?.reserved ?? [])];
  rewrite(value => { reserved.push(value); return value; });
  const session = createMaskSession(reserved, terms === undefined ? {} : { customTerms: terms }, context?.seed);
  const seeded = (tag: string) => context?.seed?.has(tag) ?? false;
  try {
    const map = new Map<string, string>();
    const masked = rewrite(value => {
      // A placeholder of the continued session that comes back in the input is that placeholder, in either form.
      const result = session.mask(context === undefined ? value : fromSafe(value, seeded));
      for (const token of result.match(/\[[A-Z_]+_\d+\]/g) ?? []) {
        const original = session.restore(token);
        if (original !== token) map.set(token, original);
      }
      return context?.style === 'safe' ? toSafe(result, tag => map.has(tag)) : result;
    });
    return { masked, map, counts: session.counts };
  } finally { session.clear(); }
}
export function maskInput(source: string, json: boolean, terms?: readonly string[], context?: MaskContext) {
  if (context !== undefined) return maskWith(transform => json ? transformSerializedJson(source, transform) : transform(source), terms, context);
  if (!json) return terms === undefined ? shield(source) : shield(source, { customTerms: terms });
  return maskWith(transform => transformSerializedJson(source, transform), terms);
}
