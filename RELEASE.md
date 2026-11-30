# Consolidated release checklist

Published npm artifacts are MCP **0.1.4** and Shield **0.1.2**. They are immutable. New source and community files on GitHub do not change those artifacts.

## 0.1.4 publication evidence — 30 November 2026

- Immutable [GitHub release v0.1.4](https://github.com/PromptAudit-SaaS/mcp/releases/tag/v0.1.4), source `c584dee9fafb586d10a0b5ad1025026b88eaae77`.
- [npm publication workflow](https://github.com/PromptAudit-SaaS/mcp/actions/runs/46360208493) completed successfully. npm latest is 0.1.4; its manifest carries `mcpName: io.github.PromptAudit-SaaS/mcp` and no runtime dependencies.
- Downloaded npm tarball: eight allowlisted files, registry SHA-512 integrity matched. SHA-256: `68e658d18f7b30729d9868bfe793634dff69ec71b3784f94a66eb3eda81ab96f`. npm exposes a provenance attestation; this check does not claim an independently verified SLSA level.
- Actual downloaded Node artifact: version/help including `hook install`, CLI masking with source preservation, category-only scans and exit 0/1/2, stdio initialization/five tools, custom-term text and numeric JSON mask/restore round trips passed with fictional data.
- Standalone release-candidate CI on Node 22/24: 161 tests each, zero failures and zero skips, including all 13 real Git fixtures. Local protocol 0386: 151 passed, 13 sandbox Git-fixture skips, zero failures; these skips remain local coverage gaps.
- [Separate Registry workflow](https://github.com/PromptAudit-SaaS/mcp/actions/runs/46360444935) completed with GitHub OIDC and Sigstore-verified pinned publisher v1.8.1. The [official Registry API](https://registry.modelcontextprotocol.io/v0.1/servers?search=io.github.PromptAudit-SaaS/mcp) returned version 0.1.4, status `active`, latest, published at `2026-11-30T05:34:13.226488Z`. Inclusion is not certification or approval for regulated workloads.
- No installed AI client or owner-machine OS-specific hook acceptance was performed. No Claude installation, Shield republish or website publication occurred.

The following candidate notes are historical preparation evidence, not the current release status.

## Historical 0.1.4 candidate preparation — 30 November 2026

Package, CLI/stdio version, setup target and registry descriptor are aligned to **0.1.4**. This is preparation, not publication. The candidate includes bounded directory scans, full changed-index scans and preview-first local pre-commit installation. No pre-push hook or model-read interception is implemented. Existing masking formats and Shield version remain unchanged.

Before publishing, require current standalone Node 22/24 CI with all Git fixtures, inspect the exact tarball, and verify that npm 0.1.4 does not already exist. Do not create a release/tag solely to test the publishing workflow: the release event initiates publication. After publication, download and test the npm artifact, then update public npm examples and submit the matching Registry descriptor.

Local preparation evidence: 151 tests passed, 13 real Git fixtures skipped by sandbox policy, 0 failures (internal protocol 0385). The exact local tarball contained 8 allowlisted files; extracted Node CLI version, fictional masking/source preservation, file-scan status/counts, stdio initialization, five-tool discovery and mask/restore were exercised. Strict MCP types, the project security lint, dependency audit and official Registry schema validation passed. Tarball SHA-256: `3b7a568a0e1aaac443c4bdf782c2d592eafab1c660f1271d43e259de7d83c101`. This digest identifies the locally prepared artifact, not npm provenance or the eventual CI artifact. Current standalone GitHub CI, OS-specific hooks and installed AI clients remain unverified for this candidate. No npm release or Registry submission occurred.

1. Export only the MIT MCP adapter and vendored MIT Shield core. Preserve the standalone lockfile and rewritten imports; exclude proprietary modules, credentials and repository metadata.
2. Require strict types, unsuppressed dependency audits and external `REQUIRE_GIT_FIXTURES=1` tests on Node 22/24. Local skipped Git fixtures are coverage gaps, not successful integrations. Node 18/20 are past their published maintenance dates; a legacy engine requirement is not a support promise.
3. Build and inspect the **actual** npm tarballs through `scripts/release-policy.ts`. Include the safety documents; exclude source, credentials and unrelated artwork. Check exported Shield entry points and the MCP executable version.
4. Generate an empty local staging directory through `scripts/prepare-distribution.ts`. Validate MCPB with the official CLI and registry JSON with the current schema. Test initialization, five tools and fictional mask/restore from the extracted executable. Preparation is not publication or client approval.
5. After final owner approval, update the MCP package and its `src/server.ts` version together. Generate registry/MCPB metadata from that version. Require the release tag to match the package. Do not publish Shield again unless it has a justified new version.
6. Verify the newly published npm artifact and its `mcpName` before authenticating the official registry namespace. Smithery upload requires its own publisher credentials and acceptance. Never add a remote masking service to obtain a listing.
7. Check external directory snapshots and existing submissions without duplicate entries or repetitive promotional comments. Acceptance, ratings, stars and traffic are external outcomes, not guaranteed release gates.

Client guidance and remaining compatibility limits: [docs/CLIENTS.md](docs/CLIENTS.md). The former Windsurf guidance redirects to a different product's documentation; current installed-client compatibility remains unverified. No third-party AI desktop installation is required on the owner's computer.

The public task tracker is [Open Source: release readiness](https://github.com/users/PromptAudit-SaaS/projects/1). Community and support rules are English. No certification, complete detection or physical memory-erasure claim is permitted.