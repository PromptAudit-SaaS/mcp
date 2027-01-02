# Consolidated release checklist

## 0.3.0 release execution — 2 January 2027 (publication verified)

- Owner approved both MCP and Shield. MCP PR #34 (`3eb681de`) and Shield PR #21 (`d7b6794f`) each passed eight GitHub checks on Node 22/24. MCP job log: 308 passed, zero failed, including all fourteen real Git/hook fixtures; Shield: 167 passed, zero failed. Strict types, builds, unsuppressed dependency audits, actual tarballs and MCPB checks passed.
- The merged MCP source `1536078554d435a4db3069d4603ed2d18da8fc4d` has the same tree as its candidate (`d13777ca`); Shield `1079ba930ebded17eea6d09d2d5e14198b6cbb32` matches its candidate (`78e237ee`). GitHub releases v0.3.0 were created.
- npm trusted publication runs MCP `53321583298` and Shield `53321585718` succeeded and their logs printed `+ @promptaudit/mcp@0.3.0` and `+ @promptaudit/shield@0.3.0`. The initial npm 404s were temporary. Public read-back now confirms both versions and `latest` as 0.3.0; SHA-1 and SHA-512 match their published integrity metadata. MCP archive SHA-256: `3759a12ae822dabe1e7056b4e7bdc93ae085c525e416ab1cbc1a90ce5afe7f0c`; Shield: `a25d6bed66bb7f6e03a90c46b48fb56b30445d4ecd86a100ba9dd4aeacd1e8cb`. The runtime files are byte-identical to the tested candidates.
- Registry workflow now pins the approved MCP source (commit `664d93f7`). First run `53321729772` failed at the npm-version check before submission. After npm read-back passed, run `53322461035` succeeded. Official API read-back confirms 0.3.0 `active` and `isLatest: true`, published `2027-01-02T16:09:50.093545Z`. Listing is not certification.
- Local extracted candidate: nine-tool discovery, safe placeholders, explicit continuation/restoration, startup terms, file fallback, clear/unknown-session refusal passed through a real Node stdio process; Shield ESM/CJS round trips and NodeNext declaration checks passed. The downloaded published MCP archive was then run through a real Node stdio process: all those checks passed. The published Shield ESM and CommonJS archives masked and restored fictional input; ESM validated and masked a check-digit-valid AHV. `npm exec --yes --package=@promptaudit/mcp@0.3.0 -- promptaudit-mcp --version` returned 0.3.0 from the actual npm installation. Public candidate README headings were exercised at 1280 and 375 px. Sealed local protocol 0730: 290 passed, 14 sandbox Git-fixture skips, zero failed.
- Not performed: installed AI-client sessions, Windows/macOS, real model calls or independent security certification. npm's MCP publication log reports a bin auto-correction; the published metadata normalizes `bin` to `dist/cli.js`; the archive retains `./dist/cli.js`, and the real npm-installed command works.

## 0.3.0 owner-approved release preparation — 2 January 2027

The owner approved publication of both MCP and Shield. Version, runtime, installer pin and Registry descriptor are aligned to 0.3.0. This is preparation, not publication evidence. Added: optional `session_id`, `clear_session`, `placeholder_style: "safe"`, `format_fallback`, `--terms-file`, Swiss AHV check-digit validation and four additional API-key formats through vendored Shield. Seven tools by default, nine with `--root`. No YAML or `.env` parser, network calls or runtime dependencies added.

Release gates: standalone Node 22/24 CI including all real Git fixtures, strict types, unsuppressed dependency audit, actual tarball inspection; then GitHub release/npm trusted publishing, downloaded-artifact verification and separate matching Registry submission/read-back. Installed AI clients, Windows and macOS remain untested.

## 0.2.5 publication evidence — 30 December 2026

Owner approval in chat, 30 December 2026: publish the prepared version. Names are masked after a title in several languages (for example Herr, Frau, Madame, Monsieur, Signora, Señor, Senhora, Mevrouw) and not only after English titles; only the name is masked, the list is not exhaustive and names without a title remain unmasked. The README adds manual entries for VS Code and Zed taken from the vendors' documentation, and package and Registry texts name API keys, emails, IBAN and Claude Code. Tools, limits, JSON fields, exit codes and runtime dependencies are unchanged. The vendored Shield source carries the new name rule; Shield itself was not republished and remains 0.2.3 on npm.

