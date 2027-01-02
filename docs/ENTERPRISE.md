# Enterprise integration and security review

**Scope:** owner-approved `@promptaudit/mcp` **0.3.0 release candidate**, local stdio transport. Publication and matching Registry inclusion require separate verified read-backs ([RELEASE.md](../RELEASE.md)). Historical 0.2.5 evidence does not establish 0.3.0 publication. This guide describes an integration building block, not certification, legal advice, a DLP firewall or approval for regulated workloads. Review the exact artifact and client version before deployment.

## 1. Decision summary

Use PromptAudit MCP when explicitly supplied text or JSON string values need local, pattern-based masking. Use the CLI **before** sharing text with a model when originals must not enter the model context. Installing the MCP server does not intercept native file reads, shell commands, other tools, pasted text or network traffic.

| Capability | 0.1.4 | 0.2.1 | Boundary |
|---|---|---|---|
| `mask_text`, `scan_text`, `mask_json` | Available | Available | Supplied input only; unsupported sensitive values may remain |
| `restore_text`, `restore_json` | Available | Available | Returns originals to the client and potentially its model |
| CLI `mask [file]`, `scan [file]` | Available | Available | Local text processing; no source rewrite |
| Directory scan, `scan --staged`, `hook install` | Available | Available | Use the reviewed, preinstalled local artifact |
| `scan_json` | Not available | Available | Category counts for JSON string values only |
| `mask_file`, `scan_file` | Not available | Opt-in with `--root <directory>` | One named UTF-8 file up to 1 MB, read-only; a read path that client `Read(...)` deny rules do not govern |
| Session reference in the text of masking responses | Structured content only | Text and structured content | 0.1.4 returned only the masked text in the text block |
| MCP write-back tools | Not implemented | Not implemented | No `redact_file` or `write_rehydrated_file` |

Do not configure invented `REDACT_*` variables, `--workspace-root`, or `--redact-stdin` flags. Custom terms are per-call tool arguments, not environment-based policy profiles.

## 2. Trust boundaries and data flow

```text
Preferred pre-model preparation:
  local original -> CLI mask -> locally reviewed output -> client -> model

MCP tool invocation:
  client-supplied text -> local MCP process -> masked response -> client
  (the client/model may already have received the original input)

MCP restoration:
  placeholder + session ID -> local MCP process -> ORIGINAL -> client
  (the client may forward the original to its model)
```

- **Before masking:** if a native read or other tool has already supplied original bytes to the model, subsequent masking cannot undo that disclosure. A tool description or `CLAUDE.md` instruction is not a pre-model interception mechanism.
- **After masking:** review output locally. Pattern matching does not prove the absence of sensitive data; names, encoded secrets, business context and new credential formats can remain.
- **Restoration:** do not call MCP restore tools when originals must remain outside the model context. A separate, application-controlled local integration can use Shield, but this package provides no direct file write-back tool or persistent CLI restoration session.
- **JSON:** only string values are masked. Keys and numeric values remain unchanged and unprotected. Use `restore_json` for JSON escaping; `restore_text` is not a JSON serializer.
- **Memory:** maps remain in process memory. Sessions expire at most 60 minutes after creation, or earlier on eviction/process exit. This is not guaranteed physical erasure; swap, dumps, host compromise and client history are outside the package boundary.
- **Network:** the package uses stdio and does not initiate network calls. The client, Node runtime, installation tooling and model provider are separate trust domains. Zero runtime dependencies does not establish supply-chain safety or cryptographic isolation.

## 3. Claude Desktop

See [client configuration](CLIENTS.md) for paths and vendor references. Merge into existing `mcpServers`; never replace unrelated configuration:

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

`npx` may download packages. Desktop availability and permissions depend on the installed client and organisation policy. This configuration does not filter chat input automatically.

## 4. Claude Code

The automatic `init --client claude` profile targets **Claude Desktop**, not Claude Code. Claude Code supports manual local stdio configuration:

```sh
claude mcp add --transport stdio --scope project promptaudit -- npx -y @promptaudit/mcp@0.3.0
```

Project scope writes `.mcp.json`; inspect the change and obtain required workspace approval. Do not overwrite an existing project configuration. Equivalent entry:

```json
{
  "mcpServers": {
    "promptaudit": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "@promptaudit/mcp@0.3.0"]
    }
  }
}
```

### Client permissions are not an operating-system sandbox

