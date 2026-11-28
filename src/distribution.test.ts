import { describe, expect, test } from 'bun:test';
import { distributionMetadata } from '../scripts/prepare-distribution';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

describe('local distribution boundary', () => {
  const pkg = { name: '@promptaudit/mcp', version: '0.1.4', mcpName: 'io.github.PromptAudit-SaaS/mcp' };
  test('registry and local bundle use the exact package version', () => {
    const data = distributionMetadata(pkg);
    expect(data.server.version).toBe('0.1.4');
    expect(data.server.packages[0]?.version).toBe('0.1.4');
    expect(data.manifest.version).toBe('0.1.4');
  });
  test('only a local stdio executable is configured', () => {
    const data = distributionMetadata(pkg);
    expect(data.manifest.server.mcp_config.command).toBe('node');
    expect(data.manifest.server.mcp_config.args).toEqual(['${__dirname}/server/cli.mjs']);
    expect(data.server.packages[0]?.transport.type).toBe('stdio');
    expect('remotes' in data.server).toBe(false);
  });
  test('wrong namespaces cannot silently produce submission metadata', () => {
    expect(() => distributionMetadata({ ...pkg, mcpName: 'io.github.other/mcp' })).toThrow();
  });
  test('distribution requires a fixed version rather than latest', () => {
    expect(() => distributionMetadata({ ...pkg, version: 'latest' })).toThrow();
  });
  test('non-empty staging refuses replacement and preserves unrelated files', () => {
    const stage = mkdtempSync(resolve(tmpdir(), 'mcp-distribution-'));
    const sentinel = resolve(stage, 'existing.txt');
    try {
      writeFileSync(sentinel, 'fictional existing file');
      const result = spawnSync(process.execPath, [resolve(import.meta.dirname, '../scripts/prepare-distribution.ts'), stage], { encoding: 'utf8' });
      expect(result.status).not.toBe(0);
      expect(result.stderr).toContain('Staging directory must be empty');
      expect(readFileSync(sentinel, 'utf8')).toBe('fictional existing file');
    } finally { rmSync(stage, { recursive: true, force: true }); }
  });
});
