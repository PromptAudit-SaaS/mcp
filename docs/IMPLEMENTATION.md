# Local commit checks: implementation scope

- Keep the MIT Shield core unchanged. Reuse its supported patterns; do not promise zero false positives, AHV support or a fixed throughput.
- Preserve stdin scan output and exit codes: 0 no supported match, 1 supported match, 2 incomplete/error. Directory scans are explicit, bounded and read-only.
- `scan --staged` reads full staged blobs for added/modified/copied/renamed paths, not working-tree copies or diff context. Refuse binary, symlink, submodule, unmerged and excessive input rather than reporting it clean.
- Install a repository-local pre-commit hook only with `hook install --write`. Refuse existing unrelated hooks and custom hooksPath; never execute or replace them. Run a previously installed local Node executable and CLI bundle, never download code at commit time.
- Tests must drive actual Node/Git processes with fictional fixtures. Check partial staging, first commits, worktrees, path quoting, failed processing and unchanged hooks.
- English documentation must distinguish measured tests from certifications and local checks from central enforcement. CI uses supported Node versions; standalone workflow deployment and external registry acceptance remain separate steps.
- Current Smithery publishing requirements must be checked before adding deployment configuration. A remote gateway must not undermine local-only originals.