Client permission rules can restrict supported tool operations. A `Read(...)` deny list alone is **not** proof that Bash, subprocesses, other MCP servers or all filesystem access paths are blocked. It also cannot force use of a masking tool instead of the client's own file reading. 0.1.4 has no file tool. 0.2.0 adds `mask_file` and `scan_file`: they read one named UTF-8 file below the server's project directory (`--root`), refuse links and outside paths, and are a **separate read path that client `Read(...)` deny rules do not govern**. Values the patterns miss reach the model unmasked. They are off by default and exist only when the server is started with `--root <directory>`. Where file reading through this server is not wanted, start it without `--root` or deny those tools in the client. Check current [Claude Code permissions](https://code.claude.com/docs/en/permissions) and [sandboxing](https://code.claude.com/docs/en/sandboxing), and test the installed version with fictional data before describing enforcement.

For a pre-model workflow, prepare output from a separate trusted terminal:

```sh
promptaudit-mcp mask fictional-input.txt
```

Review locally before pasting or saving it into a model-readable workspace. Do not run the preparation through an agent tool if its command, output or file access can expose originals. If redirecting output to a file, choose a separate destination: shell redirection can truncate an existing file before the CLI starts. Generated files are local copies and may still contain undetected sensitive data.

## 5. Managed and offline deployment

Prefer an approved, preinstalled artifact and a fixed executable path over runtime package resolution. Pinning a version improves reproducibility; it does not authenticate the author or prove the artifact safe.

1. Acquire the exact npm artifact in a connected review environment.
2. Record version, integrity digest, source revision and applicable CI evidence. Verify provenance when available; do not infer it merely from a workflow containing `--provenance`.
3. Inspect the actual tarball and its executable, including documentation and runtime dependency metadata. `npm pack --dry-run` lists proposed files; it is not a network-behaviour test.
4. Transfer the reviewed artifact through the organisation's approved process or internal registry. Provision a maintained, supported Node runtime and read-only installation permissions.
5. Configure the local executable, for example on a provisioned POSIX workstation:

```json
{
  "mcpServers": {
    "promptaudit": {
      "command": "node",
      "args": ["/opt/promptaudit-mcp/node_modules/@promptaudit/mcp/dist/cli.js"]
    }
  }
}
```

The example path must exist; this guide does not create it. Windows requires an actual Windows installation path. Offline server startup does not make a network-based model client offline. Any diagnostic output on protocol stdout would disrupt stdio; direct execution removes the npm wrapper but still requires runtime verification.

## 6. Git checks: separate from model disclosure

Bounded directory/staged scans and local pre-commit installation are available since **0.1.4**. Use a reviewed, preinstalled local executable for hooks, never a commit-time package download.

For a reviewed local bundle:

```sh
node /absolute/path/to/local/cli.js scan --staged
node /absolute/path/to/local/cli.js hook install
node /absolute/path/to/local/cli.js hook install --write
```

Preview first. The installer preserves unrelated hooks and refuses custom `core.hooksPath` or linked destinations. The hook reads full changed staged blobs, not just diff lines, and runs installed local executables without commit-time downloads. Exit codes: 0 no supported match; 1 matches; 2 incomplete/error. Both 1 and 2 refuse the commit.

Hooks can be bypassed, removed or become unavailable. They do not prevent a model reading files earlier, do not provide automatic push protection, and do not scan history. No hook result proves absence of credentials. See the README for budgets and unsupported inputs. Require repository-side checks where organisational policy needs independently enforced gates.

## 7. Acceptance evidence before deployment

Use fictional inputs, never production credentials or customer data. Record package/client/runtime versions, OS, results and untested paths.

- Verify stdio startup, tool discovery and error handling on the actual workstation.
- Confirm that a local CLI preparation never modifies its source and that the reviewed model-visible result excludes the supported fictional markers.
- Observe the client-visible tool input/output boundary: masking after model receipt is too late; restoration exposes originals.
- Exercise JSON keys/numbers, unsupported formats, size limits and expired sessions. A negative match is not a clean-data guarantee.
- If relying on client restrictions, check native reads, shell execution and other enabled tools separately; report untested access paths.
- For hooks, require real Git index/commit fixtures outside restricted sandboxes. A passing subset is not release validation.
- Review actual tarball/provenance and network behaviour under the organisation's monitoring controls. Source review or dependency count alone is insufficient.

No Claude Desktop/Claude Code end-to-end installation is certified by this document. Suitability under Swiss data protection, professional secrecy, GDPR or sector-specific rules requires assessment of the complete workflow, contracts and organisational controls.

## 8. Registry publication

[`server.json`](../server.json) describes the **0.3.0 candidate** for the existing listing in the [official MCP Registry](https://registry.modelcontextprotocol.io/v0.1/servers?search=io.github.PromptAudit-SaaS/mcp). Historical read-back on 30 December 2026 confirmed 0.2.5 as `active` and `isLatest: true`; a matching 0.3.0 submission still needs its own read-back. Listing is not endorsement or certification. Keep its name and version aligned with the published npm manifest. The existing `io.github.PromptAudit-SaaS/mcp` namespace is retained; a DNS namespace would require separate verification and coordination, not a cosmetic rename.

See [distribution review](DISTRIBUTION.md), [security reporting](../SECURITY.md), and the [official registry publishing guide](https://github.com/modelcontextprotocol/registry/blob/main/docs/modelcontextprotocol-io/quickstart.mdx). Re-check publisher requirements at submission time. Do not describe provenance, SLSA levels or registry acceptance as completed without corresponding evidence.
