import { describe, expect, test } from 'bun:test';
import { VERSION } from './server';
import { SERVER_CONFIG } from './setup';
import { distributionMetadata } from '../scripts/prepare-distribution';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

describe('local distribution boundary', () => {
  const pkg = { name: '@promptaudit/mcp', version: '0.2.0', mcpName: 'io.github.PromptAudit-SaaS/mcp' };
  test('release candidate 0.2.0 is consistent across manifest, runtime, installer and registry', () => {
    const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { name: string; version: string; mcpName: string };
    const descriptor: unknown = JSON.parse(readFileSync(new URL('../server.json', import.meta.url), 'utf8'));
    expect(manifest.version).toBe('0.2.0');
    expect(VERSION).toBe('0.2.0');
    expect(SERVER_CONFIG.args).toEqual(['-y', '@promptaudit/mcp@0.2.0']);
    expect(descriptor).toEqual(distributionMetadata(manifest).server);
  });
  test('registry and local bundle use the exact package version', () => {
    const data = distributionMetadata(pkg);
    expect(data.server.version).toBe('0.2.0');
    expect(data.server.packages[0]?.version).toBe('0.2.0');
    expect(data.manifest.version).toBe('0.2.0');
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
