# PromptAudit MCP

[![GitHub stars](https://img.shields.io/github/stars/PromptAudit-SaaS/mcp?style=flat&label=GitHub%20stars)](https://github.com/PromptAudit-SaaS/mcp)

[See the before/after](#see-it-work) · [Connect your client](#connect-your-client) · [Report a fictional counterexample](https://github.com/PromptAudit-SaaS/mcp/issues)

![PromptAudit MCP – local masking for MCP clients and the CLI](https://raw.githubusercontent.com/PromptAudit-SaaS/mcp/main/assets/banner.png)

**Mask personal data and secrets on your own machine before text reaches an AI model, and put the originals back afterwards.**

An MIT-licensed tool for **local PII detection, secret scanning and reversible data masking** in text and project files. Use the command-line tool independently or the MCP server over stdio. It has zero runtime dependencies and opens no network connections.

![Terminal recording: a notes file with a fictional name, email address, phone number, IBAN, card number, database URL and API key is printed, then the mask command prints the same lines with numbered placeholders](https://raw.githubusercontent.com/PromptAudit-SaaS/mcp/main/assets/demo.gif)

*Recorded from a real run of the published 0.2.4 `mask` command on the fictional file below (`scripts/render-demo.py`); placeholder highlighting was added for readability. The same text is printed in [See it work](#see-it-work).*

For developers looking for **PII masking, secret scanning and local LLM-security guardrails for AI agent workflows**: connect the stdio MCP tools to Cursor, Claude Desktop or Claude Code (manual entries for VS Code and Zed are [documented below](#connect-your-client)), or use the CLI to mask text before sharing it. These are explicit tools, not automatic interception; client configuration and untested integration boundaries are documented below.

`@promptaudit/mcp` · MIT · Node.js 18 or later · 0.3.0 · [npm](https://www.npmjs.com/package/@promptaudit/mcp) · listed in the [official MCP Registry](https://registry.modelcontextprotocol.io/v0.1/servers?search=io.github.PromptAudit-SaaS/mcp) · [release status](#release-status)

[Choose a local workflow](https://github.com/PromptAudit-SaaS/mcp/blob/main/docs/WORKFLOWS.md) · [Open source and organisational requirements](#open-source-and-the-promptaudit-platform)

## See it work

The same example as text:

```bash
npx @promptaudit/mcp@0.3.0 mask notes.txt
```

Before, `notes.txt`:

```text
Customer: Ms Jane Miller, jane.miller@example.com, +41 44 668 18 00
IBAN: GB82 WEST 1234 5698 7654 32
Card: 4242 4242 4242 4242
DATABASE_URL=postgres://app:fictional-password@db.example.com:5432/crm
OPENAI_API_KEY=sk-proj-FICTIONALfictionalFICTIONALfictional1234567890abcd
```

After, printed to the terminal; the file itself is not changed:

```text
Customer: Ms [NAME_1], [EMAIL_1], [PHONE_1]
IBAN: [IBAN_1]
Card: [CREDIT_CARD_1]
DATABASE_URL=[DATABASE_URL_1]
OPENAI_API_KEY=[SECRET_1]
```

All values are fictional. This is the output of the `mask` command. Values the patterns do not recognise stay as they are, so review the result before you share it.

- **Nothing leaves your machine at runtime:** zero runtime dependencies and no network connections. `npx` itself may download the package.
- **Checked, not guessed:** IBANs (mod-97), payment cards (Luhn) and ABA routing numbers are masked only when the checksum passes, not on digit patterns alone.
- **Reversible:** the placeholder map stays in local process memory. Over MCP, restoring returns the originals to the calling client.
- **File tools are opt-in:** `mask_file` and `scan_file` exist only when the server is started with `--root <directory>`, so a default installation and directory listings show seven tools. See [Project files](#project-files).

## Connect your client

Requires Node.js 18 or later and the client. Choose **one** client below: Cursor and Claude Desktop through `init`, Claude Code through its own command, VS Code and Zed through a manual entry. `npx` may download the package; the running server opens no network connections.

### Cursor

```sh
npx @promptaudit/mcp@0.3.0 init --client cursor
npx @promptaudit/mcp@0.3.0 init --client cursor --write
```

### Claude Desktop

```sh
npx @promptaudit/mcp@0.3.0 init --client claude
npx @promptaudit/mcp@0.3.0 init --client claude --write
```

**Run the first line, review the proposed configuration, then run the second only if you accept it.** Existing unrelated servers are preserved, existing configuration is backed up, and conflicting entries are refused. Restart the client if required, then check that PromptAudit's tools appear.

### Claude Code

```sh
claude mcp add --transport stdio --scope project promptaudit -- npx -y @promptaudit/mcp@0.3.0
claude mcp get promptaudit
```

Claude Code is configured with its own command, not with `init`. `--scope project` writes `.mcp.json` in the current project: review it before committing, and approve the server when Claude Code asks. The second line shows whether the server connected. This follows the [Claude Code MCP documentation](https://code.claude.com/docs/en/mcp); an installed Claude Code session has not been verified here.

### VS Code (manual entry)

```json
{
  "mcpServers": {
    "promptaudit": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "@promptaudit/mcp@0.3.0"],
      "tools": ["*"]
    }
  }
}
```

`init` does not configure VS Code. The [VS Code MCP configuration reference](https://code.visualstudio.com/docs/agents/reference/mcp-configuration) describes a top-level `mcpServers` object in `.mcp.json` at the workspace root or in `~/.copilot/mcp-config.json`. Merge the `promptaudit` entry into the existing object; do not replace the file. The older `.vscode/mcp.json` uses a different `servers` format that the vendor documents as deprecated. This entry follows vendor guidance read on 30 December 2026; an installed VS Code session has not been verified here.

### Zed (manual entry)

```json
{
  "context_servers": {
    "promptaudit": {
      "command": "npx",
      "args": ["-y", "@promptaudit/mcp@0.3.0"],
      "env": {}
    }
  }
}
```

`init` does not configure Zed. The [Zed MCP documentation](https://zed.dev/docs/ai/mcp) describes local entries under `context_servers` in the Zed settings (`Settings → AI → MCP Servers`). Merge the entry into existing settings without replacing other entries. A green indicator means the local server is running, not that masking is complete; real Zed tool calls have not been verified here.

Try with fictional data: ask your assistant to call `mask_text` on `Email: jane.miller@example.com`. Keep the returned `session_id`; use it with `restore_text` and the returned masked text to try the local round trip. Restoration returns the original to the client.

**Not an automatic privacy firewall:** text supplied by your assistant may already have reached its model. Installing this server does not intercept other prompts or tools, and restoration may expose originals to the model. For pre-model masking, use the CLI example above before sharing text, or review the opt-in [project file tools](#project-files) and control other file-reading paths. Unrecognised values remain readable.

See [client configuration and acceptance limits](docs/CLIENTS.md) for platform paths, manual setup and checks not yet performed.

## Quick start

**1. Check a file or a diff, nothing to install first**

```bash
npx @promptaudit/mcp@0.3.0 scan notes.txt
git diff --no-ext-diff | npx @promptaudit/mcp@0.3.0 scan
```

`scan` prints category counts only, never the matched values. Exit code 0 means no supported pattern was detected, 1 means matches, 2 means an input error.

**2. Add it to your MCP client**

Use the [setup above](#connect-your-client): for Cursor and Claude Desktop preview first, then explicitly accept the write; Claude Code, VS Code and Zed each have their own entry there.

`init` profiles: `cursor`, `claude` (Claude Desktop), `windsurf` (legacy path, see [client notes](docs/CLIENTS.md)), `all`.

**3. Use the tools from your assistant**

The client now offers `mask_text`, `scan_text`, `mask_json`, `scan_json`, `restore_text`, `restore_json` and `clear_session`. Masking returns a local `session_id`; restoring with it returns the originals to the client.

## Three ways to use it

| You want to | Use | Where the originals are |
|---|---|---|
| Prepare text, logs or a diff before pasting it into any chat or tool | The CLI: `mask`, `scan`, `scan --staged`, commit hook | They stay on your machine; you share only the masked output |
| Let an assistant mask and restore text or JSON it is working with | The MCP server in Cursor, Claude Desktop, Claude Code or another stdio MCP client | The assistant supplied the text, so its model may already have seen it; restoring returns originals to the client |
| Mask inside your own program, without a model in the loop | The [`@promptaudit/shield`](https://www.npmjs.com/package/@promptaudit/shield) library | In your process only |

A fourth path is opt-in: read-only file tools that mask one named project file (CSV, TSV, JSON, JSON Lines, `.env`, logs, source code) inside a directory you choose. The assistant can then work from the masked version instead of reading the file itself; values the patterns miss stay visible. See [Project files](#project-files).

## What it recognises

- **Secrets:** OpenAI, Anthropic, AWS, GitHub, Slack, Google, Hugging Face, GitLab and npm key formats, private-key blocks, JWTs, Bearer values, database and message-broker URLs with credentials, typical `.env` password, secret and token assignments
- **Personal and payment data:** email addresses, phone numbers in international `+` notation, names after a title in several languages (for example Mr, Frau, Madame, Señor), IBAN for any country code, payment cards, Swiss AHV numbers, US SSN, ABA routing numbers
- **Checked, not guessed:** IBAN (mod-97), payment cards (Luhn) and ABA routing and Swiss AHV are masked only when the checksum passes; US SSNs follow the structural rules
- **Your own terms:** up to 1,000 project names or identifiers per call

This is pattern matching, not language understanding. Details and gaps: [Recognised patterns and limits](#recognised-patterns-and-limits).

## Local discovery vs. cloud-based DLP APIs

Sensitive-data discovery can mean several different jobs. PromptAudit MCP checks supported patterns in explicitly selected text and local project files; it does not inventory an organisation's databases or replace a managed DLP system.

| Approach | What it helps answer | Data-flow boundary to review |
|---|---|---|
| Metadata catalogue and data lineage | Which datasets exist, who owns them and how they move | Catalogue metadata, connectors and access permissions; content scanning depends on the implementation |
| API-based content detection | Does supplied content contain supported sensitive information? | Content sent for inspection reaches the API operator; review deployment, retention and processing terms |
| PromptAudit MCP / CLI | Which supported patterns occur in selected local text or files, and how can I mask them? | Detection runs locally without network calls; what the user or MCP client subsequently sends remains outside the tool's control |

Use the **CLI before sharing** when originals must not reach a model. An MCP client may already have sent text to its model before calling a tool, and MCP restoration returns originals to that client. Local processing is not a guarantee against disclosure through other tools, memory dumps or a compromised device. Installation through `npx` may contact npm; a reviewed, preinstalled executable can run offline.

### Coverage, not compliance claims

| Data type | Built-in support | Important limit |
|---|---|---|
| IBAN, including Swiss and other country codes | Pattern plus mod-97 check | Not proof that an account exists or belongs to a person |
| Swiss AHV | EAN-13 check digit on `756` identifiers | Not identity verification; JSON numbers stay unmasked |
| Payment cards | Pattern plus Luhn check | Does not identify every payment-data field |
| US SSN and ABA routing numbers | SSN structural rules; routing checksum | No general national-identifier coverage |
| Email and international phone numbers | Text patterns | Domestic phone formats and obfuscated values may be missed |
| Names | Following a title such as Mr, Ms, Dr, Herr, Frau, Madame, Monsieur, Signora, Señor, Senhora or Mevrouw | The title list is not exhaustive; names without a title stay unmasked |
| Secrets and credential URLs | Supported provider key formats, private keys, JWTs, Bearer values, password/secret/token assignments and credential-bearing database/broker URLs | New formats, encoded values and complex assignments may be missed |
| Project-specific terms | Explicit custom terms per call | Terms must be supplied; they are not learned automatically |

Swiss AHV numbers are checked with EAN-13 and masked as `AHV`; this does not verify identity. There is no dedicated Swiss UID detector. Other Swiss protection rules in the separate proprietary Guard must not be attributed to this MIT tool. JSON keys and numeric values remain unmasked. Detection or masking alone does not establish DSG, GDPR or other legal compliance, and the package creates no audit vault or sealed evidence records.

## What it does not do

Only explicitly supplied text, JSON or explicitly named project files are processed. Installing this server does not automatically intercept prompts or other tools. Masking later cannot undo disclosure of originals already sent to a model.

No registration, telemetry or licence checks. No proprietary platform modules.

## Open source and the PromptAudit platform

This package and its core, [`@promptaudit/shield`](https://github.com/PromptAudit-SaaS/shield), are MIT-licensed and complete on their own. They need no account and contact no PromptAudit service.

[PromptAudit](https://promptaudit.ch) is a separate, proprietary Swiss platform for encrypted document exchange and for audit evidence of AI use in organisations. None of its code is part of this package, and the package does not unlock, require or report to it.

### From a local workflow to an organisational requirement

Start with the MIT tool when you need an explicit, application-controlled masking step. If your organisation also needs browser workflows, encrypted document exchange or evidence of captured AI use, review the separate platform rather than assuming this package provides those capabilities:

| Requirement | Where to evaluate it | Boundary |
|---|---|---|
| Local text, JSON or explicit project-file preparation | This package and the [Shield library](https://github.com/PromptAudit-SaaS/shield) | Pattern coverage only; no automatic interception or compliance guarantee |
| Recognised-data masking in supported browser AI workflows | [PromptAudit Guard](https://promptaudit.ch/anleitung) | Browser/tool coverage and detection limits apply; this MIT package is not the Guard |
| Prepare masked input and restore a reply locally | [AI automation workflow](https://promptaudit.ch/ki-gateway) | Review unrecognised values before forwarding; not a universal model integration |
| Encrypted incoming and outgoing document exchange | [SecureDrop](https://promptaudit.ch/securedrop) and [SecureSend](https://promptaudit.ch/securesend) | Separate products and access requirements; not supplied by this package |
| Review requirements for captured AI-use evidence | [Organisational evaluation](https://promptaudit.ch/demo-anfrage) | Integrity evidence does not prove detection completeness, absence of disclosure or legal compliance |

Using or contributing to the open-source tools does not require a platform account, paid subscription or sales contact. The platform does not receive your package inputs or local mappings. International teams can evaluate the MIT tools independently; platform availability, contracts and deployment suitability require a separate assessment.

## Contents

- [Local discovery vs. cloud-based DLP APIs](#local-discovery-vs-cloud-based-dlp-apis)
- [Setup: preview first, write explicitly](#setup-preview-first-write-explicitly)
- [Claude Code and enterprise review](#claude-code-and-enterprise-review)
- [Tools and data flow](#tools-and-data-flow)
- [Custom terms and JSON](#custom-terms-and-json)
- [Project files](#project-files)
- [Terminal and CI](#terminal-and-ci)
- [Recognised patterns and limits](#recognised-patterns-and-limits)
- [Release status](#release-status)
- [Development and testing](#development-and-testing)

## Setup: preview first, write explicitly

```bash
npx @promptaudit/mcp@0.3.0 init
npx @promptaudit/mcp@0.3.0 init --client cursor --write
```

Clients: `claude` (Claude Desktop), `cursor`, `windsurf`, `all`. Without an explicit selection, only existing configuration directories are considered; this does not check whether the application is installed or running. Explicit client selection may create its directory. Configuration is never changed without `--write`. Existing files receive a private backup alongside the original; unrelated servers are preserved. Conflicting PromptAudit entries, invalid JSON and symbolic links are rejected, not overwritten. When configuring multiple clients, earlier changes may remain if a later client has a conflict.

| Client profile | Configuration file |
|---|---|
| Cursor | `~/.cursor/mcp.json` |
| Windsurf (legacy path; confirm your installed version first, see [client notes](docs/CLIENTS.md)) | `~/.codeium/windsurf/mcp_config.json` |
| Claude Desktop, macOS | `~/Library/Application Support/Claude/claude_desktop_config.json` |
| Claude Desktop, Windows | `%APPDATA%/Claude/claude_desktop_config.json` |
| Claude profile, Linux | `~/.config/Claude/claude_desktop_config.json` (not a claim of official Linux support) |

These file profiles are automatically tested with fictional configurations, not real editor installations. Current application versions may require different paths or additional permissions. Claude Code is not an automatically configured profile in this release. VS Code and Zed are not `init` profiles either; use the [manual entries](#connect-your-client).

Alternatively, configure a stdio MCP client manually:

```json
{
  "mcpServers": {
    "promptaudit": {
      "command": "npx",
      "args": ["-y", "@promptaudit/mcp@0.3.0"]
    }
  }
}
```

`npx` itself may download the package from npm. For offline use, install the published package locally in advance and configure the local `promptaudit-mcp` executable. The package itself opens no network connections.

## Claude Code and enterprise review

Claude Code is configured with [its own command](#claude-code); `init --client claude` targets Claude Desktop, not Claude Code.

Review project configuration and client permissions before use. That command is documented against vendor guidance, not an end-to-end client certification. Installing a server does not prevent original text reaching a model through other tools.

[Enterprise integration and security review](https://github.com/PromptAudit-SaaS/mcp/blob/main/docs/ENTERPRISE.md) · [Client configuration](https://github.com/PromptAudit-SaaS/mcp/blob/main/docs/CLIENTS.md) · [Registry submission descriptor](https://github.com/PromptAudit-SaaS/mcp/blob/main/server.json) · [Official MCP Registry entry](https://registry.modelcontextprotocol.io/v0.1/servers?search=io.github.PromptAudit-SaaS/mcp).

## Tools and data flow

| Tool | Output | Behaviour on repeated calls |
|---|---|---|
| `mask_text` | Masked text, category counts and a local `session_id`; no mapping table | New session by default; optional explicit continuation; not idempotent |
| `scan_text` | Category counts and `clean`; no matched values or session | Idempotent |
| `mask_json` | Masked JSON string values, categories and `session_id` | New session by default; optional explicit continuation |
| `restore_json` | **Originals returned to the client**, JSON-escaped | Idempotent within the session |
| `restore_text` | **Originals returned to the calling client** | Idempotent within a valid session |
| `clear_session` | `cleared: true` or `false`; no originals | Removes one session immediately; repeated clear returns `false` |
| `scan_json` | Category counts and `clean` for JSON string values; no matched values or session | Idempotent |
| `mask_file` | Masked content of one project file, `format`, `bytes`, `lines`, category counts and `session_id`; the file is not modified | New session by default; optional explicit continuation |
| `scan_file` | Category counts, `clean`, `format`, `bytes` and `lines` for one project file; no content, matched values or session | Idempotent |

`scan_json`, `mask_file` and `scan_file` were added in 0.2.0; the two file tools exist only when the server is started with `--root <directory>`. All four MCP tool annotation hints are declared. These are descriptive metadata, not technical access controls or external quality assurances.

**Response format since 0.2.0:** `mask_text`, `mask_json` and `mask_file` return the same JSON object in the text `content` block and in `structuredContent`: `masked`, `session_id`, `counts` and any file metadata. Clients that consume only text can therefore obtain the restoration reference. Use the `masked` field (not the complete response envelope) and its `session_id` for restoration. This does not guarantee a model will call the tool correctly; an owner-provided Windows Claude Desktop screenshot on 4 December 2026 shows one successful email mask/restore round trip after restarting with `@latest`; the exact running version is not shown, and this is not complete client or OS validation. 0.1.4 returned only the masked text in the `content` block.

**Restoration boundary:** `restore_text` and `restore_json` return originals in MCP responses. The client may pass them to its model. If originals must remain exclusively local, use the Shield library outside the model context for restoration, not the MCP tool. The mapping table itself stays in the server process.

Sessions expire no later than **60 minutes after creation**, not after inactivity. Limits: 500 sessions and 8 million stored mapping characters; older sessions may be evicted earlier. Maximum input: 1 million characters per call. Placeholders can be longer than the values they replace: a masking result above 1 million characters is refused with a fixed message instead of returning something that could not be restored, and a restoration whose output would exceed 2 million characters is refused before it is assembled. Expired sessions are removed by a timer in the server process, not only on the next tool call. Sessions cannot be recovered after the process exits. Removing references does not guarantee physical RAM erasure; the operating system, memory dumps and the client are outside this boundary.

## Custom terms and JSON

`mask_text`, `scan_text`, `mask_json`, `scan_json`, `mask_file` and `scan_file` optionally accept `custom_terms`: up to 1,000 terms of 1–256 UTF-16 code units each. Whole-word matching, case-insensitive, no regular expressions. Terms apply only to that call and extend the built-in patterns.

```json
{"name":"mask_json","arguments":{"json":"{\"project\":\"Orion\",\"contact\":\"jane@example.com\",\"amount\":9007199254740993}","custom_terms":["Orion"]}}
```

For JSON, always use `restore_json` with the returned `session_id`: quotes and line breaks in originals are escaped correctly. `restore_text` is not a JSON serializer. Restoration is still deliberate disclosure to the client. Custom terms produce the `TERM` category. Placeholder-like values are reserved in the new JSON/custom-term path; the legacy text path without a term list is unchanged.

## Project files

Available from 0.2.0. Try it with fictional data first.

**Off by default.** The server has no file access unless it is started with `--root <directory>`. Without that option the seven text, JSON and session tools exist; the directory the client happens to start the server in is never used.

`mask_file` reads **one named file** and returns its masked content; `scan_file` returns category counts only. Neither tool writes, renames or deletes anything, lists directories or follows links.

```json
{"name":"mask_file","arguments":{"path":"data/customers.csv"}}
```

```text
id,dsn,note                                          id,dsn,note
1,postgres://user:fictional@db.example.com/app,keep  1,[DATABASE_URL_1],keep
```

**Project directory.** Files are read only below the one directory named with `--root <directory>`. The filesystem root and the user's home directory are refused; a `--root` that is missing or too broad stops the server at start instead of starting without file tools.

```json
{ "mcpServers": { "promptaudit": { "command": "npx", "args": ["-y", "@promptaudit/mcp@0.3.0", "--root", "/absolute/path/to/project"] } } }
```

With a reviewed local copy, use `"command": "node"` and `"args": ["/absolute/path/to/dist/cli.js", "--root", "/absolute/path/to/project"]` instead.

`--no-files` removes both file tools from discovery and from calls even when `--root` is set, for example in a shared configuration.

**Refused, with a fixed reason and without partial output:** paths that resolve outside the project directory (decided before any filesystem access), symbolic links anywhere on the path, directories and special files, files above 1 MB, files that are not UTF-8 text or contain NUL bytes, and files with more than 10,000 distinct detected values. PDF, Office documents and images are therefore not supported.

**Structure by file extension.** The response field `format` names what was applied:

| Extension | `format` | Masked unit | Kept unchanged |
|---|---|---|---|
| `.csv` | `csv` | Each cell; delimiter comma, semicolon, tab or vertical bar, detected from the first line | Delimiters, line endings, quoting of untouched cells, number of cells per row (checked after masking) |
| `.tsv`, `.tab` | `tsv` | Each cell | As above |
| `.json` | `json` | String values | Keys, number lexemes, whitespace |
| `.jsonl`, `.ndjson` | `jsonl` | String values per line | Keys, numbers, line endings |
| anything else | `text` | Whole text | Text between matches |

Cell-wise masking exists because plain-text patterns can cross column borders: a credential URL or `PASSWORD=` value otherwise extends over the following commas, and tab-separated digit columns can be read as one card number. A file that does not parse in its declared format is masked as plain text and reported as `text`: masking is never skipped, only the structure promise is dropped. Structure handling covers up to 200,000 cells or 50,000 JSON lines; larger files within the 1 MB limit are masked as plain text.

**Limits that matter.**

- Detection is the same pattern set as for text. Values it does not recognise are returned to the caller **unmasked**, including every JSON key and JSON number, names without titles, addresses and most `.env` values whose key is not a password/secret/token name.
- The file tools are a separate read path. Client rules that deny the client's own file reading do not apply to them; deny the tool in the client or start the server without `--root`.
- Restore a masked JSON file with `restore_json`. `restore_text` reinserts originals as they were: in a CSV, an original containing a double quote is not re-escaped.
- The path check and the read are separate steps. A process that can replace directories inside the project while the tool runs is outside this boundary, as are hard links created inside the project. The opened file itself is validated, not only its name.
- Windows and macOS were not exercised; tests ran on Linux with fictional files.

## Terminal and CI

```bash
promptaudit-mcp mask prompt.txt
git diff --no-ext-diff | promptaudit-mcp scan
promptaudit-mcp scan fixture.txt
```

The CLI keeps JSON on stdout and writes a content-free pattern summary to stderr: “No known pattern found” or “Known patterns found”. Setup distinguishes invalid JSON, invalid object shape and a conflicting PromptAudit entry; these refusals keep the configuration unchanged and do not print its contents. These wording improvements were included in earlier releases and are retained in this candidate.

`scan` exit codes: 0 = no supported pattern detected, 1 = matches, 2 = input/processing error. `clean: true` means only “no supported pattern detected”. `mask` does not rewrite the source file. Output may contain undetected sensitive data and must be reviewed before sharing. The CLI reads a file only when it is explicitly supplied. The MCP server reads files only through the two opt-in file tools above and has no Git access tools. The CLI `mask` command masks files as plain text.

Useful as a local building block for text preparation, support logs and Git diffs. Non-developers can also use a compatible MCP client; the data flow, not the profession, determines suitability. Lovable or web chats can receive text already masked locally, but there is no direct automatic integration with this stdio server.

### Directory and staged checks

The following commands are available since 0.1.4. Install and review the exact npm artifact locally before use. Hooks require a fixed local executable, not a runtime `npx` download.

```sh
node /absolute/path/to/local/cli.js scan ./config
node /absolute/path/to/local/cli.js scan --staged
node /absolute/path/to/local/cli.js hook install             # preview only
node /absolute/path/to/local/cli.js hook install --dry-run   # preview only
node /absolute/path/to/local/cli.js hook install --write
```

`scan --staged` inspects the **full staged blob** of each added/modified/copied/renamed file, not the working-tree copy and not just added diff lines. Removed files are excluded. This can flag supported sensitive values that were already present in a changed file. Reports contain category counts and inspected-file count, never matched values or filenames. Counts are unique matched values per category per file, summed across files; they are not necessarily occurrence counts.

Directory scanning includes dotfiles, skips `.git` and `node_modules`, and does not follow symbolic links. Limits: 128 files, 4,096 visited entries, 16 directory levels, 4 MB and 1 million UTF-16 code units per file, 8 MB total. Input must be UTF-8 text without NUL bytes; files with other binary formats may not be recognizable. Unsupported binary/linked/submodule/unmerged/over-budget input returns exit 2, without a partial clean report. Direct stdin diff scanning remains text-pattern inspection, not a Git-aware parser.

Hooks run a preinstalled local Node executable and this CLI bundle with `scan --staged`: no package download at commit time. Existing unrelated hooks, custom `core.hooksPath` settings and linked destinations are refused and left unchanged. Integrate manually with an existing hook rather than overwriting it. Preview writes nothing; installation requires `--write`. Because nothing existing is replaced, the hook installer creates no replacement backup. The existing MCP client setup retains its backup behaviour.

An installed hook refuses commits for exit 1 **and** exit 2. A missing/moved runtime or CLI also refuses the commit. Git hooks can be bypassed or removed and are not centralized enforcement. There is no automatic push protection, historical scan or protection for every credential format. Review false positives locally; do not treat a blocked commit as proof of an actual leaked key. The POSIX hook is intended for Git environments with `sh`; platform-specific use still requires validation.

## Recognised patterns and limits

OpenAI, Anthropic, AWS, GitHub, Slack, Google, Hugging Face, GitLab and npm key patterns; private-key blocks; JWTs; credential-bearing PostgreSQL/MySQL/MongoDB/Redis/AMQP URLs; Bearer values; typical `.env` password/secret/token assignments; IBAN; payment cards; Swiss AHV with EAN-13 check digit; US SSNs; ABA routing; email; international phone numbers; names following a supported title (English, German, French, Italian, Spanish, Portuguese, Dutch, Scandinavian and Turkish forms; not exhaustive).

These rules are pattern matching, not language understanding. New key formats, names without titles, free-form addresses, encoded values and complex or multiline `.env` values may remain undetected. `mask_json` processes serialized JSON: string values only, at most 64 nesting levels and 50,000 strings. Keys, number lexemes (including large integers), whitespace and structure remain unchanged and **unprotected**. Invalid input is rejected. CSV/TSV are processed cell by cell only through `mask_file` and `scan_file`. Free-text masking does not guarantee syntax preservation. Version 0.2.3 reserves existing placeholder-like input instead of reissuing its tokens. Normalization removes invisible characters and folds full-width characters; restoration returns the normalized matched values.

## New in 0.3.0

This document describes published **0.3.0**. It offers seven tools by default, or nine with `--root`. npm artifacts and the active, latest Registry listing were read back on 2 January 2027; see the verified evidence in [RELEASE.md](https://github.com/PromptAudit-SaaS/mcp/blob/main/RELEASE.md).

- **Continue a session.** `mask_text`, `mask_json` and `mask_file` accept an optional `session_id` from an earlier masking result. The same value then keeps its placeholder across calls and new values receive the next numbers. An unknown, expired or cleared id is refused with `Unknown or expired session.`; no new session is started in its place. The 60 minutes still count from the first call. Growth counts against the 8,000,000 stored characters: other sessions are evicted first, the continued one is never dropped for its own growth, and a call that cannot fit is refused. Without `session_id` every call starts its own numbering, as before.
- **`clear_session`.** Removes one session and its expiry timer immediately and returns only `cleared: true` or `false`. The default tool count becomes seven (nine with `--root`). It is the only tool that is not read-only. Dropping references does not guarantee physical memory erasure in JavaScript.
- **`placeholder_style: "safe"`** on the three masking tools. Default stays `tag` (`[EMAIL_1]`). `safe` returns bracket-free placeholders for YAML, SQL, URLs and unquoted fields, where square brackets change the meaning: `PA_IBAN_001`, and `PA_EMAIL_001@example.invalid` for email addresses (`.invalid` is a reserved, undeliverable domain). Both forms restore with the same `session_id`. A placeholder that directly touches a letter, digit or underscore keeps its brackets so that it stays restorable. Text of this shape that was already in the input is reserved and never restored to a real value.
- **`format_fallback: true`** on `mask_file` and `scan_file` when a `.csv`, `.tsv`, `.json` or `.jsonl` file did not parse in that format and was masked as plain text. `format` already said `text`; the flag makes explicit that the structure was not kept.
- **`--terms-file <path>`** at server start, only together with `--root`, naming a UTF-8 text file below the project directory: one term per line, empty lines and lines starting with `#` skipped, at most 1,000 terms of 1–256 characters. It is read once at start, under the same rules as a project file (no links, 1 MB), and applied to every mask and scan call in addition to `custom_terms`; both lists together may hold 1,000 terms. The terms stay in process memory until the server exits.
- **More patterns**, through the Shield source: Swiss AHV numbers (`756.xxxx.xxxx.xx` or 13 digits, only with a valid EAN-13 check digit; category `AHV`) and Google (`AIza…`), Hugging Face (`hf_…`), GitLab (`glpat-…`) and npm (`npm_…`) key formats (category `API_KEY`).

Not built, on purpose: no YAML or `.env` parser. Plain-text masking already leaves `.env` keys in place, and a line-by-line YAML reader would miss secrets that span several lines; `placeholder_style: "safe"` keeps such files free of added brackets instead. No pseudo-values that look like real data.

Checked by the package tests with fictional data, including a bundled Node process over stdio. Not checked: any installed AI client, Windows or macOS.

## Release status

This document describes **0.3.0**: explicit session continuation, immediate session clearing, optional bracket-free placeholders, file-format fallback flags, a startup terms file, Swiss AHV check-digit validation and four additional API-key formats. Existing masking and restoration remain explicit local tools, not automatic interception. Names are masked after supported titles; names without titles remain undetected. The terminal recording above remains the historical published 0.2.4 CLI example, not a client recording. Publication, CI and Registry read-backs belong in [RELEASE.md](https://github.com/PromptAudit-SaaS/mcp/blob/main/RELEASE.md); npm 0.3.0 and the active/latest Registry 0.3.0 listing were verified on 2 January 2027. Registry inclusion is not certification or client approval. No installed AI client, Windows or macOS run is claimed for this version.

## Development and testing

From the package directory:

```bash
bun test src
bun run build
node dist/cli.js --version
```

The build bundles only this adapter and the Shield source; Node.js 18 or later is required. Tests use fictional values and cover tools, session expiry, setup, CLI, stdio and the file boundary. No guaranteed directory ratings or certification.

Project: [PromptAudit](https://promptaudit.ch) · MIT © PromptAudit

Contributing: [CONTRIBUTING.md](CONTRIBUTING.md) · Vulnerability reporting: [SECURITY.md](SECURITY.md) · Distribution prerequisites: [Distribution review](https://github.com/PromptAudit-SaaS/mcp/blob/main/docs/DISTRIBUTION.md)

Directory listings: [Glama](https://glama.ai/mcp/servers/PromptAudit-SaaS/mcp) · [mcpservers.org](https://mcpservers.org/servers/promptaudit-saas/mcp) · [Serverdex](https://serverdex.io/server/io-github-promptaudit-saas-mcp). Directory ratings are third-party observations, not certification or proof of complete protection.

## Support and feedback

If PromptAudit MCP is useful to you, consider [starring the repository](https://github.com/PromptAudit-SaaS/mcp) as a bookmark or a sign of support. No star is required to use the MIT-licensed tool.

Reproducible examples and honest feedback are welcome: [open an issue](https://github.com/PromptAudit-SaaS/mcp/issues) with fictional inputs, the version used, expected behaviour and actual output. Do not include real secrets or personal data. A download is a package retrieval, not evidence of a unique user or a successful run.
