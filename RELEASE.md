# Consolidated release checklist

Published npm artifacts are MCP **0.1.4** and Shield **0.1.2**. They are immutable. New source and community files on GitHub do not change those artifacts.

## 0.2.0 release candidate — 2 December 2026 (not published)

Package, CLI/stdio version, setup target and registry descriptor are aligned to **0.2.0** in source. This is preparation, not publication: npm latest remains 0.1.4, no tag or GitHub release exists for 0.2.0, the standalone repository has not received this source, and the Registry entry is unchanged. `init --write` from a candidate build writes a pin to a version that does not exist on npm yet.

Added in the candidate:

- `mask_file` and `scan_file`: one named UTF-8 file below a single project directory, 1 MB limit, links and outside paths refused, read-only. Off by default: both tools exist only when the server is started with `--root <directory>` (no start-directory fallback; filesystem root and home directory refused); `--no-files` removes them again.
- Cell-wise masking for CSV/TSV with a table-shape check after masking; value-wise masking for JSON and JSON Lines; plain-text fallback reported as `text`.
- `scan_json`, and the 60-minute session note in the `mask_*` tool descriptions (directory feedback on tool completeness).
- npm `homepage` pointing to the repository README.

Changed behaviour of existing tools in the candidate (state this in the release notes):

- `mask_text` and `mask_json` return the same JSON payload (masked text, `session_id`, counts) in the text content as in `structuredContent`; 0.1.4 returned only the masked text there. Found in an installed desktop client that showed its model the text content only.
- A masking result above 1 million characters is refused; a restoration above 2 million output characters is refused before assembly, including JSON escaping.
- Sessions are removed by an unreferenced timer at expiry, not only on the next tool call. This is reference removal, not physical memory erasure.
- Session references come from `node:crypto`; 0.1.4 used the WebCrypto global, which a plain Node 18 module does not have.
- `scan --staged` also selects staged type changes (regular file ↔ link); a resulting link entry is refused as before.

Unchanged: the Shield detector set and Shield 0.1.2, the CLI `mask` command, hook and setup behaviour.

Correction review of 2 December 2026 (after the evidence below): six findings fixed in source with regressions; the type-change fixture is a real Git test and therefore skipped in this sandbox. The test counts below predate these fixes.

Local evidence with fictional data (Linux, Bun 1.4.4, Node from the sandbox):

- `bun test src`: 84 passed, 13 skipped, 0 failed. The 13 skips are the real Git fixtures, which this sandbox cannot run; they remain a local coverage gap and must pass in standalone CI before publication.
- Strict type check of the package sources passed; the two reported errors are the Shield SDK fixtures whose development-only provider packages are not installed in this workspace.
- `scripts/release-policy.ts` verified the actual candidate tarball: eight allowlisted files, executable version 0.2.0, no runtime dependencies. Local tarball SHA-256: `9455786a2d80ab16de987a3066bc4437abc19a755cad69ce0002c3d62e1e7231`. This digest identifies the locally prepared artifact only; a CI-built release will differ.
- The extracted tarball executable was driven over stdio from outside the project directory: initialization, six-tool discovery and refused file calls without `--root`, eight-tool discovery with `--root`, `mask_file` on a semicolon CSV with CRLF, a `.env` file and a JSON Lines file, `scan_file`, `scan_json`, and refusals for a parent path, an absolute outside path and a symbolic link. Responses contained no originals; the source file was byte-identical afterwards; a session from one process was unknown to another.
- The bundle imports only `node:child_process`, `node:crypto`, `node:fs`, `node:os` and `node:path`.
- One local timing, not a throughput promise: a fictional 950 kB CSV with 56,874 cells was masked in about 0.9 s.

Open before publication: standalone repository export with vendored Shield and CI on Node 22/24 including all Git fixtures; Windows and macOS path behaviour; behaviour in an installed MCP client; MCPB and Registry descriptor validation for 0.2.0; owner approval of the release.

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