- The candidate was staged on `release-0.2.5` (`f4514094ed2d23fca7288a41afa9473d8a550711`, PR #33) and squash-merged with an identical tree; GitHub release v0.2.5, source `f74f77376153ae78fdbb26a728eb7ae1a013b3ed`. All eight candidate checks passed (two CI runs on Node 22 and 24, CodeQL).
- Standalone CI job log, Node 22: 209 passed, zero failed, including all fourteen real Git/hook fixtures; dependency audit clean; release policy verified eight files.
- npm trusted publication run `52707459149` succeeded. Exact version 0.2.5 and `mcpName` were read back and `latest` is 0.2.5. Downloaded archive: eight allowlisted files, SHA-1 `1893218daaeb6bba5b7936a83b26fee77b357cef` and SHA-512 match npm, SHA-256 `87f648ce9b8804ef481e70a650d816b1657927ce76b180b11723714d3804c19a`; `dist/cli.js` is byte-identical to the locally tested build. npm lists a provenance attestation; this is not an independent SLSA certification.
- Fresh installation of `@promptaudit/mcp@0.2.5`, fictional data, Linux: `--version` returned 0.2.5; `mask` replaced the names after Herr, Signora and Mevrouw and an email and left "Sr. Manager" unchanged; the stdio process reported 0.2.5, listed six tools, masked the names after "Frau Dr." and "Monsieur" and restored the original text.
- Registry: the workflow was set to 0.2.5 and release source `f74f7737` (`316fe5b6`) before the run; run `52707949531` succeeded. Official API read-back: 0.2.5 active and latest, published `2026-12-30T08:02:01.103267Z`, with the new description. Inclusion is not certification or client approval.
- The README recording was regenerated from the published 0.2.4 `mask` command on its fictional example (1000×758, 32 frames, 20.9 seconds). It is a CLI recording, not an installed AI-client demonstration.
- Not performed: any installed AI-editor session (including VS Code and Zed), Windows or macOS runtime, an independent security certification.

## 0.2.4 publication evidence — 27 December 2026

Owner approval in chat, 27 December 2026: publish the prepared corrections as well. Setup distinguishes invalid JSON, an invalid configuration shape and a conflicting existing entry. Scan output says "No known pattern found", not that an input is clean; JSON fields and exit codes are unchanged. No regional detectors or runtime dependencies were added; the vendored Shield source is that of 0.2.3 and Shield itself was not republished.

- The candidate was staged on `release-0.2.4` (`fd46d0039bc96e11465095fe8395a7f373a425de`, PR #28) and squash-merged with an identical tree; GitHub release v0.2.4, source `4e8f665268051b4e11762699a1708b09402717b1`. All eight candidate checks passed (two CI runs on Node 22 and 24, CodeQL).
- Standalone CI job log, Node 22: 206 passed, zero failed, zero skipped, including all fourteen real Git/hook fixtures; dependency audit clean; release policy verified eight files.
- npm trusted publication run `52042608262` succeeded. Exact version 0.2.4 and `mcpName` were read back and `latest` is 0.2.4. Downloaded archive: eight allowlisted files, SHA-1 `ddfc1f927ed00b249cac40349ea4e93630c85e0a` and SHA-512 match npm, SHA-256 `cd82edbe8f9309e0b19c94c9c26f3f152d14269a7bbf374ce5499265c3100853`; `dist/cli.js` is byte-identical to the locally tested build. npm lists a provenance attestation; this is not an independent SLSA certification.
- Fresh installation of `@promptaudit/mcp@0.2.4`, fictional data, Linux: `--version` returned 0.2.4; `scan` on text without a pattern returned `{"clean":true,"counts":{}}`, exit 0 and the notice "No known pattern found; this is not proof that the input is free of secrets."; `init --client cursor` on a broken configuration file stopped with "Invalid JSON configuration; no changes." and exit 2; `mask` handled a Unicode email and a card beside separated numbers; the stdio process reported 0.2.4, listed six tools, kept an existing placeholder apart from a new one and restored the original; `scan_text` answered "No known pattern found".
- Registry: the first run `52042843436` stopped because the workflow still named 0.2.3 and its source commit. The workflow now names 0.2.4 and release source `4e8f6652` (`0382b303`), and run `52042997649` succeeded. Official API read-back: 0.2.4 active and latest, published `2026-12-27T02:14:55.868949Z`. Inclusion is not certification or client approval.
- The README recording was regenerated from the published 0.2.3 `mask` command on its fictional example; the renderer accepted the output as identical to the printed example and the saved GIF was decoded separately (1000×758, 29 frames, 20.80 seconds). It is a CLI recording, not an installed AI-client demonstration.
- Not performed: any installed AI-editor session, Windows or macOS runtime, an independent security certification.

## 0.2.3 publication evidence — 26 December 2026

Owner-approved correction release: existing placeholders are reserved, Unicode email addresses are masked completely, and valid card numbers beside separated list numbers are detected. No new detector categories or runtime dependencies.

- GitHub release v0.2.3, source `bd023aad62ccf6974a43ed0a2267e9f1e6aaa167`, is tree-identical to the candidate from PR #27. All eight candidate checks passed.
- Standalone CI passed on Node 22 and 24. Node 22 job log: 204 passed, zero failed, including all fourteen real Git/hook fixtures.
- npm trusted publication run `52020158468` succeeded. Exact version 0.2.3 and `mcpName` were read back. Downloaded archive SHA-1 `cfd50c1b3316a5b83087eb12ca5c4ee16b6e93ae` and SHA-512 match npm; `dist/cli.js` is byte-identical to the tested candidate. The downloaded Node executable reported 0.2.3 and masked a Unicode email and a card beside separated numbers. npm's published provenance refers to the release source above; this is not an independent SLSA certification.
- Registry run `52020483482` succeeded after the first attempt stopped because npm still returned 404. Official API read-back: 0.2.3 active/latest, published `2026-12-26T22:49:25.404596Z`.
- GitHub release pages viewed on desktop 1280×1800 and mobile 375×677. No actual installed AI-editor session, Windows/macOS runtime or independent security certification was tested. The npm README is immutable; the GitHub README now points to 0.2.3, retaining the historical 0.2.2 terminal recording label.


MCP **0.2.2** is published on GitHub and npm. The downloaded npm artifact was verified on 15 December 2026; the detector engine is unchanged. The separate Registry submission succeeded on 15 December 2026; API read-back confirmed 0.2.2 as active and latest.

## 0.2.2 publication evidence — 15 December 2026

Owner approval for npm and the Registry: 15 December 2026. Scope: package description and keywords, the version reported by the server and the version pinned by `init --client`, plus the current README inside the tarball. Tools, detectors, limits and runtime dependencies are unchanged from 0.2.1.

- Immutable [GitHub release v0.2.2](https://github.com/PromptAudit-SaaS/mcp/releases/tag/v0.2.2), source `df8cf9e4d8bf4e35ca66886c4013d02902380a21`. The candidate was staged on `release-0.2.2` (`fb33532`) and squash-merged with an identical tree; `main` was not fast-forwarded.
- Standalone CI completed successfully on Node 22 and 24 for the staged commit and for the release commit ([run 49446725986](https://github.com/PromptAudit-SaaS/mcp/actions/runs/49446725986)), with `REQUIRE_GIT_FIXTURES=1`. The logs were not read line by line, so no per-job test count is recorded here. Isolated local preparation: strict types passed, 187 passed, 14 sandbox Git-fixture skips, zero failed; dependency audit clean.
- [npm publication workflow 49446958434](https://github.com/PromptAudit-SaaS/mcp/actions/runs/49446958434) completed successfully using GitHub OIDC. npm latest is 0.2.2; its manifest carries `mcpName: io.github.PromptAudit-SaaS/mcp` and no runtime dependencies. npm exposes a provenance attestation; this check does not claim an independently verified SLSA level.
- Downloaded npm tarball: eight allowlisted files, SHA-1 `6344467d60bb47f2c627fedf12fa6e350fb405d7` as listed by npm, SHA-256 `1e1798303f1faecba330e4c535e9823daca50803ec14759d5400521e3797bb6b`. Its `dist/cli.js` is byte-identical to the locally tested build.
- Actual published artifact through `npx -y @promptaudit/mcp@0.2.2`, fictional data, Linux: `--version` returned 0.2.2; the README `mask` example produced output byte-identical to 0.2.1 with the source file unchanged; `init --client cursor` previewed without changes.
- [Separate Registry workflow 49447843948](https://github.com/PromptAudit-SaaS/mcp/actions/runs/49447843948) completed with GitHub OIDC and the Sigstore-verified pinned publisher v1.8.1 after the exact npm version and ownership marker were checked. The [official Registry API](https://registry.modelcontextprotocol.io/v0.1/servers?search=io.github.PromptAudit-SaaS/mcp) returned version 0.2.2, status `active`, `isLatest: true`, published at `2026-12-15T02:34:25.128376Z`. Inclusion is not certification or approval for regulated workloads.
- Not performed: Windows or macOS checks, any installed AI client with this version (including Claude Code), the full stdio tool round trip against the downloaded artifact, a Shield republish. Directory listings other than the Registry were not re-read.

## 0.2.0 publication evidence — 2 December 2026

- Immutable [GitHub release v0.2.0](https://github.com/PromptAudit-SaaS/mcp/releases/tag/v0.2.0), source `677db578cd36d2584404a466363e3ca1e9f5b3be`.
- Standalone CI on that commit, [run 46898533548](https://github.com/PromptAudit-SaaS/mcp/actions/runs/46898533548): Node 22 and 24 completed successfully. The preceding source-identical run 46898159207 was read in full: 197 tests each, zero failures, zero skips, including all 14 real Git fixtures.
- [npm publication workflow](https://github.com/PromptAudit-SaaS/mcp/actions/runs/46898746539) completed successfully with a provenance statement. npm latest is 0.2.0; its manifest carries `mcpName: io.github.PromptAudit-SaaS/mcp`, the `promptaudit-mcp` executable entry and no runtime dependencies.
- Downloaded npm tarball: eight allowlisted files, registry SHA-512 integrity matched. SHA-256: `998af0293c5f6180f27f974ea50345e60c925189951037f003f2a36147eaaec0`. npm exposes a provenance attestation; this check does not claim an independently verified SLSA level.
- Actual downloaded Node artifact, fictional data, Linux: version; the README `mask` example with the source file unchanged; `scan` counts and exit code 1; stdio initialization with six tools, and eight tools with `--root`; `mask_file` on a CSV with the session reference in the text content; refusals for a parent path, an absolute outside path and a symbolic link; `scan_file`; a session from one process unknown to another; `npx -y @promptaudit/mcp@0.2.0 --root <directory>` offering eight tools; `init --client cursor` preview without changes.
- [Separate Registry workflow](https://github.com/PromptAudit-SaaS/mcp/actions/runs/46900613307) completed with GitHub OIDC and the Sigstore-verified pinned publisher v1.8.1. The [official Registry API](https://registry.modelcontextprotocol.io/v0.1/servers?search=io.github.PromptAudit-SaaS/mcp) returned version 0.2.0, status `active`, latest, published at `2026-12-02T14:16:15.798233Z`. Inclusion is not certification or approval for regulated workloads.
- Not performed: Windows or macOS checks, any installed AI client with this version, a Shield republish.
- Observed: plain `init` stops with the generic error when a directory on a client's configuration path is a symbolic link (for example a linked `~/.config`), because linked paths are refused by design; naming another client explicitly works.

## 0.2.1 publication evidence — 4 December 2026

- Immutable [GitHub release v0.2.1](https://github.com/PromptAudit-SaaS/mcp/releases/tag/v0.2.1), approved source `1b771e3f17e5806382ec905cb104a3904595be6e`.
- [npm publication workflow 47264400026](https://github.com/PromptAudit-SaaS/mcp/actions/runs/47264400026) succeeded with GitHub OIDC/provenance and 201 tests, zero failures, including real Git fixtures. No long-lived npm token is used.
- npm artifact read-back: version 0.2.1; SHA-1 `deff451167d1e3a64a5f548d021bb02d8551081e`, matching the owner's npm confirmation. The prior read-back compared its contents with the approved candidate and exercised CLI/stdio with fictional input. npm responses were temporarily inconsistent; the unencoded scoped version URL returned 0.2.1 again during this documentation update.
- Owner Windows Claude Desktop screenshots on 4 December 2026 show one fictional email masked as `[EMAIL_1]`, a returned session reference, and successful restoration. The exact running version is not displayed. Names without titles and company names remained unmasked; custom-term masking was not tested. No full Windows/macOS or client certification is established.
- Glama screenshots show release 0.2.1, average TDQS 3.8/5 over five evaluated tools and Maintenance B. The evaluation commentary quotes earlier wording and does not match the revised descriptions; whether the issue is caching, extraction or another cause is unverified. No rating improvement is established. Six tools are offered by default and two additional file tools with `--root`; there is no `restore_file` tool.
- [Separate Registry workflow 47268791393](https://github.com/PromptAudit-SaaS/mcp/actions/runs/47268791393) completed successfully after explicit owner approval. Exact npm version/ownership checks, Sigstore publisher verification, descriptor validation and GitHub OIDC authentication all succeeded. The official Registry API returned version 0.2.1, status `active`, `isLatest: true`, published at `2026-12-04T04:44:48.071831Z`. This confirms listing, not certification or endorsement.
- GitHub documentation pins are updated separately; this does not rewrite the immutable README inside npm 0.2.1. No npm republish, website, customer data or tool behaviour change.

The following preparation notes are historical evidence recorded before publication.

## 0.2.0 release preparation — 2 December 2026

Package, CLI/stdio version, setup target and registry descriptor are aligned to **0.2.0**. Owner approval for publication was given on 2 December 2026. Publication evidence is in the section above.

Added:

- `mask_file` and `scan_file`: one named UTF-8 file below a single project directory, 1 MB limit, links and outside paths refused, read-only. Off by default: both tools exist only when the server is started with `--root <directory>` (no start-directory fallback; filesystem root and home directory refused); `--no-files` removes them again.
- Cell-wise masking for CSV/TSV with a table-shape check after masking; value-wise masking for JSON and JSON Lines; plain-text fallback reported as `text`.
- `scan_json`, and the 60-minute session note in the `mask_*` tool descriptions (directory feedback on tool completeness).
- npm `homepage` pointing to the repository README; README restructured (purpose, example, quick start first).

Changed behaviour of existing tools:

- `mask_text` and `mask_json` return the same JSON payload (masked text, `session_id`, counts) in the text content as in `structuredContent`; 0.1.4 returned only the masked text there. Found in an installed desktop client that showed its model the text content only.
- A masking result above 1 million characters is refused; a restoration above 2 million output characters is refused before assembly, including JSON escaping.
- Sessions are removed by an unreferenced timer at expiry, not only on the next tool call. This is reference removal, not physical memory erasure.
- Session references come from `node:crypto`; 0.1.4 used the WebCrypto global, which a plain Node 18 module does not have.
- `scan --staged` also selects staged type changes (regular file ↔ link); a resulting link entry is refused as before.

Unchanged: the Shield detector set and Shield 0.1.2, the CLI `mask` command, hook and setup behaviour.

Evidence before publication, fictional data only:

- Standalone CI on branch `release-0.2.0`, commit `60a09aea094db8ed1f77468a7ab9ee87589a5508`, [run 46898159207](https://github.com/PromptAudit-SaaS/mcp/actions/runs/46898159207): Node 22 and Node 24, 197 tests each, zero failures, zero skips, including all 14 real Git fixtures; strict type check, frozen-lockfile install, dependency audit without advisories, release policy on the actual tarball (eight allowlisted files, executable 0.2.0) and MCPB manifest validation passed.
- Local (Linux, Bun 1.4.4): 183 passed, 14 Git fixtures skipped by sandbox policy, 0 failed. The built tarball's executable ran `mask` under Node 18.20.8, 22 and 24.
- The built executable was driven over stdio: six-tool discovery without `--root`, eight-tool discovery with `--root`, `mask_file` on a CSV with a session reference in the text content, refusals for a parent path, an absolute outside path and a symbolic link. Responses contained no originals; source files were unchanged.
- The README example (`mask notes.txt`) and the `scan` exit code were reproduced with the built executable.
- The bundle imports only `node:child_process`, `node:crypto`, `node:fs`, `node:os` and `node:path`.

Not verified: Windows and macOS path and hook behaviour; behaviour in an installed MCP client with this version (an earlier candidate was exercised in Claude Desktop, the final one was not); `npx … --root` through the npm wrapper before the artifact exists.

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
Local acceptance, 27 December 2026 (Zurich): independently assembled source with vendored Shield: 257 passed, 14 skipped, zero failed. The skipped cases are the real Git/hook fixtures because this sandbox refuses temporary git repositories. All Shield test documents and the already installed development-only provider SDKs were supplied in the isolated copy; they are not runtime dependencies or tarball contents. Strict package typecheck passed. The actual npm-pack archive contained eight allowlisted regular files; SHA-256 86d588678c9b0e7bb1d10912feb37dd47eface6fac8e1c60a885e1f56bce9d0d. The extracted Node CLI reported 0.2.3, preserved scan JSON and returned its new pattern-only warning, and its real stdio process masked/restored a fictional Unicode email, an existing token and a card beside numbers. Local MCPB/Registry metadata was assembled; no external submission occurred. This is a later local candidate, not the published immutable 0.2.3 archive.
