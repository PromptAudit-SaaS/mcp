import { existsSync, readdirSync, mkdirSync, readFileSync, writeFileSync, copyFileSync } from 'node:fs';
import { resolve, isAbsolute } from 'node:path';

export function distributionMetadata(pkg: { name: string; version: string; mcpName: string }) {
  if (pkg.name !== '@promptaudit/mcp' || pkg.mcpName !== 'io.github.PromptAudit-SaaS/mcp') throw new Error('Unexpected package or registry namespace');
  if (!/^\d+\.\d+\.\d+(?:-[A-Za-z0-9.-]+)?$/.test(pkg.version)) throw new Error('An explicit package version is required');
  return {
    server: {
      $schema: 'https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json',
      name: pkg.mcpName,
      description: 'Local stdio masking for explicit text, JSON and project files. Restore returns originals to caller.',
      repository: { url: 'https://github.com/PromptAudit-SaaS/mcp', source: 'github' },
      version: pkg.version,
      packages: [{ registryType: 'npm', identifier: pkg.name, version: pkg.version, transport: { type: 'stdio' } }],
    },
    manifest: {
      manifest_version: '0.3', name: 'promptaudit-mcp', display_name: 'PromptAudit MCP', version: pkg.version,
      description: 'Local reversible pattern masking of explicit text, JSON and named project files; restoration returns originals to the caller.',
      author: { name: 'PromptAudit' }, license: 'MIT',
      repository: { type: 'git', url: 'https://github.com/PromptAudit-SaaS/mcp' },
      server: { type: 'node', entry_point: 'server/cli.mjs', mcp_config: { command: 'node', args: ['${__dirname}/server/cli.mjs'] } },
    },
  };
}

if (process.argv[1]?.endsWith('/prepare-distribution.ts')) {
  const destination = process.argv[2];
  if (!destination || !isAbsolute(destination)) throw new Error('Supply an absolute staging directory');
  if (existsSync(destination) && readdirSync(destination).length > 0) throw new Error('Staging directory must be empty; old files are never included silently');
  const raw: unknown = JSON.parse(readFileSync('package.json', 'utf8'));
  if (!raw || typeof raw !== 'object' || !('name' in raw) || !('version' in raw) || !('mcpName' in raw) || typeof raw.name !== 'string' || typeof raw.version !== 'string' || typeof raw.mcpName !== 'string') throw new Error('Invalid package metadata');
  const metadata = distributionMetadata({ name: raw.name, version: raw.version, mcpName: raw.mcpName });
  mkdirSync(resolve(destination, 'server'), { recursive: true });
  copyFileSync('dist/cli.js', resolve(destination, 'server/cli.mjs'));
  for (const name of ['README.md', 'LICENSE', 'SECURITY.md', 'CONTRIBUTING.md', 'SUPPORT.md', 'CODE_OF_CONDUCT.md']) copyFileSync(name, resolve(destination, name));
  writeFileSync(resolve(destination, 'manifest.json'), JSON.stringify(metadata.manifest, null, 2) + '\n');
  // Registry metadata is outside the MCPB root: it is not an executable or an accepted listing.
  writeFileSync(resolve(destination, '../server.json'), JSON.stringify(metadata.server, null, 2) + '\n');
  console.log(`Prepared local distribution metadata for ${raw.version}; not published.`);
}
