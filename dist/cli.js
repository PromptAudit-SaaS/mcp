#!/usr/bin/env node
// src/cli.ts
import { realpathSync as realpathSync2 } from "node:fs";
import { homedir as homedir2 } from "node:os";
import { resolve as resolve5 } from "node:path";

// src/shield/validators.ts
var digitsOf = (s) => s.replace(/\D/g, "");
function isValidIban(raw) {
  const s = raw.replace(/[\s-]/g, "").toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(s))
    return false;
  const moved = s.slice(4) + s.slice(0, 4);
  let rem = 0;
  for (const ch of moved) {
    const v = ch >= "A" && ch <= "Z" ? String(ch.charCodeAt(0) - 55) : ch;
    for (const d of v)
      rem = (rem * 10 + Number(d)) % 97;
  }
  return rem === 1;
}
function isValidLuhn(raw) {
  const d = digitsOf(raw);
  if (d.length < 13 || d.length > 19)
    return false;
  let sum = 0;
  for (let i = 0;i < d.length; i++) {
    let n = Number(d[d.length - 1 - i]);
    if (i % 2 === 1) {
      n *= 2;
      if (n > 9)
        n -= 9;
    }
    sum += n;
  }
  return sum % 10 === 0;
}
function isCardNumber(raw) {
  const d = digitsOf(raw);
  const brand = /^4\d{12}(?:\d{3})?$|^(?:5[1-5]\d{14}|2[2-7]\d{14})$|^3[47]\d{13}$|^3(?:0[0-5]|[68]\d)\d{11}$|^6(?:011|5\d{2})\d{12}$|^35\d{14}$/;
  return brand.test(d) && isValidLuhn(d);
}
function isValidSsn(raw) {
  const m = /^(\d{3})-(\d{2})-(\d{4})$/.exec(raw.replace(/\s/g, ""));
  if (!m)
    return false;
  const [, a, g, s] = m;
  if (a === "000" || a === "666" || a.startsWith("9"))
    return false;
  return g !== "00" && s !== "0000";
}
function isValidAbaRouting(raw) {
  const d = digitsOf(raw);
  if (d.length !== 9 || /^0{9}$/.test(d))
    return false;
  const n = [...d].map(Number);
  const sum = 3 * (n[0] + n[3] + n[6]) + 7 * (n[1] + n[4] + n[7]) + (n[2] + n[5] + n[8]);
  return sum % 10 === 0;
}
function isValidAhv(raw) {
  const d = raw.replace(/[. ]/g, "");
  if (!/^756\d{10}$/.test(d))
    return false;
  let sum = 0;
  for (let i = 0;i < 12; i++)
    sum += Number(d[i]) * (i % 2 === 0 ? 1 : 3);
  return (10 - sum % 10) % 10 === Number(d[12]);
}

