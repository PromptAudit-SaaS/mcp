/**
 * @promptaudit/shield — zero-dependency, reversible PII masking for LLM prompts.
 * Runs locally (browser, Node, Bun, Deno, edge workers). No network, no telemetry.
 */
import { isCardNumber, isValidAbaRouting, isValidIban, isValidSsn } from "./validators";

export { isCardNumber, isValidAbaRouting, isValidIban, isValidLuhn, isValidSsn } from "./validators";

export type Category = "IBAN" | "CREDIT_CARD" | "US_SSN" | "ROUTING" | "EMAIL" | "PHONE" | "NAME" | "API_KEY" | "PRIVATE_KEY" | "DATABASE_URL" | "SECRET";

export interface Detector {
  category: Category;
  pattern: RegExp;
  validate?: (match: string) => boolean;
}

export interface ShieldResult {
  /** Masked text; pattern detection is not a guarantee of absence of secrets. */
  masked: string;
  /** Placeholder -> original. Keep in memory only; never send it anywhere. */
  map: Map<string, string>;
  /** Count per category. */
  counts: Partial<Record<Category, number>>;
}

export const DEFAULT_DETECTORS: readonly Detector[] = [
  // Secrets first, so later detectors never split a key.
  { category: "PRIVATE_KEY", pattern: /-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----[\s\S]*?-----END (?:[A-Z]+ )?PRIVATE KEY-----/g },
  { category: "DATABASE_URL", pattern: /\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis|rediss|amqp|amqps):\/\/[^\s"'<>/@]+:[^\s"'<>/@]+@[^\s"'<>]+/gi },
  // Quoted values that continue over several lines (closing quote within 16384 characters); otherwise the next detector masks the first line only.
  { category: "SECRET", pattern: /(?<=\b(?:[A-Z][A-Z0-9_]*_)?(?:PASSWORD|PASSWD|SECRET|TOKEN|API_KEY|ACCESS_KEY|PRIVATE_KEY)(?:_[A-Z0-9_]+)?[ \t]*=[ \t]*")(?:[^"\\\n]|\\.)*\n(?:[^"\\]|\\[\s\S]){0,16384}(?=")/gim },
  { category: "SECRET", pattern: /(?<=\b(?:[A-Z][A-Z0-9_]*_)?(?:PASSWORD|PASSWD|SECRET|TOKEN|API_KEY|ACCESS_KEY|PRIVATE_KEY)(?:_[A-Z0-9_]+)?[ \t]*=[ \t]*')[^'\n]*\n[^']{0,16384}(?=')/gim },
  { category: "SECRET", pattern: /(?<=\b(?:[A-Z][A-Z0-9_]*_)?(?:PASSWORD|PASSWD|SECRET|TOKEN|API_KEY|ACCESS_KEY|PRIVATE_KEY)(?:_[A-Z0-9_]+)?[ \t]*=[ \t]*["']?)[^\s"'#]+/gim, validate: (value) => !/^(?:\$\{[^}]+\}|\$[A-Z_][A-Z0-9_]*|\[[A-Z_]+_\d+\])$/i.test(value) },
  { category: "SECRET", pattern: /(?<=\bBearer[ \t]+)[A-Za-z0-9._~+\/-]{8,}={0,2}/gi },
  { category: "API_KEY", pattern: /\bsk-(?:proj-|ant-(?:api\d{2}-)?)?[A-Za-z0-9_-]{20,}/g },
  { category: "API_KEY", pattern: /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g },
  { category: "API_KEY", pattern: /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{60,})\b/g },
  { category: "API_KEY", pattern: /\bxox[abposr]-[A-Za-z0-9-]{10,}/g },
  { category: "API_KEY", pattern: /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{16,}/g },
  { category: "EMAIL", pattern: /(?<![\p{L}\p{M}\p{N}._%+-])[\p{L}\p{M}\p{N}._%+-]+@[\p{L}\p{M}\p{N}.-]+\.[\p{L}\p{M}]{2,}(?![\p{L}\p{M}\p{N}_-])/gu },
  { category: "IBAN", pattern: /\b[A-Z]{2}[ \t-]*\d{2}(?:[ \t-]*[0-9A-Z]){11,30}\b/g, validate: isValidIban },
  { category: "CREDIT_CARD", pattern: /(?<![\d-])\d(?:[ \t-]?\d){12,18}(?![\d-])/g, validate: isCardNumber },
  { category: "US_SSN", pattern: /(?<![\d-])\d{3}-\d{2}-\d{4}(?![\d-])/g, validate: isValidSsn },
  { category: "ROUTING", pattern: /(?<=\b(?:routing|ABA|RTN|transit)(?:[ \t]+(?:number|no\.?|#))?[ \t]*[:#]?[ \t]*)\d{9}\b/gi, validate: isValidAbaRouting },
  { category: "PHONE", pattern: /(?<![\w+])\+\d{1,3}(?:[ \t.-]?\(?\d{1,4}\)?){2,5}\d(?!\d)/g },
  { category: "NAME", pattern: /(?<=\b(?:Mr|Mrs|Ms|Dr|Prof)\.?[ \t]+|\bMiss[ \t]+)[A-Z][a-z'-]+(?:[ \t]+[A-Z][a-z'-]+)?/g },
];

/** Apply the built-in card rule at group boundaries without consuming adjacent list numbers.
 * Each start examines at most 19 digits; contiguous invalid numbers are never sliced into cards.
 * Other/custom detectors retain their exact regex and validation semantics.
 */
export function replaceDetector(text: string, detector: Detector, replace: (value: string) => string): string {
  if (detector !== DEFAULT_DETECTORS.find(d => d.category === "CREDIT_CARD")) {
    return text.replace(new RegExp(detector.pattern.source, detector.pattern.flags), value =>
      detector.validate && !detector.validate(value) ? value : replace(value));
  }
  let out = "", cursor = 0;
  for (const start of text.matchAll(/(?<![\d-])(?=\d)/g)) {
    if (start.index < cursor) continue;
    let end = start.index;
    const candidates: string[] = [];
    for (let digits = 0; digits < 19; digits++) {
      if (digits > 0 && /[ \t-]/.test(text[end] ?? "")) end++;
      if (!/\d/.test(text[end] ?? "")) break;
      end++;
      if (digits >= 12 && !/[\d-]/.test(text[end] ?? "")) candidates.push(text.slice(start.index, end));
    }
    const card = candidates.reverse().find(isCardNumber);
    if (card === undefined) continue;
    out += text.slice(cursor, start.index) + replace(card);
    cursor = start.index + card.length;
  }
  return out + text.slice(cursor);
}

/** Removes zero-width chars and folds full-width digits/letters, so obfuscated values are still caught. */
export function normalize(text: string): string {
  return text
    .replace(/[\u200B-\u200D\u2060\uFEFF]/g, "")
    .replace(/[\uFF01-\uFF5E]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0));
}

export function shield(text: string, detectors: readonly Detector[] = DEFAULT_DETECTORS): ShieldResult {
  let masked = normalize(text);
  const map = new Map<string, string>();
  const reverse = new Map<string, string>();
  const counts: Partial<Record<Category, number>> = {};
  const reserved = new Set(masked.match(/\[[A-Z_]+_\d+\]/g) ?? []);
  const counters: Partial<Record<Category, number>> = {};
  for (const d of detectors) {
    masked = replaceDetector(masked, d, (m) => {
      const known = reverse.get(m);
      if (known) return known;
      let n = counters[d.category] ?? 0;
      let ph: string;
      do { ph = `[${d.category}_${++n}]`; } while (reserved.has(ph));
      counters[d.category] = n;
      counts[d.category] = (counts[d.category] ?? 0) + 1;
      map.set(ph, m);
      reverse.set(m, ph);
      return ph;
    });
  }
  return { masked, map, counts };
}

/** Puts originals back into an LLM answer, locally. */
export function unshield(text: string, map: Map<string, string>): string {
  return text.replace(/\[[A-Z_]+_\d+\]/g, (ph) => map.get(ph) ?? ph);
}

/** Wraps any async LLM call: masks the prompt, calls the model, restores the answer. */
export async function withShield(prompt: string, call: (safePrompt: string) => Promise<string>): Promise<string> {
  const { masked, map } = shield(prompt);
  return unshield(await call(masked), map);
}
