/**
 * Developer-only build step. Node's ESM type resolution (moduleResolution node16/nodenext) needs explicit
 * file extensions in relative specifiers; without them every exported type silently degrades to `any`.
 * Rewrites emitted declarations only and fails when a specifier has no matching declaration file.
 */
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const SPECIFIER = /(\bfrom\s*|\bimport\s*\(\s*)(['"])(\.\.?\/[^'"]+)\2/g;

/** Pure rewrite of one declaration file; `hasDeclaration` answers for a specifier without extension. */
export function withExtensions(source: string, hasDeclaration: (specifier: string) => boolean): { text: string; rewritten: number } {
  let rewritten = 0;
  const text = source.replace(SPECIFIER, (whole: string, lead: string, quote: string, specifier: string) => {
    if (/\.(?:js|cjs|mjs|json)$/.test(specifier)) return whole;
    if (!hasDeclaration(specifier)) throw new Error(`No declaration for ${specifier}`);
    rewritten++;
    return `${lead}${quote}${specifier}.js${quote}`;
  });
  return { text, rewritten };
}

if (process.argv[1]?.endsWith('/fix-declarations.ts')) {
  const dir = 'dist';
  let total = 0;
  for (const name of readdirSync(dir)) {
    if (!name.endsWith('.d.ts')) continue;
    const path = join(dir, name);
    const source = readFileSync(path, 'utf8');
    const { text, rewritten } = withExtensions(source, specifier => existsSync(join(dir, `${specifier}.d.ts`)));
    total += rewritten;
    if (text !== source) writeFileSync(path, text);
  }
  if (total === 0) throw new Error('No relative declaration specifier was rewritten; check the build output.');
  console.log(`Declarations: ${total} relative specifiers now carry an explicit extension.`);
}
