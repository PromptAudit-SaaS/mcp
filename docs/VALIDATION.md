# Unreleased validation gaps — 28 November 2026

- The previous local run recorded 13 real Git fixture tests as skipped. A later sandbox run allowed repository creation but refused `git add`; it recorded 13 passing and 9 failing tests in scan-hook.test.ts. These failures occurred during fixture preparation, not a completed product check. Neither run establishes that Git integration is correct or defective.
- Real staged-index inspection and commit refusal/acceptance must be measured on GitHub with `REQUIRE_GIT_FIXTURES=1`. The new Node 22/24 workflow has been prepared; its outcome is not yet verified.
- POSIX hook behaviour has not been measured on Windows or macOS. Local hook removal/bypass, compromised developer machines and concurrent filesystem replacement remain outside any guaranteed enforcement boundary.
- This source update is not an npm release. Published 0.1.3 does not have the new directory, staged-scan or hook commands. No MCPB artifact or external directory listing is published by this change.
- No new detection formats or AHV detector were added. The supported MIT Shield patterns remain unchanged. No universal false-positive rate, throughput or security guarantee is claimed.

Historical evidence: internal protocol 0365 recorded 136 passing and 13 skipped tests. A skipped test is not a pass and an internal hash is not certification.
