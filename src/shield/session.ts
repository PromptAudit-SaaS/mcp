import { DEFAULT_DETECTORS, normalize, replaceDetector, type Category, type Detector } from './engine';
import { CustomTermMatcher, type CustomTermsOptions } from './custom-terms';
import { RestoreParser, createUnshieldStream, type UnshieldStreamOptions } from './stream';
export interface ShieldOptions extends CustomTermsOptions { detectors?: readonly Detector[]; customTerms?: readonly string[] }
export type MaskCategory = Category | 'TERM';
/**
 * `seed` continues an earlier mapping (placeholder -> original): a seeded value keeps its placeholder and
 * new values are numbered above it. Counts always describe the distinct values used by this session object.
 */
export function createMaskSession(reservedTexts: readonly string[], options: ShieldOptions = {}, seed?: ReadonlyMap<string, string>) {
  const reserved = reservedTexts.map(normalize).join('\n');
  if (reserved.length > 1_048_576) throw new RangeError('Request text limit exceeded.');
  const matcher = new CustomTermMatcher(options.customTerms ?? [], options);
  const vault = new Map<string, string>(), reverse = new Map<string, string>();
  const counts: Partial<Record<MaskCategory, number>> = {};
  const counters: Partial<Record<MaskCategory, number>> = {};
  const used = new Set<string>();
  const categoryOf = (key: string) => /^\[([A-Z_]+)_(\d+)\]$/.exec(key);
  for (const [key, value] of seed ?? []) {
    const parts = categoryOf(key);
    if (!parts || vault.size >= 10_000) throw new RangeError('Invalid seed.');
    const category = parts[1] as MaskCategory;
    vault.set(key, value); reverse.set(value, key);
    counters[category] = Math.max(counters[category] ?? 0, Number(parts[2]));
  }
  const count = (key: string, fallback: MaskCategory) => {
    if (used.has(key)) return;
    used.add(key);
    const category = (categoryOf(key)?.[1] ?? fallback) as MaskCategory;
    counts[category] = (counts[category] ?? 0) + 1;
  };
  let active = true;
  const guard = () => { if (!active) throw new Error('Shield session has been cleared.'); };
  const token = (value: string, category: MaskCategory) => {
    const known = reverse.get(value); if (known !== undefined) { count(known, category); return known; }
    if (vault.size >= 10_000) throw new RangeError('Placeholder limit exceeded.');
    let n = counters[category] ?? 0, key: string;
    do { key = `[${category}_${++n}]`; } while (reserved.includes(key) || vault.has(key));
    counters[category] = n; count(key, category);
    vault.set(key, value); reverse.set(value, key); return key;
  };
  return {
    counts,
    mask(text: string) {
      guard(); let masked = normalize(text);
      if (masked.length > 1_048_576) throw new RangeError('Text limit exceeded.');
      // Built-in detectors have priority; custom terms never split known secrets or rewrite tokens.
      for (const d of options.detectors ?? DEFAULT_DETECTORS) {
        masked = replaceDetector(masked, d, value => token(value, d.category));
      }
      masked = masked.split(/(\[[A-Z_]+_\d+\])/g).map(segment => {
        if (/^\[[A-Z_]+_\d+\]$/.test(segment)) return segment;
        let out = '', cursor = 0;
        for (const match of matcher.findMatches(segment)) {
          out += segment.slice(cursor, match.start) + token(segment.slice(match.start, match.end), 'TERM'); cursor = match.end;
        }
        return out + segment.slice(cursor);
      }).join('');
      return masked;
    },
    restore(text: string) { guard(); return text.replace(/\[[A-Z_]+_\d+\]/g, key => vault.get(key) ?? key); },
    parser() { guard(); return new RestoreParser(vault); },
    createRestoreStream(options: UnshieldStreamOptions = {}) { guard(); if (options.clearVaultOnTerminate) throw new TypeError('Use session.clear().'); return createUnshieldStream(vault, options); },
    clear() { active = false; vault.clear(); reverse.clear(); used.clear(); },
  };
}
export type MaskSession = ReturnType<typeof createMaskSession>;
