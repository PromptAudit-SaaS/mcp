# Unreleased validation — 28 November 2026

## GitHub measurement

Source commit: `d7fddad4ff311b216b8c102a04beb3337176fc42`.
Workflow: [Local MCP checks, run 46146217034](https://github.com/PromptAudit-SaaS/mcp/actions/runs/46146217034).

| Environment | Tests | Failures | Skipped |
|---|---:|---:|---:|
| Ubuntu, Node 22, Bun 1.4.4 | 149 | 0 | 0 |
| Ubuntu, Node 24, Bun 1.4.4 | 149 | 0 | 0 |

Both job logs were inspected. All 13 previously skipped Git fixture tests ran and passed, including staged-versus-working-tree inspection, first commits, unusual paths, linked worktrees, existing-hook preservation, commit refusal for matches and processing errors, and acceptance after replacing the staged contents. The workflow requires `REQUIRE_GIT_FIXTURES=1`.

Frozen-lockfile installation, bundling, dependency audit (12 packages; no advisories reported at that time), packaged Node version/ping and npm dry-run all completed successfully. This is a finite automated measurement, not certification or assurance against unknown attacks.

## Remaining gaps and release boundary

- POSIX hook behaviour has not been measured on Windows or macOS. Local hook removal/bypass, compromised developer machines and concurrent filesystem replacement remain outside any guaranteed enforcement boundary.
- This GitHub source update is not an npm release. Published 0.1.3 does not contain the new directory, staged-scan or hook commands. Build the development source before using them. No MCPB artifact or external directory listing was published by this change.
- No new detection formats or AHV detector were added. Supported MIT Shield patterns are unchanged. No universal false-positive rate, throughput or security guarantee is claimed.
- Real Claude/Cursor installations and live provider calls were not part of these checks; provider SDK tests use fictional local responses.

## Historical local evidence

Internal protocol 0365 recorded 136 passing and 13 skipped tests. A later restricted sandbox run allowed repository creation but refused `git add` and recorded 13 passing and 9 fixture-preparation failures in scan-hook.test.ts. Neither local result proved the Git integration; the GitHub measurements above close that specific coverage gap. Historical protocols remain unchanged. An internal hash is not certification.