// src/shield/engine.ts
var JOB_WORDS = "Manager|Engineer|Developer|Director|Consultant|Analyst|Vice|President|Partner|Associate|Advisor|Adviser|Specialist|Architect|Designer|Scientist|Officer|Executive|Account|Accountant|Auditor|Counsel|Editor|Lead|Principal|Staff|Research|Researcher|Software|Product|Project|Program|Sales|Data|Legal|Technical|Business|Financial|Marketing|Solutions|Systems|Security|Network|Cloud";
var NAME_TITLES = "(?:Mr|Mrs|Ms|Dr|Prof|Mme|Mlle)\\.?|(?:Hr|Fr|Mevr|Dhr|Srta|Dra)\\.|Sig\\.(?:ra|na)?" + `|Sra?\\.(?![ \\t]+(?:${JOB_WORDS})(?![\\p{L}]))` + "|Miss|Mister|Sir|Herrn?|Frau|Madame?|Mademoiselle|Monsieur|Signor[ae]?|Señor(?:a|ita)?|Senhor(?:a|ita)?|Doña|Mevrouw|Meneer|Mijnheer|Fru|Fröken|Bayan";
var NAME_WORD = "(?:\\p{Lu}['’])?\\p{Lu}[\\p{Ll}'’]+(?:\\p{Lu}\\p{Ll}+)?(?:-\\p{Lu}[\\p{Ll}'’]+)*";
var NAME_AFTER_TITLE = new RegExp(`(?<=(?<![\\p{L}\\p{N}])(?:${NAME_TITLES})[ \\t]+(?:(?:Dr|Prof)\\.[ \\t]+){0,2})(?!(?:Dr|Prof)\\.)` + `(?:(?:von|van|de|del|della|di|da|dos|zu)[ \\t]+(?:de[rn][ \\t]+)?)?${NAME_WORD}(?:[ \\t]+(?:(?:von|van|de|del|della|di|da|do|dos)[ \\t]+(?:de[rn][ \\t]+)?)?${NAME_WORD})?`, "gu");
var DEFAULT_DETECTORS = [
  { category: "PRIVATE_KEY", pattern: /-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----[\s\S]*?-----END (?:[A-Z]+ )?PRIVATE KEY-----/g },
  { category: "DATABASE_URL", pattern: /\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis|rediss|amqp|amqps):\/\/[^\s"'<>/@]+:[^\s"'<>/@]+@[^\s"'<>]+/gi },
  { category: "SECRET", pattern: /(?<=\b(?:[A-Z][A-Z0-9_]*_)?(?:PASSWORD|PASSWD|SECRET|TOKEN|API_KEY|ACCESS_KEY|PRIVATE_KEY)(?:_[A-Z0-9_]+)?[ \t]*=[ \t]*")(?:[^"\\\n]|\\.)*\n(?:[^"\\]|\\[\s\S]){0,16384}(?=")/gim },
  { category: "SECRET", pattern: /(?<=\b(?:[A-Z][A-Z0-9_]*_)?(?:PASSWORD|PASSWD|SECRET|TOKEN|API_KEY|ACCESS_KEY|PRIVATE_KEY)(?:_[A-Z0-9_]+)?[ \t]*=[ \t]*')[^'\n]*\n[^']{0,16384}(?=')/gim },
  { category: "SECRET", pattern: /(?<=\b(?:[A-Z][A-Z0-9_]*_)?(?:PASSWORD|PASSWD|SECRET|TOKEN|API_KEY|ACCESS_KEY|PRIVATE_KEY)(?:_[A-Z0-9_]+)?[ \t]*=[ \t]*["']?)[^\s"'#]+/gim, validate: (value) => !/^(?:\$\{[^}]+\}|\$[A-Z_][A-Z0-9_]*|\[[A-Z_]+_\d+\])$/i.test(value) },
  { category: "SECRET", pattern: /(?<=\bBearer[ \t]+)[A-Za-z0-9._~+\/-]{8,}={0,2}/gi },
  { category: "API_KEY", pattern: /\bsk-(?:proj-|ant-(?:api\d{2}-)?)?[A-Za-z0-9_-]{20,}/g },
  { category: "API_KEY", pattern: /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g },
  { category: "API_KEY", pattern: /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{60,})\b/g },
  { category: "API_KEY", pattern: /\bxox[abposr]-[A-Za-z0-9-]{10,}/g },
  { category: "API_KEY", pattern: /\bAIza[0-9A-Za-z_-]{35}(?![0-9A-Za-z_-])/g },
  { category: "API_KEY", pattern: /\bhf_[A-Za-z0-9]{34,}\b/g },
  { category: "API_KEY", pattern: /\bglpat-[A-Za-z0-9_-]{20,}/g },
  { category: "API_KEY", pattern: /\bnpm_[A-Za-z0-9]{36}\b/g },
  { category: "API_KEY", pattern: /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{16,}/g },
  { category: "EMAIL", pattern: /(?<![\p{L}\p{M}\p{N}._%+-])[\p{L}\p{M}\p{N}._%+-]+@[\p{L}\p{M}\p{N}.-]+\.[\p{L}\p{M}]{2,}(?![\p{L}\p{M}\p{N}_-])/gu },
  { category: "IBAN", pattern: /\b[A-Z]{2}[ \t-]*\d{2}(?:[ \t-]*[0-9A-Z]){11,30}\b/g, validate: isValidIban },
  { category: "AHV", pattern: /(?<![\w.])756(?:\.\d{4}\.\d{4}\.\d{2}|\d{10})(?!\w|\.\d)/g, validate: isValidAhv },
  { category: "CREDIT_CARD", pattern: /(?<![\d-])\d(?:[ \t-]?\d){12,18}(?![\d-])/g, validate: isCardNumber },
  { category: "US_SSN", pattern: /(?<![\d-])\d{3}-\d{2}-\d{4}(?![\d-])/g, validate: isValidSsn },
  { category: "ROUTING", pattern: /(?<=\b(?:routing|ABA|RTN|transit)(?:[ \t]+(?:number|no\.?|#))?[ \t]*[:#]?[ \t]*)\d{9}\b/gi, validate: isValidAbaRouting },
  { category: "PHONE", pattern: /(?<![\w+])\+\d{1,3}(?:[ \t.-]?\(?\d{1,4}\)?){2,5}\d(?!\d)/g },
  { category: "NAME", pattern: NAME_AFTER_TITLE }
];
function replaceDetector(text, detector, replace) {
  if (detector !== DEFAULT_DETECTORS.find((d) => d.category === "CREDIT_CARD")) {
    return text.replace(new RegExp(detector.pattern.source, detector.pattern.flags), (value) => detector.validate && !detector.validate(value) ? value : replace(value));
  }
  let out = "", cursor = 0;
  for (const start of text.matchAll(/(?<![\d-])(?=\d)/g)) {
    if (start.index < cursor)
      continue;
    let end = start.index;
    const candidates = [];
    for (let digits = 0;digits < 19; digits++) {
      if (digits > 0 && /[ \t-]/.test(text[end] ?? ""))
        end++;
      if (!/\d/.test(text[end] ?? ""))
        break;
      end++;
      if (digits >= 12 && !/[\d-]/.test(text[end] ?? ""))
        candidates.push(text.slice(start.index, end));
    }
    const card = candidates.reverse().find(isCardNumber);
    if (card === undefined)
      continue;
    out += text.slice(cursor, start.index) + replace(card);
    cursor = start.index + card.length;
  }
  return out + text.slice(cursor);
}
function normalize(text) {
  return text.replace(/[\u200B-\u200D\u2060\uFEFF]/g, "").replace(/[\uFF01-\uFF5E]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 65248));
}
function shield(text, detectors = DEFAULT_DETECTORS) {
  let masked = normalize(text);
  const map = new Map;
  const reverse = new Map;
  const counts = {};
  const reserved = new Set(masked.match(/\[[A-Z_]+_\d+\]/g) ?? []);
  const counters = {};
  for (const d of detectors) {
    masked = replaceDetector(masked, d, (m) => {
      const known = reverse.get(m);
      if (known)
        return known;
      let n = counters[d.category] ?? 0;
      let ph;
      do {
        ph = `[${d.category}_${++n}]`;
      } while (reserved.has(ph));
      counters[d.category] = n;
      counts[d.category] = (counts[d.category] ?? 0) + 1;
      map.set(ph, m);
      reverse.set(m, ph);
      return ph;
    });
  }
  return { masked, map, counts };
}
function unshield(text, map) {
  return text.replace(/\[[A-Z_]+_\d+\]/g, (ph) => map.get(ph) ?? ph);
}
// src/shield/custom-terms.ts
var word = (char) => char !== undefined && /[\p{L}\p{N}\p{M}_]/u.test(char);

class CustomTermMatcher {
  options;
  nodes = [{ next: new Map, fail: 0, output: [] }];
  terms = [];
  constructor(terms, options = {}) {
    this.options = options;
    if (terms.length > 1000)
      throw new RangeError("At most 1000 custom terms.");
    const unique = new Set;
    for (const term of terms) {
      if (!term || term.length > 256)
        throw new RangeError("Terms must contain 1–256 UTF-16 units.");
      const chars = Array.from(term);
      const folded = chars.map((c) => this.fold(c));
      const key = JSON.stringify(folded);
      if (unique.has(key))
        continue;
      unique.add(key);
      const id = this.terms.length;
      this.terms.push(chars);
      let state = 0;
      for (const char of folded) {
        const node = this.node(state);
        let next = node.next.get(char);
        if (next === undefined) {
          next = this.nodes.length;
          node.next.set(char, next);
          this.nodes.push({ next: new Map, fail: 0, output: [] });
        }
        state = next;
      }
      this.node(state).output.push(id);
    }
    const queue = [...this.node(0).next.values()];
    for (let head = 0;head < queue.length; head++) {
      const state = queue[head];
      if (state === undefined)
        throw new Error("Invalid trie.");
      for (const [char, target] of this.node(state).next) {
        queue.push(target);
        let fallback = this.node(state).fail;
        while (fallback && !this.node(fallback).next.has(char))
          fallback = this.node(fallback).fail;
        const fail = this.node(fallback).next.get(char) ?? 0;
        this.node(target).fail = fail;
        this.node(target).output.push(...this.node(fail).output);
      }
    }
  }
  fold(char) {
    return this.options.caseInsensitive === false ? char : char.toLowerCase();
  }
  node(index) {
    const node = this.nodes[index];
    if (!node)
      throw new Error("Invalid trie.");
    return node;
  }
  findMatches(text) {
    if (text.length > 1048576)
      throw new RangeError("Text limit exceeded.");
    const chars = Array.from(text);
    const offsets = [0];
    for (const char of chars)
      offsets.push((offsets.at(-1) ?? 0) + char.length);
    const best = new Map;
    let state = 0, candidates = 0;
    for (let i = 0;i < chars.length; i++) {
      const raw = chars[i];
      if (raw === undefined)
        continue;
      const char = this.fold(raw);
      while (state && !this.node(state).next.has(char))
        state = this.node(state).fail;
      state = this.node(state).next.get(char) ?? 0;
      for (const id of this.node(state).output) {
        if (++candidates > 1e5)
          throw new RangeError("Match budget exceeded.");
        const term = this.terms[id];
        if (!term)
          throw new Error("Invalid term.");
        const start = i + 1 - term.length;
        if (this.options.wholeWords !== false && (word(term[0]) && word(chars[start - 1]) || word(term.at(-1)) && word(chars[i + 1])))
          continue;
        best.set(start, Math.max(best.get(start) ?? 0, i + 1));
      }
    }
    const result = [];
    for (let i = 0;i < chars.length; ) {
      const end = best.get(i);
      if (end === undefined) {
        i++;
        continue;
      }
      const startOffset = offsets[i], endOffset = offsets[end];
      if (startOffset === undefined || endOffset === undefined)
        throw new Error("Invalid offset.");
      result.push({ start: startOffset, end: endOffset });
      i = end;
    }
    return result;
  }
}

// src/shield/stream.ts
class RestoreParser {
  vault;
  pending = "";
  prefixes = new Set;
  constructor(vault, limit = 256) {
    this.vault = vault;
    if (!Number.isInteger(limit) || limit < 8 || limit > 4096) {
      throw new RangeError("maxBufferSize must be an integer between 8 and 4096.");
    }
    for (const key of vault.keys()) {
      if (!/^\[[A-Z_]+_\d+\]$/.test(key) || key.length > limit) {
        throw new RangeError("Map keys must be supported placeholders fitting maxBufferSize.");
      }
      for (let i = 1;i < key.length; i++)
        this.prefixes.add(key.slice(0, i));
    }
  }
  push(chunk) {
    if (this.prefixes.size === 0)
      return chunk;
    let out = "";
    for (const char of chunk) {
      const candidate = this.pending + char;
      const original = this.vault.get(candidate);
      if (original !== undefined) {
        out += original;
        this.pending = "";
      } else if (this.prefixes.has(candidate)) {
        this.pending = candidate;
      } else {
        out += this.pending;
        this.pending = "";
        if (this.prefixes.has(char))
          this.pending = char;
        else
          out += char;
      }
    }
    return out;
  }
  finish() {
    const tail = this.pending;
    this.pending = "";
    return tail;
  }
  clear() {
    this.pending = "";
    this.prefixes.clear();
  }
}
function managedTransform(transformer, cleanup, signal) {
  const native = new TransformStream(transformer);
  const reader = native.readable.getReader();
  const writer = native.writable.getWriter();
  let ended = false;
  let outputController;
  let writableController;
  const end = () => {
    if (ended)
      return;
    ended = true;
    signal?.removeEventListener("abort", abort);
    writableController?.signal.removeEventListener("abort", writableAbort);
    cleanup();
  };
  const abort = () => {
    const reason = signal?.reason ?? new Error("Stream aborted.");
    outputController?.error(reason);
    end();
    Promise.allSettled([reader.cancel(reason), writer.abort(reason)]);
  };
  const writableAbort = () => {
    const reason = writableController?.signal.reason ?? new Error("Stream aborted.");
    outputController?.error(reason);
    end();
    Promise.allSettled([reader.cancel(reason), writer.abort(reason)]);
  };
  const readable = new ReadableStream({
    start(controller) {
      outputController = controller;
    },
    async pull(controller) {
      try {
        const result = await reader.read();
        if (result.done) {
          end();
          controller.close();
        } else
          controller.enqueue(result.value);
      } catch (error) {
        end();
        controller.error(error);
      }
    },
    async cancel(reason) {
      end();
      await Promise.allSettled([reader.cancel(reason), writer.abort(reason)]);
    }
  }, { highWaterMark: 0 });
  const writable = new WritableStream({
    start(controller) {
      writableController = controller;
      controller.signal.addEventListener("abort", writableAbort, { once: true });
    },
    async write(chunk) {
      if (ended)
        throw new Error("Stream has terminated.");
      try {
        await writer.write(chunk);
      } catch (error) {
        end();
        throw error;
      }
    },
    async close() {
      try {
        await writer.close();
      } finally {
        end();
      }
    },
    async abort(reason) {
      end();
      await writer.abort(reason);
    }
  });
  signal?.addEventListener("abort", abort, { once: true });
  if (signal?.aborted)
    abort();
  return { readable, writable };
}
function createUnshieldStream(vault, options = {}) {
  const parser = new RestoreParser(vault, options.maxBufferSize);
  return managedTransform({
    transform(chunk, controller) {
      const text = parser.push(chunk);
      if (text)
        controller.enqueue(text);
    },
    flush(controller) {
      const tail = parser.finish();
      if (tail)
        controller.enqueue(tail);
    }
  }, () => {
    parser.clear();
    if (options.clearVaultOnTerminate)
      vault.clear();
  }, options.signal);
}

// src/shield/session.ts
function createMaskSession(reservedTexts, options = {}, seed) {
  const reserved = reservedTexts.map(normalize).join(`
`);
  if (reserved.length > 1048576)
    throw new RangeError("Request text limit exceeded.");
  const matcher = new CustomTermMatcher(options.customTerms ?? [], options);
  const vault = new Map, reverse = new Map;
  const counts = {};
  const counters = {};
  const used = new Set;
  const categoryOf = (key) => /^\[([A-Z_]+)_(\d+)\]$/.exec(key);
  for (const [key, value] of seed ?? []) {
    const parts = categoryOf(key);
    if (!parts || vault.size >= 1e4)
      throw new RangeError("Invalid seed.");
    const category = parts[1];
    vault.set(key, value);
    reverse.set(value, key);
    counters[category] = Math.max(counters[category] ?? 0, Number(parts[2]));
  }
  const count = (key, fallback) => {
    if (used.has(key))
      return;
    used.add(key);
    const category = categoryOf(key)?.[1] ?? fallback;
    counts[category] = (counts[category] ?? 0) + 1;
  };
  let active = true;
  const guard = () => {
    if (!active)
      throw new Error("Shield session has been cleared.");
  };
  const token = (value, category) => {
    const known = reverse.get(value);
    if (known !== undefined) {
      count(known, category);
      return known;
    }
    if (vault.size >= 1e4)
      throw new RangeError("Placeholder limit exceeded.");
    let n = counters[category] ?? 0, key;
    do {
      key = `[${category}_${++n}]`;
    } while (reserved.includes(key) || vault.has(key));
    counters[category] = n;
    count(key, category);
    vault.set(key, value);
    reverse.set(value, key);
    return key;
  };
  return {
    counts,
    mask(text) {
      guard();
      let masked = normalize(text);
      if (masked.length > 1048576)
        throw new RangeError("Text limit exceeded.");
      for (const d of options.detectors ?? DEFAULT_DETECTORS) {
        masked = replaceDetector(masked, d, (value) => token(value, d.category));
      }
      masked = masked.split(/(\[[A-Z_]+_\d+\])/g).map((segment) => {
        if (/^\[[A-Z_]+_\d+\]$/.test(segment))
          return segment;
        let out = "", cursor = 0;
        for (const match of matcher.findMatches(segment)) {
          out += segment.slice(cursor, match.start) + token(segment.slice(match.start, match.end), "TERM");
          cursor = match.end;
        }
        return out + segment.slice(cursor);
      }).join("");
      return masked;
    },
    restore(text) {
      guard();
      return text.replace(/\[[A-Z_]+_\d+\]/g, (key) => vault.get(key) ?? key);
    },
    parser() {
      guard();
      return new RestoreParser(vault);
    },
    createRestoreStream(options = {}) {
      guard();
      if (options.clearVaultOnTerminate)
        throw new TypeError("Use session.clear().");
      return createUnshieldStream(vault, options);
    },
    clear() {
      active = false;
      vault.clear();
      reverse.clear();
      used.clear();
    }
  };
}

// src/shield/facade.ts
function shield2(text, options = DEFAULT_DETECTORS) {
  if (Array.isArray(options))
    return shield(text, options);
  const session = createMaskSession([text], options);
  try {
    const masked = session.mask(text);
    const map = new Map;
    for (const token of masked.match(/\[[A-Z_]+_\d+\]/g) ?? []) {
      const original = session.restore(token);
      if (original !== token)
        map.set(token, original);
    }
    return { masked, map, counts: session.counts };
  } finally {
    session.clear();
  }
}
// src/server.ts
import { randomBytes } from "node:crypto";

// src/shield/tool-calls.ts
function transformSerializedJson(raw, transform, options = {}) {
  if (raw.length > 1048576)
    throw new RangeError("JSON text limit exceeded.");
  JSON.parse(raw);
  let depth = 0, strings = 0;
  const maxDepth = options.maxDepth ?? 64;
  if (!Number.isInteger(maxDepth) || maxDepth < 1 || maxDepth > 128)
    throw new RangeError("Invalid JSON depth.");
  let out = "", cursor = 0;
  for (let i = 0;i < raw.length; i++) {
    const char = raw[i];
    if (char === "{" || char === "[") {
      if (++depth > maxDepth)
        throw new RangeError("JSON depth exceeded.");
    } else if (char === "}" || char === "]")
      depth--;
    else if (char === '"') {
      const start = i++;
      for (;i < raw.length; i++) {
        if (raw[i] === "\\")
          i++;
        else if (raw[i] === '"')
          break;
      }
      if (++strings > 50000)
        throw new RangeError("JSON string budget exceeded.");
      let next = i + 1;
      while (/\s/.test(raw[next] ?? "") && next < raw.length)
        next++;
      if (raw[next] !== ":") {
        const literal = raw.slice(start, i + 1);
        const value = JSON.parse(literal);
        if (typeof value !== "string")
          throw new TypeError("Invalid string.");
        const masked = transform(value);
        out += raw.slice(cursor, start) + (masked === value ? literal : JSON.stringify(masked));
        cursor = i + 1;
      }
    }
  }
  return out + raw.slice(cursor);
}

// src/masking.ts
var TERM_LIMITS = { count: 1000, length: 256 };
function customTerms(value) {
  if (value === undefined)
    return;
  if (!Array.isArray(value) || value.length > TERM_LIMITS.count)
    throw new TypeError("Invalid terms.");
  const terms = [];
  for (const item of value) {
    if (typeof item !== "string" || item.length < 1 || item.length > TERM_LIMITS.length)
      throw new TypeError("Invalid term.");
    terms.push(item);
  }
  return terms;
}
var PLACEHOLDER_STYLES = ["tag", "safe"];
var TAG = /\[([A-Z_]+)_(\d+)\]/g;
var SAFE = /(?<![A-Za-z0-9_])PA_([A-Z][A-Z_]*)_(\d{3,})(@example\.invalid)?(?![A-Za-z0-9_])/g;
var wordChar = (char) => char !== undefined && /[A-Za-z0-9_]/.test(char);
var tagOf = (category, digits) => String(Number(digits)).padStart(3, "0") === digits ? `[${category}_${Number(digits)}]` : undefined;
function toSafe(text, known) {
  return text.replace(TAG, (tag, category, n, offset, whole) => {
    if (!known(tag) || wordChar(whole[offset - 1]) || wordChar(whole[offset + tag.length]))
      return tag;
    return `PA_${category}_${n.padStart(3, "0")}${category === "EMAIL" ? "@example.invalid" : ""}`;
  });
}
function fromSafe(text, known) {
  return text.replace(SAFE, (match, category, digits, suffix) => {
    const tag = tagOf(category, digits);
    if (tag === undefined || !known(tag))
      return match;
    return category === "EMAIL" ? tag : tag + (suffix ?? "");
  });
}
function placeholderLiterals(text, known) {
  const found = new Set;
  for (const match of text.matchAll(TAG))
    if (!known(match[0]))
      found.add(match[0]);
  for (const match of text.matchAll(SAFE)) {
    const tag = tagOf(match[1] ?? "", match[2] ?? "");
    if (tag !== undefined && !known(tag))
      found.add(tag);
  }
  return [...found];
}
function maskWith(rewrite, terms, context) {
  const reserved = [...context?.reserved ?? []];
  rewrite((value) => {
    reserved.push(value);
    return value;
  });
  const session = createMaskSession(reserved, terms === undefined ? {} : { customTerms: terms }, context?.seed);
  const seeded = (tag) => context?.seed?.has(tag) ?? false;
  try {
    const map = new Map;
    const masked = rewrite((value) => {
      const result = session.mask(context === undefined ? value : fromSafe(value, seeded));
      for (const token of result.match(/\[[A-Z_]+_\d+\]/g) ?? []) {
        const original = session.restore(token);
        if (original !== token)
          map.set(token, original);
      }
      return context?.style === "safe" ? toSafe(result, (tag) => map.has(tag)) : result;
    });
    return { masked, map, counts: session.counts };
  } finally {
    session.clear();
  }
}
function maskInput(source, json, terms, context) {
  if (context !== undefined)
    return maskWith((transform) => json ? transformSerializedJson(source, transform) : transform(source), terms, context);
  if (!json)
    return terms === undefined ? shield2(source) : shield2(source, { customTerms: terms });
  return maskWith((transform) => transformSerializedJson(source, transform), terms);
}

// src/file.ts
import { closeSync, constants, fstatSync, lstatSync, openSync, readSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { extname, isAbsolute, join, parse, relative, resolve, sep } from "node:path";
var FILE_LIMITS = { bytes: 1e6, path: 4096, cells: 200000, lines: 50000 };

class FileError extends Error {
}
function workspaceRoot(directory) {
  let root;
  try {
    root = realpathSync(resolve(directory));
  } catch {
    throw new FileError("Project directory not found.");
  }
  if (!lstatSync(root).isDirectory())
    throw new FileError("Project directory not found.");
  let home = "";
  try {
    home = realpathSync(homedir());
  } catch {}
  if (root === parse(root).root || root === home)
    throw new FileError("File tools need a project directory. Start the server with --root <directory>.");
  return root;
}
function readWorkspaceFile(root, path) {
  if (path.length < 1 || path.length > FILE_LIMITS.path || path.includes("\x00"))
    throw new FileError("Invalid path.");
  const target = resolve(root, path);
  const inside = relative(root, target);
  if (inside === "" || inside === ".." || inside.startsWith(".." + sep) || isAbsolute(inside))
    throw new FileError("Path is outside the project directory.");
  let current = root;
  for (const part of inside.split(sep)) {
    current = join(current, part);
    let link;
    try {
      link = lstatSync(current).isSymbolicLink();
    } catch {
      throw new FileError("File not found.");
    }
    if (link)
      throw new FileError("Symbolic links are not read.");
  }
  let fd;
  try {
    fd = openSync(target, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  } catch {
    throw new FileError("File could not be opened.");
  }
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile())
      throw new FileError("Not a regular file.");
    if (stat.size > FILE_LIMITS.bytes)
      throw new FileError("File exceeds the 1 MB limit.");
    const chunks = [];
    let bytes = 0;
    while (true) {
      const chunk = Buffer.alloc(65536);
      const size = readSync(fd, chunk, 0, chunk.length, null);
      if (size === 0)
        break;
      bytes += size;
      if (bytes > FILE_LIMITS.bytes)
        throw new FileError("File exceeds the 1 MB limit.");
      chunks.push(chunk.subarray(0, size));
    }
    const data = Buffer.concat(chunks);
    if (data.includes(0))
      throw new FileError("File is not UTF-8 text.");
    let text;
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(data);
    } catch {
      throw new FileError("File is not UTF-8 text.");
    }
    return { text, bytes, extension: extname(target).toLowerCase() };
  } finally {
    closeSync(fd);
  }
}
var FORMATS = { ".json": "json", ".jsonl": "jsonl", ".ndjson": "jsonl", ".csv": "csv", ".tsv": "tsv", ".tab": "tsv" };
function formatOf(extension) {
  return FORMATS[extension] ?? "text";
}
function csvDelimiter(raw) {
  const counts = new Map([[",", 0], [";", 0], ["\t", 0], ["|", 0]]);
  let quoted = false, seen = false;
  for (let i = 0;i < raw.length && i < 65536; i++) {
    const char = raw[i] ?? "";
    if (char === '"')
      quoted = !quoted;
    else if (!quoted && (char === `
` || char === "\r")) {
      if (seen)
        break;
    } else {
      seen = true;
      if (!quoted && counts.has(char))
        counts.set(char, (counts.get(char) ?? 0) + 1);
    }
  }
  let best = ",", most = 0;
  for (const [char, count] of counts)
    if (count > most) {
      best = char;
      most = count;
    }
  return best;
}
function transformCsv(raw, delimiter, transform) {
  let out = "", cursor = 0, i = 0, cells = 0;
  const ends = (index) => index >= raw.length || raw[index] === delimiter || raw[index] === `
` || raw[index] === "\r";
  const quote = (value) => '"' + value.replace(/"/g, '""') + '"';
  while (i < raw.length) {
    if (raw[i] === `
` || raw[i] === "\r") {
      i++;
      continue;
    }
    while (true) {
      if (++cells > FILE_LIMITS.cells)
        throw new RangeError("Cell budget exceeded.");
      const start = i;
      if (raw[i] === '"') {
        i++;
        while (i < raw.length && (raw[i] !== '"' || raw[i + 1] === '"'))
          i += raw[i] === '"' ? 2 : 1;
        if (i >= raw.length)
          throw new SyntaxError("Unterminated quoted cell.");
        i++;
        if (!ends(i))
          throw new SyntaxError("Text after closing quote.");
        const value = raw.slice(start + 1, i - 1).replace(/""/g, '"');
        const next = transform(value);
        if (next !== value) {
          out += raw.slice(cursor, start) + quote(next);
          cursor = i;
        }
      } else {
        while (!ends(i))
          i++;
        const value = raw.slice(start, i);
        const next = transform(value);
        if (next !== value) {
          const unsafe = next.includes(delimiter) || /[\r\n]/.test(next) || next.includes('"') && !value.includes('"');
          out += raw.slice(cursor, start) + (unsafe ? quote(next) : next);
          cursor = i;
        }
      }
      if (raw[i] !== delimiter)
        break;
      i++;
      if (i >= raw.length) {
        cells++;
        break;
      }
    }
  }
  return out + raw.slice(cursor);
}
function csvShape(raw, delimiter) {
  const shape = [];
  let i = 0;
  while (i < raw.length) {
    if (raw[i] === `
` || raw[i] === "\r") {
      i++;
      continue;
    }
    let cells = 0;
    while (true) {
      cells++;
      if (raw[i] === '"') {
        i++;
        while (i < raw.length && (raw[i] !== '"' || raw[i + 1] === '"'))
          i += raw[i] === '"' ? 2 : 1;
        i++;
      }
      while (i < raw.length && raw[i] !== delimiter && raw[i] !== `
` && raw[i] !== "\r")
        i++;
      if (raw[i] !== delimiter)
        break;
      i++;
      if (i >= raw.length) {
        cells++;
        break;
      }
    }
    shape.push(cells);
  }
  return shape;
}
function transformJsonLines(raw, transform) {
  const lines = raw.split(`
`);
  if (lines.length > FILE_LIMITS.lines)
    throw new RangeError("Line budget exceeded.");
  return lines.map((line) => {
    const carriage = line.endsWith("\r");
    const body = carriage ? line.slice(0, -1) : line;
    return body.trim() === "" ? line : transformSerializedJson(body, transform) + (carriage ? "\r" : "");
  }).join(`
`);
}
function maskFileText(text, extension, terms, context) {
  const format = formatOf(extension);
  if (format !== "text") {
    try {
      if (format === "json")
        return { ...maskWith((transform) => transformSerializedJson(text, transform), terms, context), format, fallback: false };
      if (format === "jsonl")
        return { ...maskWith((transform) => transformJsonLines(text, transform), terms, context), format, fallback: false };
      const delimiter = format === "tsv" ? "\t" : csvDelimiter(text);
      const result = maskWith((transform) => transformCsv(text, delimiter, transform), terms, context);
      const before = csvShape(text, delimiter), after = csvShape(result.masked, delimiter);
      if (before.length !== after.length || before.some((cells, row) => cells !== after[row])) {
        result.map.clear();
        throw new FileError("Table structure check failed.");
      }
      return { ...result, format, fallback: false };
    } catch (error) {
      if (error instanceof FileError)
        throw error;
    }
  }
  try {
    return { ...maskWith((transform) => transform(text), terms, context), format: "text", fallback: format !== "text" };
  } catch (error) {
    if (error instanceof RangeError && error.message === "Placeholder limit exceeded.")
      throw new FileError("File has more than 10,000 distinct detected values.");
    throw error;
  }
}

// src/server.ts
var VERSION = "0.3.0";
var LIMITS = { sessionTtlMs: 60 * 60 * 1000, sessions: 500, text: 1e6, restored: 2000000, storedCharacters: 8000000, reservedCharacters: 32768 };
var MAX_RPC_CHARACTERS = LIMITS.text * 6 + 16384;

class LimitError extends Error {
}
var sessions = new Map;
var storedCharacters = 0;
function remove(id) {
  const session = sessions.get(id);
  if (session) {
    clearTimeout(session.timer);
    storedCharacters -= session.size;
    session.map.clear();
    session.reserved.clear();
    sessions.delete(id);
  }
}
function prune() {
  for (const [id, session] of sessions)
    if (session.expires <= Date.now())
      remove(id);
}
function clearSessions() {
  for (const id of sessions.keys())
    remove(id);
}
var startupTerms = [];
function configureTerms(terms) {
  startupTerms = customTerms([...terms]) ?? [];
}
function parseTermsFile(content) {
  const terms = [...new Set(content.replace(/^\uFEFF/, "").split(/\r?\n/).map((line) => line.trim()).filter((line) => line !== "" && !line.startsWith("#")))];
  try {
    return customTerms(terms) ?? [];
  } catch {
    throw new FileError("Terms file must hold at most 1,000 terms of 1–256 characters, one per line.");
  }
}
var files = { root: undefined };
function configureFiles(options) {
  const root = options.root === undefined ? undefined : workspaceRoot(options.root);
  files.root = options.enabled === false ? undefined : root;
}
function object(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function text(value, field, max = LIMITS.text) {
  if (typeof value !== "string" || value.length > max)
    throw new Error(`Invalid field: ${field}.`);
  return value;
}
var PLACEHOLDER = /\[[A-Z_]+_\d+\]/g;
function restoreBounded(source, map, budget, json) {
  const value = fromSafe(source, (tag) => map.has(tag));
  let growth = 0;
  for (const match of value.matchAll(PLACEHOLDER)) {
    const original = map.get(match[0]);
    if (original !== undefined)
      growth += original.length - match[0].length;
    if (budget.used + growth > LIMITS.restored)
      throw new LimitError("Restored output exceeds the size limit.");
  }
  const restored = unshield(value, map);
  budget.used += json ? JSON.stringify(restored).length - 2 - source.length : growth + value.length - source.length;
  if (budget.used > LIMITS.restored)
    throw new LimitError("Restored output exceeds the size limit.");
  return restored;
}
var summary = (counts) => Object.entries(counts).map(([key, count]) => `${key}: ${count}`).join(", ") || "none";
var termsSchema = { type: "array", maxItems: TERM_LIMITS.count, items: { type: "string", minLength: 1, maxLength: TERM_LIMITS.length }, description: "Optional extra literal terms for this call only, e.g. project code names or client names. They are added to the built-in detectors, never used instead of them; omit the field to use the built-in detectors alone. Up to 1000 terms of 1–256 UTF-16 code units each, matched as whole words, case-insensitively; no regular expressions. Matches are reported under the category TERM (placeholders [TERM_n] when masking); built-in detections take priority. The term list is not kept after the call. Terms the operator loaded at server start (--terms-file) apply in addition; both lists together may hold at most 1000 terms." };
var continueSchema = { type: "string", maxLength: 64, description: "Optional. The `session_id` of an earlier mask_text, mask_json or mask_file result of this server process. The call then continues that session instead of starting a new one: a value that was masked before keeps its placeholder, new values receive the next numbers, and the same session_id is returned. The 60-minute lifetime still counts from the first call and is not extended. An unknown, expired or cleared id returns the error `Unknown or expired session.`; no new session is started in its place. Omit the field to start a new session." };
var styleSchema = { type: "string", enum: [...PLACEHOLDER_STYLES], description: "Optional placeholder form for this call. `tag` (default): [CATEGORY_n], e.g. [EMAIL_1]. `safe`: bracket-free placeholders for YAML, SQL, URLs or unquoted fields where square brackets change the meaning: PA_CATEGORY_00n, e.g. PA_IBAN_001, and PA_EMAIL_001@example.invalid for e-mail addresses (reserved, undeliverable domain). A placeholder that directly touches a letter, digit or underscore keeps the bracket form so that it stays restorable. Both forms are restored with the same session_id." };
var sessionNote = "The session_id is 32 hexadecimal characters, valid only in this local server process and expires at most 60 minutes after creation; it ends earlier when the process exits, when clear_session is called for it or when memory limits (500 sessions, 8,000,000 stored characters) evict the oldest session. Keep it unchanged to restore the placeholders. Pass it as `session_id` to a later mask call to keep the same placeholders for the same values across calls; without it every call starts its own numbering.";
var maskResult = 'Returns one JSON object, identical in the text content and in structuredContent: `masked` (the input with every detected value replaced by a placeholder of the form [CATEGORY_n], e.g. [EMAIL_1] or [IBAN_1]; the same value receives the same placeholder within one call and, when `session_id` is passed, within that session; `placeholder_style: "safe"` returns bracket-free placeholders instead), `session_id` and `counts` (distinct masked values of this call per category). The placeholder-to-original mapping is never returned.';
var scanResult = "Returns the text `Detected: CATEGORY: n, …` (or `No known pattern found`) and structuredContent with `counts` (distinct detected values per category) and `clean` (true when nothing was detected). No placeholders, no session_id and no stored mapping, so there is nothing to restore.";
var patternNote = "Detection is pattern-based (e-mail addresses, phone numbers, IBANs, Swiss AHV numbers, card numbers, names after a title, database URLs, API keys, private keys and similar secrets): values that match no pattern stay unmasked, and this tool does not intercept anything automatically.";
var pathSchema = { type: "string", minLength: 1, maxLength: FILE_LIMITS.path, description: "File path relative to the project directory the server was started with (--root), e.g. `data/customers.csv`. Paths outside it, symbolic links, directories, non-UTF-8 files and files above 1 MB are refused with an error; nothing is listed or written." };
var TOOLS = [
  {
    name: "mask_text",
    description: `Replaces sensitive values in free-form text with reversible placeholders, entirely in this local process. Use it for prose, logs, code or .env-style text you already hold as a string and want to pass on without the original values. Use mask_json instead when the input is serialized JSON that must stay valid, mask_file (when offered) for a project file you have not read yet, and scan_text when you only need to know whether anything would be detected. ${patternNote} ${maskResult} Invisible characters are removed and full-width characters folded, so \`masked\` can differ slightly from the input outside the placeholders. Inputs above 1,000,000 characters and results that would exceed that size are refused with an error; split the text. ${sessionNote} Pass \`masked\` (or a model answer that still contains the placeholders) with the session_id to restore_text.`,
    inputSchema: { type: "object", properties: { text: { type: "string", maxLength: LIMITS.text, description: "Plaintext to mask, at most 1,000,000 characters; an empty string is accepted. Only this text is processed and the package itself makes no network calls. The calling client may already have received the input." }, custom_terms: termsSchema, session_id: continueSchema, placeholder_style: styleSchema }, required: ["text"], additionalProperties: false },
    annotations: { title: "Mask text", readOnlyHint: true, destructiveHint: false, idempotentHint: false, openWorldHint: false }
  },
  {
    name: "scan_text",
    description: `Checks free-form text for sensitive values and reports only how many were found per category, never the values themselves. Use it to decide whether text needs masking or to check for known patterns before sharing it; use mask_text when you need the masked text back, scan_json for serialized JSON and scan_file (when offered) for a project file. ${scanResult} ${patternNote} \`clean: true\` therefore means no known pattern matched, not that the text is free of secrets.`,
    inputSchema: { type: "object", properties: { text: { type: "string", maxLength: LIMITS.text, description: "Plaintext to scan, at most 1,000,000 characters. The response contains categories and counts, not matched values." }, custom_terms: termsSchema }, required: ["text"], additionalProperties: false },
    annotations: { title: "Scan text", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
  },
  {
    name: "restore_text",
    description: "Puts the original values back into text that contains placeholders from an earlier mask_text or mask_file call of this server process. Use it only when the caller is meant to see the originals again, typically for the final answer; use restore_json instead when the text is JSON, because only that tool escapes restored values so the JSON stays valid. Requires the session_id returned by the masking call. Returns the restored text as plain text content, without structuredContent. Both placeholder forms are restored ([CATEGORY_n] and the bracket-free PA_CATEGORY_00n). Placeholders unknown to the session are left unchanged; an unknown, expired, cleared or evicted session_id returns the error `Unknown or expired session.`, and output above 2,000,000 characters is refused. Nothing is modified and the session stays usable until it expires or is cleared with clear_session. WARNING: the output contains originals visible to the calling client and potentially its model. For exclusively local restoration, use the Shield library outside the model context.",
    inputSchema: { type: "object", properties: { text: { type: "string", maxLength: LIMITS.text, description: "Text containing placeholders ([CATEGORY_n] or PA_CATEGORY_00n) from an earlier mask_text or mask_file result, e.g. the `masked` value or a model answer that reuses the placeholders; at most 1,000,000 characters." }, session_id: { type: "string", maxLength: 64, description: "The `session_id` from that masking result (32 hexadecimal characters), passed unchanged; valid only in the local process, expires at most 60 minutes after creation." } }, required: ["text", "session_id"], additionalProperties: false },
    annotations: { title: "Restore originals", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
  },
  {
    name: "clear_session",
    description: "Removes one masking session from this local server process immediately: its placeholder-to-original mapping is dropped and its expiry timer cancelled. Use it when the work that needed restoration is finished, so that originals are not held for the rest of the 60 minutes; call restore_text or restore_json first if the originals are still needed, because afterwards the placeholders of that session can no longer be restored. Returns the text `Session cleared.` or `Unknown or expired session; nothing to clear.` and structuredContent with `cleared` (true or false); never a value or a placeholder. Other sessions are not affected and no file is touched. Dropping the references does not guarantee physical memory erasure in JavaScript.",
    inputSchema: { type: "object", properties: { session_id: { type: "string", maxLength: 64, description: "The `session_id` of the masking session to remove (32 hexadecimal characters), passed unchanged." } }, required: ["session_id"], additionalProperties: false },
    annotations: { title: "Clear a masking session", readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false }
  }
];
var JSON_TOOLS = [
  {
    name: "mask_json",
    description: `Replaces sensitive values inside the string values of a serialized JSON document with reversible placeholders, entirely in this local process, and returns JSON with the same structure. Use it for API payloads, tool arguments or records that must remain valid JSON; use mask_text for anything that is not JSON, mask_file (when offered) for a .json or .jsonl project file, and scan_json when you only need counts. Keys, numbers, booleans, whitespace and nesting stay byte-for-byte unchanged and are therefore not protected: do not rely on it for secrets in keys or numbers. ${patternNote} ${maskResult} Here \`masked\` is itself a serialized JSON string. Invalid JSON, more than 64 nesting levels, more than 50,000 strings or more than 1,000,000 characters are refused with an error. ${sessionNote} Restore with restore_json so that restored values are escaped correctly.`,
    inputSchema: { type: "object", properties: { json: { type: "string", maxLength: LIMITS.text, description: 'The JSON document as one serialized string (e.g. `{"email":"a@example.com"}`), not a JSON object; at most 1,000,000 characters. Only string values are masked. Do not place secrets in keys or numbers.' }, custom_terms: termsSchema, session_id: continueSchema, placeholder_style: styleSchema }, required: ["json"], additionalProperties: false },
    annotations: { title: "Mask JSON values", readOnlyHint: true, destructiveHint: false, idempotentHint: false, openWorldHint: false }
  },
  {
    name: "restore_json",
    description: "Puts the original values back into serialized JSON whose string values contain placeholders from an earlier mask_json (or JSON mask_file) call of this server process, escaping each restored value so the result stays valid JSON. Use it only when the caller is meant to see the originals again; use restore_text for anything that is not JSON. Requires the session_id returned by the masking call. Returns the restored JSON as plain text content, without structuredContent; keys, numbers and structure are unchanged. Both placeholder forms are restored ([CATEGORY_n] and the bracket-free PA_CATEGORY_00n). Placeholders unknown to the session are left unchanged; invalid JSON is refused, an unknown, expired, cleared or evicted session_id returns the error `Unknown or expired session.`, and output above 2,000,000 characters is refused. Nothing is modified and the session stays usable until it expires or is cleared with clear_session. WARNING: originals become visible to the calling client and potentially its model.",
    inputSchema: { type: "object", properties: { json: { type: "string", maxLength: LIMITS.text, description: "Valid serialized JSON, as one string, whose string values contain placeholders ([CATEGORY_n] or PA_CATEGORY_00n); at most 1,000,000 characters. Keys and numbers stay unchanged." }, session_id: { type: "string", maxLength: 64, description: "The `session_id` from the masking result (32 hexadecimal characters), passed unchanged; valid only in the local process, expires at most 60 minutes after creation." } }, required: ["json", "session_id"], additionalProperties: false },
    annotations: { title: "Restore JSON originals", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
  },
  {
    name: "scan_json",
    description: `Checks the string values of a serialized JSON document for sensitive values and reports only how many were found per category, never the values themselves. Use it to decide whether a payload needs masking; use mask_json when you need the masked JSON back, scan_text for anything that is not JSON and scan_file (when offered) for a project file. Keys and numbers are not inspected; invalid JSON is refused with an error. ${scanResult} ${patternNote} \`clean: true\` therefore means no known pattern matched, not that the document is free of secrets.`,
    inputSchema: { type: "object", properties: { json: { type: "string", maxLength: LIMITS.text, description: "The JSON document as one serialized string, not a JSON object; at most 1,000,000 characters. The response contains categories and counts, not matched values." }, custom_terms: termsSchema }, required: ["json"], additionalProperties: false },
    annotations: { title: "Scan JSON values", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
  }
];
var FILE_TOOLS = [
  {
    name: "mask_file",
    description: `Reads one local UTF-8 text file inside the server's project directory and returns its content with sensitive values replaced by reversible placeholders; the file is never modified and originals are not returned. Use it instead of reading the file directly when its content should reach you only in masked form; use mask_text or mask_json for content you already hold as a string, and scan_file when you only need counts. CSV/TSV cells and JSON or JSON Lines string values are masked individually so that columns, keys and numbers keep their structure; other files, and files that do not parse in the format of their extension, are masked as plain text; in that second case the result also carries \`format_fallback: true\`, which means the structure the extension suggests was not kept. ${patternNote} Undetected values in the file therefore reach the caller unmasked. ${maskResult} The object also carries \`format\` (\`text\`, \`csv\`, \`tsv\`, \`json\` or \`jsonl\`, as actually applied), \`bytes\` and \`lines\`. ${sessionNote} Restore with restore_json when \`format\` is \`json\`, otherwise with restore_text.`,
    inputSchema: { type: "object", properties: { path: pathSchema, custom_terms: termsSchema, session_id: continueSchema, placeholder_style: styleSchema }, required: ["path"], additionalProperties: false },
    annotations: { title: "Mask a project file", readOnlyHint: true, destructiveHint: false, idempotentHint: false, openWorldHint: false }
  },
  {
    name: "scan_file",
    description: `Reads one local UTF-8 text file inside the server's project directory and reports only how many sensitive values were found per category, never file content or matched values; the file is never modified. Use it to check a file before reading or sharing it; use mask_file when you need the masked content, and scan_text or scan_json for content you already hold as a string. ${scanResult} structuredContent also carries \`format\` (\`text\`, \`csv\`, \`tsv\`, \`json\` or \`jsonl\`), \`bytes\` and \`lines\`, plus \`format_fallback: true\` when the file did not parse in the format of its extension and was read as plain text. ${patternNote} \`clean: true\` therefore means no known pattern matched, not that the file is free of secrets.`,
    inputSchema: { type: "object", properties: { path: pathSchema, custom_terms: termsSchema }, required: ["path"], additionalProperties: false },
    annotations: { title: "Scan a project file", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
  }
];
var ALL_TOOLS = [...TOOLS, ...JSON_TOOLS, ...FILE_TOOLS];
function activeTools() {
  return files.root !== undefined ? ALL_TOOLS : [...TOOLS, ...JSON_TOOLS];
}
var failure = (message) => ({ isError: true, content: [{ type: "text", text: message }] });
var SPECS = {
  mask_text: { field: "text", mode: "mask" },
  scan_text: { field: "text", mode: "scan" },
  restore_text: { field: "text", mode: "restore" },
  mask_json: { field: "json", mode: "mask" },
  scan_json: { field: "json", mode: "scan" },
  restore_json: { field: "json", mode: "restore" },
  mask_file: { field: "path", mode: "mask" },
  scan_file: { field: "path", mode: "scan" }
};
function callTool(name, input) {
  prune();
  if (name === "clear_session") {
    const id = object(input) && Object.keys(input).every((key) => key === "session_id") ? input["session_id"] : undefined;
    if (typeof id !== "string" || id.length > 64)
      return failure("Invalid tool arguments.");
    const cleared = sessions.has(id);
    remove(id);
    return { content: [{ type: "text", text: cleared ? "Session cleared." : "Unknown or expired session; nothing to clear." }], structuredContent: { cleared } };
  }
  const spec = Object.hasOwn(SPECS, name) ? SPECS[name] : undefined;
  const root = files.root;
  if (!spec || spec.field === "path" && root === undefined)
    return failure("Unknown tool.");
  const { field, mode } = spec;
  const fields = mode === "restore" ? [field, "session_id"] : mode === "mask" ? [field, "custom_terms", "session_id", "placeholder_style"] : [field, "custom_terms"];
  if (!object(input) || Object.keys(input).some((key) => !fields.includes(key)))
    return failure("Invalid tool arguments.");
  try {
    const source = text(input[field], field, field === "path" ? FILE_LIMITS.path : LIMITS.text);
    if (mode === "restore") {
      const session = sessions.get(text(input["session_id"], "session_id", 64));
      if (!session)
        return failure("Unknown or expired session.");
      const budget = { used: source.length };
      const restored = field === "json" ? transformSerializedJson(source, (value) => restoreBounded(value, session.map, budget, true)) : restoreBounded(source, session.map, budget, false);
      return { content: [{ type: "text", text: restored }] };
    }
    const own = customTerms(input["custom_terms"]);
    if (startupTerms.length + (own?.length ?? 0) > TERM_LIMITS.count)
      throw new LimitError("Terms loaded at start and custom_terms together exceed 1,000 terms.");
    const terms = startupTerms.length === 0 ? own : [...startupTerms, ...own ?? []];
    const continued = mode === "mask" && input["session_id"] !== undefined ? text(input["session_id"], "session_id", 64) : undefined;
    const existing = continued === undefined ? undefined : sessions.get(continued);
    if (continued !== undefined && existing === undefined)
      return failure("Unknown or expired session.");
    const style = mode === "mask" && input["placeholder_style"] !== undefined ? input["placeholder_style"] : "tag";
    if (style !== "tag" && style !== "safe")
      throw new Error("Invalid field: placeholder_style.");
    const file = field === "path" && root !== undefined ? readWorkspaceFile(root, source) : undefined;
    const content = file === undefined ? source : file.text;
    const literals = mode === "mask" ? placeholderLiterals(content, (tag) => existing?.map.has(tag) ?? false) : [];
    const fresh = literals.filter((tag) => !(existing?.reserved.has(tag) ?? false));
    const kind = style;
    const context = existing !== undefined || kind === "safe" || literals.length > 0 ? { ...existing === undefined ? {} : { seed: existing.map }, reserved: [...existing?.reserved ?? [], ...fresh], style: kind } : undefined;
    let result;
    let details;
    if (file !== undefined) {
      const masked = maskFileText(file.text, file.extension, terms, context);
      result = masked;
      details = { format: masked.format, ...masked.fallback ? { format_fallback: true } : {}, bytes: file.bytes, lines: file.text === "" ? 0 : file.text.split(`
`).length - (file.text.endsWith(`
`) ? 1 : 0) };
    } else
      result = maskInput(source, field === "json", terms, context);
    if (mode === "scan") {
      result.map.clear();
      return { content: [{ type: "text", text: Object.keys(result.counts).length === 0 ? "No known pattern found" : `Detected: ${summary(result.counts)}` }], structuredContent: { counts: result.counts, clean: Object.keys(result.counts).length === 0, ...details } };
    }
    if (result.masked.length > LIMITS.text) {
      result.map.clear();
      throw new LimitError("Masked output exceeds the size limit; split the input.");
    }
    const added = [...result.map].filter(([key]) => !(existing?.map.has(key) ?? false));
    const reservedSize = fresh.reduce((sum, tag) => sum + tag.length, 0);
    const held = [...existing?.reserved ?? []].reduce((sum, tag) => sum + tag.length, 0);
    if (held + reservedSize > LIMITS.reservedCharacters) {
      result.map.clear();
      throw new LimitError("Input holds too much placeholder-like text for one session; split it or start a new session.");
    }
    const size = added.reduce((sum, [key, value]) => sum + key.length + value.length, 0) + reservedSize;
    if ((existing?.size ?? 0) + size > LIMITS.storedCharacters) {
      result.map.clear();
      return failure("Local memory limit reached.");
    }
    while (existing === undefined && sessions.size >= LIMITS.sessions || storedCharacters + size > LIMITS.storedCharacters) {
      const oldest = [...sessions.keys()].find((id) => id !== continued);
      if (oldest === undefined) {
        result.map.clear();
        return failure("Local memory limit reached.");
      }
      remove(oldest);
    }
    let id;
    if (existing !== undefined && continued !== undefined) {
      id = continued;
      for (const [key, value] of added)
        existing.map.set(key, value);
      for (const tag of fresh)
        existing.reserved.add(tag);
      existing.size += size;
      result.map.clear();
    } else {
      id = randomBytes(16).toString("hex");
      const created = id;
      const timer = setTimeout(() => remove(created), LIMITS.sessionTtlMs);
      if (typeof timer === "object")
        timer.unref();
      sessions.set(id, { map: result.map, reserved: new Set(fresh), expires: Date.now() + LIMITS.sessionTtlMs, size, timer });
    }
    storedCharacters += size;
    const structuredContent = { masked: result.masked, session_id: id, counts: result.counts, ...details };
    return { content: [{ type: "text", text: JSON.stringify(structuredContent) }], structuredContent };
  } catch (error) {
    if (error instanceof RangeError && error.message === "Placeholder limit exceeded.")
      return failure("More than 10,000 distinct values in one session; clear it or start a new session.");
    return failure(error instanceof FileError || error instanceof LimitError ? error.message : "Invalid input or local processing failed.");
  }
}
function handle(input) {
  const valid = object(input) && input["jsonrpc"] === "2.0" && typeof input["method"] === "string" && (input["id"] === undefined || input["id"] === null || typeof input["id"] === "string" || typeof input["id"] === "number" && Number.isFinite(input["id"])) && (input["params"] === undefined || object(input["params"]));
  if (!valid)
    return { jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid JSON-RPC request." } };
  if (input["id"] === undefined)
    return null;
  const id = input["id"];
  const ok = (result) => ({ jsonrpc: "2.0", id, ...result ? { result } : {} });
  const params = object(input["params"]) ? input["params"] : {};
  switch (input["method"]) {
    case "initialize": {
      const requested = params["protocolVersion"];
      const versions = ["2024-11-05", "2025-03-26", "2025-06-18"];
      return ok({ protocolVersion: typeof requested === "string" && versions.includes(requested) ? requested : "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "promptaudit", title: "PromptAudit Shield", version: VERSION }, instructions: (files.root !== undefined ? "Only explicitly supplied text, JSON or named project files are masked; no automatic interception. File tools read inside the server's project directory only and never modify files. Choose by input: *_text for free-form text, *_json for serialized JSON that must stay valid, *_file for a named project file. " : "Only explicitly supplied text or JSON is masked; no automatic interception and no file access. Choose by input: *_text for free-form text, *_json for serialized JSON that must stay valid. ") + "scan_* tools only count detections; mask_* tools return placeholders such as [EMAIL_1] plus a session_id; restore_* tools need that session_id. Pass the session_id to a later mask_* call to keep the same placeholders across calls; placeholder_style 'safe' returns bracket-free placeholders. restore_text and restore_json return originals to the calling client. Sessions expire within 60 minutes after creation, earlier on memory eviction, or at once with clear_session." });
    }
    case "ping":
      return ok({});
    case "tools/list":
      return ok({ tools: activeTools() });
    case "tools/call":
      if (typeof params["name"] !== "string")
        return { jsonrpc: "2.0", id, error: { code: -32602, message: "Tool name missing." } };
      return ok(callTool(params["name"], params["arguments"] ?? {}));
    default:
      return { jsonrpc: "2.0", id, error: { code: -32601, message: "Unknown method." } };
  }
}

// src/setup.ts
import { lstatSync as lstatSync2, existsSync, readFileSync, mkdirSync, writeFileSync, renameSync, unlinkSync } from "node:fs";
import { dirname, join as join2, resolve as resolve2, parse as parse2 } from "node:path";
import { randomUUID } from "node:crypto";

class SetupError extends Error {
  kind;
  constructor(kind) {
    super({
      "invalid-json": "Invalid JSON configuration; no changes.",
      "invalid-shape": "Configuration and mcpServers must be JSON objects; no changes.",
      conflict: "Conflicting PromptAudit entry exists; nothing overwritten."
    }[kind]);
    this.kind = kind;
  }
}
var CLIENTS = ["claude", "cursor", "windsurf"];
var SERVER_CONFIG = { command: "npx", args: ["-y", "@promptaudit/mcp@0.3.0"] };
var MAX_CONFIG_BYTES = 1e6;
function configPath(client, env) {
  if (client === "cursor")
    return join2(env.home, ".cursor", "mcp.json");
  if (client === "windsurf")
    return join2(env.home, ".codeium", "windsurf", "mcp_config.json");
  if (env.platform === "darwin")
    return join2(env.home, "Library", "Application Support", "Claude", "claude_desktop_config.json");
  if (env.platform === "win32") {
    if (!env.appData)
      throw new Error("APPDATA is missing; Claude configuration was not changed.");
    return join2(env.appData, "Claude", "claude_desktop_config.json");
  }
  return join2(env.home, ".config", "Claude", "claude_desktop_config.json");
}
function object2(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function mergeConfig(source) {
  let config;
  try {
    config = JSON.parse(source);
  } catch {
    throw new SetupError("invalid-json");
  }
  if (!object2(config))
    throw new SetupError("invalid-shape");
  const servers = config["mcpServers"] ?? {};
  if (!object2(servers))
    throw new SetupError("invalid-shape");
  const existing = servers["promptaudit"];
  if (existing !== undefined) {
    if (object2(existing) && existing["command"] === SERVER_CONFIG.command && JSON.stringify(existing["args"]) === JSON.stringify(SERVER_CONFIG.args) && Object.keys(existing).every((key) => key === "command" || key === "args")) {
      return { content: source, unchanged: true };
    }
    throw new SetupError("conflict");
  }
  return { content: JSON.stringify({ ...config, mcpServers: { ...servers, promptaudit: SERVER_CONFIG } }, null, 2) + `
`, unchanged: false };
}
function rejectSymlinks(path) {
  let current = resolve2(path);
  while (current !== parse2(current).root) {
    try {
      if (lstatSync2(current).isSymbolicLink())
        throw new Error("Symbolic link in configuration path; no changes.");
    } catch (error) {
      if (!object2(error) || error["code"] !== "ENOENT")
        throw error;
    }
    current = dirname(current);
  }
}
function setupClient(client, env, write = false, explicit = false) {
  const path = configPath(client, env);
  rejectSymlinks(path);
  if (!explicit && !existsSync(dirname(path)))
    return { client, path, status: "not-found" };
  const present = existsSync(path);
  if (present && (!lstatSync2(path).isFile() || lstatSync2(path).size > MAX_CONFIG_BYTES)) {
    throw new Error("Configuration is not a small regular file; no changes.");
  }
  const source = present ? readFileSync(path, "utf8") : "{}";
  const merged = mergeConfig(source);
  if (merged.unchanged)
    return { client, path, status: "unchanged" };
  if (!write)
    return { client, path, status: "preview" };
  mkdirSync(dirname(path), { recursive: true, mode: 448 });
  rejectSymlinks(path);
  if (existsSync(path) !== present || present && readFileSync(path, "utf8") !== source) {
    throw new Error("Configuration changed during setup; please review again.");
  }
  const suffix = randomUUID();
  const backup = present ? `${path}.promptaudit-backup-${suffix}` : undefined;
  if (backup)
    writeFileSync(backup, source, { flag: "wx", mode: 384 });
  const temporary = `${path}.promptaudit-${suffix}.tmp`;
  try {
    writeFileSync(temporary, merged.content, { flag: "wx", mode: 384 });
    renameSync(temporary, path);
  } finally {
    if (existsSync(temporary))
      unlinkSync(temporary);
  }
  return { client, path, status: "written", ...backup ? { backup } : {} };
}

// src/scan.ts
import { closeSync as closeSync2, constants as constants2, fstatSync as fstatSync2, lstatSync as lstatSync3, openSync as openSync2, readSync as readSync2, opendirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname as dirname2, join as join3, parse as parse3, resolve as resolve3 } from "node:path";
var SCAN_LIMITS = { files: 128, entries: 4096, depth: 16, bytes: 4000000, characters: 1e6, totalBytes: 8000000 };
function git(args, cwd, maxBuffer = SCAN_LIMITS.bytes) {
  const result = spawnSync("git", ["--no-pager", ...args], {
    cwd,
    encoding: "buffer",
    timeout: 1e4,
    maxBuffer,
    env: { ...process.env, GIT_TERMINAL_PROMPT: "0", GIT_OPTIONAL_LOCKS: "0" },
    stdio: ["ignore", "pipe", "pipe"]
  });
  if (result.error || result.status !== 0)
    throw new Error("Local Git operation failed.");
  return result.stdout;
}
function rejectSymlinks2(path) {
  let current = resolve3(path);
  while (true) {
    try {
      if (lstatSync3(current).isSymbolicLink())
        throw new Error("Symbolic links are not inspected or modified.");
    } catch (error) {
      if (!(error instanceof Error && ("code" in error) && error.code === "ENOENT"))
        throw error;
    }
    if (current === parse3(current).root)
      return;
    current = dirname2(current);
  }
}
function decodeText(data) {
  if (data.length > SCAN_LIMITS.bytes || data.includes(0))
    throw new Error("Unsupported or excessive input.");
  const text = new TextDecoder("utf-8", { fatal: true }).decode(data);
  if (text.length > SCAN_LIMITS.characters)
    throw new Error("Character limit exceeded.");
  return text;
}
function readText(file) {
  if (file !== undefined) {
    rejectSymlinks2(file);
    const stat = lstatSync3(file);
    if (!stat.isFile() || stat.size > SCAN_LIMITS.bytes)
      throw new Error("Input is not a bounded regular file.");
  }
  const fd = file === undefined ? 0 : openSync2(file, constants2.O_RDONLY | (constants2.O_NOFOLLOW ?? 0) | (constants2.O_NONBLOCK ?? 0));
  const chunks = [];
  let bytes = 0;
  try {
    if (file !== undefined && !fstatSync2(fd).isFile())
      throw new Error("Input is not a regular file.");
    while (true) {
      const chunk = Buffer.alloc(16384);
      const size = readSync2(fd, chunk, 0, chunk.length, null);
      if (size === 0)
        break;
      bytes += size;
      if (bytes > SCAN_LIMITS.bytes)
        throw new Error("Input limit exceeded.");
      chunks.push(chunk.subarray(0, size));
    }
    return { text: decodeText(Buffer.concat(chunks)), bytes };
  } finally {
    if (file !== undefined)
      closeSync2(fd);
  }
}
function collector() {
  const counts = {};
  let bytes = 0;
  let files = 0;
  return {
    add(source, size) {
      bytes += size;
      files++;
      if (bytes > SCAN_LIMITS.totalBytes || files > SCAN_LIMITS.files)
        throw new Error("Scan budget exceeded.");
      const result = shield2(source);
      try {
        for (const category of Object.keys(result.counts)) {
          counts[category] = (counts[category] ?? 0) + (result.counts[category] ?? 0);
        }
      } finally {
        result.map.clear();
      }
    },
    report() {
      return { clean: Object.keys(counts).length === 0, counts, files };
    }
  };
}
function scanPath(path) {
  rejectSymlinks2(path);
  const scan = collector();
  let entries = 0;
  let enumerated = 0;
  function visit(current, depth) {
    if (++entries > SCAN_LIMITS.entries || depth > SCAN_LIMITS.depth)
      throw new Error("Traversal budget exceeded.");
    const stat = lstatSync3(current);
    if (stat.isSymbolicLink())
      throw new Error("Symbolic link found; scan incomplete.");
    if (stat.isDirectory()) {
      const names = [];
      const directory = opendirSync(current);
      try {
        let child = directory.readSync();
        while (child) {
          if (++enumerated > SCAN_LIMITS.entries)
            throw new Error("Enumeration budget exceeded.");
          if (child.name !== ".git" && child.name !== "node_modules")
            names.push(child.name);
          child = directory.readSync();
        }
      } finally {
        directory.closeSync();
      }
      for (const name of names.sort()) {
        visit(join3(current, name), depth + 1);
      }
    } else if (stat.isFile()) {
      if (stat.size > SCAN_LIMITS.bytes)
        throw new Error("Input limit exceeded.");
      const input = readText(current);
      scan.add(input.text, input.bytes);
    } else
      throw new Error("Unsupported file type; scan incomplete.");
  }
  visit(resolve3(path), 0);
  return scan.report();
}
function stagedHashes(paths, index) {
  if (paths.length > SCAN_LIMITS.files)
    throw new Error("File budget exceeded.");
  const selected = new Set(paths);
  if (selected.size !== paths.length)
    throw new Error("Ambiguous staged paths.");
  const hashes = [];
  for (const entry of index.split("\x00")) {
    const tab = entry.indexOf("\t");
    if (tab < 0 || !selected.has(entry.slice(tab + 1)))
      continue;
    const match = /^(100644|100755) ([a-f0-9]{40}|[a-f0-9]{64}) 0$/.exec(entry.slice(0, tab));
    const hash = match?.[2];
    if (!hash)
      throw new Error("Unsupported staged entry.");
    hashes.push(hash);
  }
  if (hashes.length !== paths.length)
    throw new Error("Incomplete staged scan.");
  return hashes;
}
function scanStaged(cwd) {
  const root = git(["rev-parse", "--show-toplevel"], cwd).toString("utf8").trimEnd();
  if (!root)
    throw new Error("No repository root.");
  if (git(["ls-files", "--unmerged", "-z"], root).length > 0)
    throw new Error("Unmerged index.");
  const indexBytes = git(["ls-files", "--stage", "-z"], root);
  const changed = git(["diff", "--cached", "--no-ext-diff", "--no-textconv", "--name-only", "--diff-filter=ACMRT", "-z", "--"], root);
  const decoder = new TextDecoder("utf-8", { fatal: true });
  const paths = decoder.decode(changed).split("\x00").filter(Boolean);
  const hashes = stagedHashes(paths, decoder.decode(indexBytes));
  const scan = collector();
  for (const hash of hashes) {
    const data = git(["cat-file", "blob", hash], root);
    scan.add(decodeText(data), data.length);
  }
  if (!indexBytes.equals(git(["ls-files", "--stage", "-z"], root)))
    throw new Error("Index changed during inspection.");
  return scan.report();
}

// src/hook.ts
import { closeSync as closeSync3, constants as constants3, fstatSync as fstatSync3, lstatSync as lstatSync4, mkdirSync as mkdirSync2, openSync as openSync3, readSync as readSync3, writeFileSync as writeFileSync2 } from "node:fs";
import { dirname as dirname3, isAbsolute as isAbsolute2, resolve as resolve4 } from "node:path";
function existingHook(path, content) {
  let fd;
  try {
    fd = openSync3(path, constants3.O_RDONLY | (constants3.O_NOFOLLOW ?? 0) | (constants3.O_NONBLOCK ?? 0));
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT")
      return false;
    throw error;
  }
  try {
    const stat = fstatSync3(fd);
    if (!stat.isFile() || stat.size > 16384) {
      throw new Error("Existing hook preserved; manual integration required.");
    }
    const data = Buffer.alloc(16385);
    let bytes = 0;
    while (bytes < data.length) {
      const count = readSync3(fd, data, bytes, data.length - bytes, null);
      if (count === 0)
        break;
      bytes += count;
    }
    if (bytes > 16384 || data.subarray(0, bytes).toString("utf8") !== content) {
      throw new Error("Existing hook preserved; manual integration required.");
    }
    if ((stat.mode & 73) === 0 && process.platform !== "win32")
      throw new Error("Existing hook is not executable.");
    return true;
  } finally {
    closeSync3(fd);
  }
}
function createHook(path, content) {
  const fd = openSync3(path, constants3.O_WRONLY | constants3.O_CREAT | constants3.O_EXCL | (constants3.O_NOFOLLOW ?? 0), 448);
  try {
    writeFileSync2(fd, content);
  } finally {
    closeSync3(fd);
  }
}
function quote(value) {
  if (/[\r\n\0]/.test(value))
    throw new Error("Unsupported executable path.");
  return "'" + value.replace(/'/g, "'\\''") + "'";
}
function hookSource(node, cli) {
  if (!isAbsolute2(node) || !isAbsolute2(cli))
    throw new Error("Absolute local executable paths required.");
  return `#!/bin/sh
# PromptAudit local pre-commit v1; supported patterns only.
exec ${quote(node)} ${quote(cli)} scan --staged
`;
}
function installHook(cwd, node, cli, write = false) {
  const config = git(["config", "--null", "--list"], cwd).toString("utf8");
  if (config.split("\x00").some((line) => line.split(`
`, 1)[0]?.toLowerCase() === "core.hookspath")) {
    throw new Error("Custom core.hooksPath exists; hook not changed.");
  }
  git(["rev-parse", "--show-toplevel"], cwd);
  const path = resolve4(cwd, git(["rev-parse", "--git-path", "hooks/pre-commit"], cwd).toString("utf8").trimEnd());
  const content = hookSource(node, cli);
  rejectSymlinks2(path);
  for (const executable of [node, cli]) {
    rejectSymlinks2(executable);
    if (!lstatSync4(executable).isFile())
      throw new Error("Local executable missing.");
  }
  if (existingHook(path, content)) {
    return { status: "unchanged" };
  }
  if (!write)
    return { status: "preview" };
  mkdirSync2(dirname3(path), { recursive: true, mode: 448 });
  rejectSymlinks2(path);
  createHook(path, content);
  return { status: "written" };
}

// src/cli.ts
var HELP = `promptaudit-mcp ${VERSION} — local masking of personal data and secrets

Usage:
  promptaudit-mcp                     start the MCP server over stdio
  promptaudit-mcp serve [--root <directory>] [--no-files] [--terms-file <path>]
                                      file tools exist only with --root and read below it;
                                      --terms-file needs --root and names a text file below it
                                      (one term per line), applied to every mask and scan call
  promptaudit-mcp mask [file]         output masked text (stdin if no file is supplied)
  promptaudit-mcp scan [path]         scan stdin, a file or directory; categories only
  promptaudit-mcp scan --staged       inspect full staged changed files, not working copies
  promptaudit-mcp hook install [--write | --dry-run]   preview by default
  promptaudit-mcp init                 preview setup without changes
  promptaudit-mcp init --client cursor|claude|windsurf|all [--write]
  promptaudit-mcp --version | --help

Scan exit codes: 0 no supported match, 1 matches, 2 incomplete/error.
clean: true means no known pattern matched, not that the input is free of secrets.
JSON stays on stdout; the pattern-only summary is written to stderr.
Directories skip .git and node_modules; binary files and symlinks fail closed.
Hooks use this local installation, never npx at commit time. Existing hooks are preserved.
Only explicitly supplied content is processed; no automatic interception.
--write changes configuration with a backup. npx may download the package from npm.`;
function serve() {
  let pending = "";
  let discarding = false;
  const parseError = () => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Invalid or oversized JSON input." } }) + `
`);
  const dispatch = (line) => {
    if (!line.trim())
      return;
    try {
      const out = handle(JSON.parse(line));
      if (out)
        process.stdout.write(JSON.stringify(out) + `
`);
    } catch {
      parseError();
    }
  };
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", (chunk) => {
    const pieces = chunk.split(`
`);
    pieces.forEach((piece, index) => {
      if (!discarding) {
        if (pending.length + piece.length > MAX_RPC_CHARACTERS) {
          pending = "";
          discarding = true;
          parseError();
        } else
          pending += piece;
      }
      if (index < pieces.length - 1) {
        if (!discarding)
          dispatch(pending);
        pending = "";
        discarding = false;
      }
    });
  });
  process.stdin.on("end", () => {
    if (!discarding)
      dispatch(pending);
    clearSessions();
  });
  for (const signal of ["SIGINT", "SIGTERM"])
    process.on(signal, () => {
      clearSessions();
      process.exit(0);
    });
}
function scanNotice(clean) {
  console.error(clean ? "No known pattern found; this is not proof that the input is free of secrets." : "Known patterns found; review the category counts.");
}
function main() {
  const [command, ...args] = process.argv.slice(2);
  if (command === "--help" || command === "-h") {
    console.log(HELP);
    return;
  }
  if (command === "--version" || command === "-v") {
    console.log(VERSION);
    return;
  }
  if (command === "hook") {
    if (args[0] !== "install" || args.length > 2 || args[1] !== undefined && args[1] !== "--write" && args[1] !== "--dry-run") {
      throw new Error("Unknown hook option.");
    }
    const script = process.argv[1];
    if (!script)
      throw new Error("Local CLI path missing.");
    const result = installHook(process.cwd(), realpathSync2(process.execPath), realpathSync2(resolve5(script)), args[1] === "--write");
    console.log(JSON.stringify(result));
    return;
  }
  if (command === "init") {
    let chosen = "all";
    let write = false;
    for (let i = 0;i < args.length; i++) {
      if (args[i] === "--write")
        write = true;
      else if (args[i] === "--client") {
        const client = args[++i];
        if (client !== "all" && !CLIENTS.some((candidate) => candidate === client))
          throw new Error("Unknown client.");
        chosen = client;
      } else
        throw new Error("Unknown setup option.");
    }
    const env = { home: homedir2(), platform: process.platform, ...process.env["APPDATA"] ? { appData: process.env["APPDATA"] } : {} };
    const clients = chosen === "all" ? CLIENTS : [chosen];
    for (const client of clients) {
      const result = setupClient(client, env, write, chosen !== "all");
      const labels = { preview: "Preview – no changes", written: "Configuration saved", unchanged: "Already configured", "not-found": "No configuration directory found" };
      console.log(`${client}: ${labels[result.status]}`);
      if (result.backup)
        console.log("Backup created alongside the original configuration.");
    }
    if (!write)
      console.log("Run again with --write to make changes. No automatic prompt masking in the client.");
    return;
  }
  if ((command === "scan" || command === "mask") && args.length > 1)
    throw new Error("Too many arguments.");
  if (command === "mask" || command === "scan") {
    const path = args[0];
    if (path?.startsWith("--") && !(command === "scan" && path === "--staged"))
      throw new Error("Unknown scan option.");
    if (command === "scan" && path !== undefined) {
      const report = path === "--staged" ? scanStaged(process.cwd()) : scanPath(path);
      console.log(JSON.stringify(report));
      scanNotice(report.clean);
      process.exitCode = report.clean ? 0 : 1;
      return;
    }
    const result = shield2(readText(path).text);
    try {
      if (command === "mask")
        process.stdout.write(result.masked);
      else {
        console.log(JSON.stringify({ clean: result.map.size === 0, counts: result.counts }));
        scanNotice(result.map.size === 0);
        process.exitCode = result.map.size === 0 ? 0 : 1;
      }
    } finally {
      result.map.clear();
    }
    return;
  }
  if (command === undefined || command === "serve" || command === "--root" || command === "--no-files" || command === "--terms-file") {
    const options = command === "serve" || command === undefined ? args : [command, ...args];
    let root, enabled = true, termsFile;
    for (let i = 0;i < options.length; i++) {
      if (options[i] === "--no-files")
        enabled = false;
      else if (options[i] === "--root" && options[i + 1] !== undefined && root === undefined)
        root = options[++i];
      else if (options[i] === "--terms-file" && options[i + 1] !== undefined && termsFile === undefined)
        termsFile = options[++i];
      else
        throw new Error("Unknown server option.");
    }
    configureFiles({ enabled, ...root === undefined ? {} : { root } });
    if (termsFile !== undefined) {
      if (root === undefined)
        throw new Error("--terms-file needs --root.");
      configureTerms(parseTermsFile(readWorkspaceFile(workspaceRoot(root), termsFile).text));
    }
    serve();
    return;
  }
  throw new Error("Unknown command.");
}
try {
  main();
} catch (error) {
  console.error(error instanceof SetupError ? error.message : "Invocation or local processing failed; no input contents disclosed. Help: --help");
  process.exitCode = 2;
}
