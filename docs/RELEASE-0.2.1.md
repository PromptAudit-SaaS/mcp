# MCP 0.2.1 candidate evidence

Owner approval and npm Trusted Publishing configured: 4 December 2026. **GitHub and npm 0.2.1 published; artifact read-back completed.** See [RELEASE.md](../RELEASE.md) for publication, client-observation and directory evidence. Registry remains on 0.2.0; submission is prepared, not dispatched.

- Standalone candidate: branch `release-0.2.1`, commit `1b771e3f17e5806382ec905cb104a3904595be6e`.
- [Standalone CI run 47258083848](https://github.com/PromptAudit-SaaS/mcp/actions/runs/47258083848): Node 22 and 24, **201 passed each, zero failed, zero skipped**. Both complete logs were read, including all 14 real Git fixtures. Frozen install, strict types, dependency audit, actual tarball policy and MCPB validation passed. Publication uses Node 24; its recorded npm CLI is 11.19.1, above the OIDC minimum 11.5.1.
- Isolated standalone preparation locally: 187 passed, 14 sandbox Git-fixture skips, zero failed. The vendored Shield source and standalone lockfile were preserved; Shield 0.2.0 was not overlaid into this documentation patch.
- Monorepo protocol: `testprotokolle/0465-2026-12-04.md`, 211 passed, 14 skipped, zero failed; it also includes newer Shield source tests and is not the standalone release test count.
- Local actual tarball SHA-256: `7250b8c773b9cf756090d1b60593a0f30894f8b633f2d5a6402b945e8319be19`, eight allowlisted files. This identifies the candidate, not an npm artifact.
- Extracted Node executable: initialization/version, eight-tool discovery, text and JSON mask/restore using the text-content session reference, CSV masking with unchanged source, and outside-path refusal exercised using fictional inputs.

Changes: clearer instructions, descriptions and parameter explanations for eight tools; version alignment; tokenless OIDC publication workflow. Existing tool behaviour and detector engine remain unchanged. GitHub README pins now target verified npm 0.2.1; the npm archive itself is immutable.

Remaining: separately dispatch the prepared Registry workflow and verify acceptance. Resolve the mismatch between Glama evaluation commentary and revised definitions without assuming a cache refresh. Complete Windows/macOS file and hook checks and independent security review remain unperformed. The owner screenshots show a successful Windows text round trip but not the exact running version.
