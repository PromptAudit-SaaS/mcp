import { expect, test } from 'bun:test';
import { assertRelease } from '../scripts/release-policy';

const paths = ['package.json', 'README.md', 'LICENSE', 'SECURITY.md', 'CONTRIBUTING.md', 'SUPPORT.md', 'CODE_OF_CONDUCT.md', 'dist/cli.js'];
test('release tag must equal the immutable package version', () => {
  expect(() => assertRelease('@promptaudit/mcp', '0.1.4', paths, 'v0.1.3')).toThrow();
  expect(() => assertRelease('@promptaudit/mcp', '0.1.4', paths, 'v0.1.4')).not.toThrow();
});
test('artifact refuses source, credentials and unrelated assets', () => {
  for (const path of ['.env', 'src/server.ts', '.git/config', 'assets/banner.png']) expect(() => assertRelease('@promptaudit/mcp', '0.1.4', [...paths, path])).toThrow();
});
test('actual artifact must contain its safety documentation', () => {
  expect(() => assertRelease('@promptaudit/mcp', '0.1.4', paths.filter(path => path !== 'SECURITY.md'))).toThrow();
});
