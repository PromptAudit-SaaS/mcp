# Security policy

## Reporting a vulnerability

Do not post real credentials, personal records or unmasked examples in issues, discussions or pull requests.

Use GitHub's private vulnerability reporting **if enabled** for this repository. Otherwise contact **info@promptaudit-vault.ch** with the package/version, affected operation, expected boundary and a minimal reproduction using fictional data. Do not attach live keys or memory dumps. No response-time or remediation-time guarantee is offered here.

## Scope and limits

- The MIT MCP package is a local stdio server and CLI, not an automatic prompt interceptor or a centrally enforced firewall.
- Supported patterns can miss sensitive values and flag benign values. A `clean` result is not proof that an input contains no secrets.
- Restoration tools deliberately return originals to the calling MCP client. That client may forward them to a model.
- Local hooks can be removed or bypassed. They inspect changed staged text files, not all historical commits, remote pushes or all developer activity.
- Incomplete, binary, linked or over-budget input is refused by the scanner. Refusal is not a successful inspection.
- Maps are process-local and time-limited; JavaScript does not guarantee physical memory erasure. Operating-system dumps, compromised devices and clients are outside this boundary.
- The package makes no network requests. Package installation tools such as npm/npx may download artifacts.

## Versions

Reports for all versions are welcome. Fixes are normally prepared for the current development line; no older-version support window is promised. Published versions remain immutable. The proprietary PromptAudit platform is not part of this repository.