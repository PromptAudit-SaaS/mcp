# Contributing

Contributions should improve measurable local utility, correctness and clarity, not claim universal protection.

## Development

In the **standalone MCP repository**, use the committed lockfile:

```sh
bun install --frozen-lockfile
REQUIRE_GIT_FIXTURES=1 bun test src
bun run build
node dist/cli.js --help
```

In the PromptAudit source workspace, run `bun test packages/mcp/src packages/shield/src`. The standalone repository vendors the MIT Shield source into `src/shield`; preserve its rewritten imports and development-only SDK fixtures when exporting.

Git integration tests create temporary repositories with fictional contents. They exercise staged/working-tree differences, first commits, unusual paths, worktrees and commit refusal. A restricted sandbox explicitly marks these tests skipped; `REQUIRE_GIT_FIXTURES=1` makes that restriction an error in CI. A skipped test is never evidence of a passing integration.

## Pull requests

1. Explain the concrete use case and current limitation.
2. Supply fictional regression fixtures, including false-positive and evasion cases.
3. Keep changes bounded and strictly typed; do not weaken checks or add runtime dependencies.
4. Never add telemetry, remote masking, automatic restoration into model context, proprietary platform imports or original-value logging.
5. Document changed boundaries, limits and exit codes in English.

For detector proposals, include examples expected to match, benign examples expected not to match and known gaps. Benchmark claims must include the dataset, command, runtime and machine; do not generalize a finite fixture to “zero false positives”.

Use private reporting for vulnerabilities; see [SECURITY.md](SECURITY.md). Do not include real credentials or personal data in public contributions.