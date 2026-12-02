# Validation — 2 December 2026 (0.2.0)

## GitHub measurement

Source commit on branch `release-0.2.0`: `60a09aea094db8ed1f77468a7ab9ee87589a5508`.
Workflow: [Local MCP checks, run 46898159207](https://github.com/PromptAudit-SaaS/mcp/actions/runs/46898159207).

| Environment | Tests | Failures | Skipped |
|---|---:|---:|---:|
| Ubuntu, Node 22, Bun 1.4.4 | 197 | 0 | 0 |
| Ubuntu, Node 24, Bun 1.4.4 | 197 | 0 | 0 |
| Linux sandbox, Bun 1.4.4 (local) | 183 | 0 | 14 (real Git fixtures) |

Both job logs were inspected. The workflow requires `REQUIRE_GIT_FIXTURES=1`: all 14 Git fixture tests that the local sandbox skips ran and passed, including the staged type change from a regular file to a link. Frozen-lockfile installation, strict type check, bundling, dependency audit (12 packages; no advisories reported at that time), packaged Node version/ping, the release policy on the actual tarball (eight files) and MCPB manifest validation and packing completed. Later commits on the branch change documentation only; their runs are listed in [RELEASE.md](../RELEASE.md). This is a finite automated measurement, not certification or assurance against unknown attacks.

What the new file tests establish, with fictional files:

- Outside paths (`..`, absolute, normalised detours) are refused with the same answer whether or not the target exists; links to files and through directories, directories, missing files, NUL bytes, non-UTF-8 input and files above 1 MB are refused; the 1 MB boundary itself is accepted.
- Plain-text masking merges CSV columns after a credential URL and reads two tab-separated digit columns as one card number; cell-wise masking keeps the column count in both cases.
- Delimiters, CRLF, quoting, embedded line breaks and empty cells of untouched cells stay byte-identical; a full-width comma folded by normalisation cannot add a column.
- JSON keys, large number lexemes and whitespace are unchanged; a masked JSON file restores exactly through `restore_json`.
- Placeholder-like text already present in a file is never reused; more than 10,000 distinct detected values are refused rather than partially masked.

Not established: behaviour on Windows or macOS, behaviour inside an installed client, races with a process that rewrites the project directory during a call, and any detection beyond the existing Shield patterns. A passing table-shape check proves the column count, not that every sensitive cell was recognised.

---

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
