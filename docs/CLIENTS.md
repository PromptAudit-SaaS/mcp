# Client configuration review — 30 November 2026

These are documented configurations, not verified installations in every client. No AI desktop client needs to be installed on the project owner's machine.

## Common boundary

This is a local **stdio** server. It processes only explicitly supplied input. It does not automatically intercept other tools or prompts. Restore tools return originals to the client, which may forward them to a model. Use fictional values for checks.

**This guide targets the owner-approved 0.3.0 release candidate.** npm publication and Registry inclusion require separate verified read-backs ([RELEASE.md](../RELEASE.md)). The previously published 0.2.5 artifact and Registry listing were verified on 30 December 2026; that evidence is not a 0.3.0 publication claim. Directory/staged scans and local pre-commit installation are included since 0.1.4; `scan_json` and the opt-in file tools since 0.2.0. This does not establish installed-client compatibility. `npx` may download packages; the server itself makes no network calls.

## Claude Desktop

An owner-provided Windows screenshot on 4 December 2026 shows a successful fictional email mask/restore round trip after restarting with `@latest`. The running package version is not visible. Names without recognised titles and company names remained unmasked; custom-term masking was not exercised. This is one observed flow, not full client validation.

Existing setup profile: `npx @promptaudit/mcp@0.3.0 init --client claude` previews changes; add `--write` only after inspecting them. Preserve existing servers and do not replace unrelated configuration. Paths and fictional setup fixtures are described in README.md.

The MCPB prepared by this repository is a local distribution candidate, not an approved marketplace listing or a tested desktop installation. See [Claude's local MCP documentation](https://support.claude.com/en/articles/10949351-getting-started-with-local-mcp-servers-on-claude-desktop).

## Claude Code — manual configuration

`init --client claude` configures the Desktop profile, not Claude Code. Following the [Claude Code MCP documentation](https://code.claude.com/docs/en/mcp):

```sh
claude mcp add --transport stdio --scope project promptaudit -- npx -y @promptaudit/mcp@0.3.0
```

Review `.mcp.json` and obtain workspace approval where required. Preserve existing servers. This syntax has been checked against vendor documentation; a real installed Claude Code session remains unverified here. Client `Read` deny rules are not an OS sandbox and do not establish coverage of Bash or other tools. See [enterprise review](ENTERPRISE.md) for the pre-model and restoration boundaries.

## Cursor

The [current MCP documentation](https://cursor.com/docs/mcp) supports local stdio servers and `mcp.json`. The existing profile targets `~/.cursor/mcp.json`; preview with `npx @promptaudit/mcp@0.3.0 init --client cursor` before any explicit write.

For manual setup, merge this entry into existing `mcpServers`; do not overwrite the file:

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

Check the client status and the tool list (seven tools; nine when the server is started with `--root <directory>`) before using fictional inputs. Configuration documentation is not evidence that the current installed client was exercised.

## Windsurf legacy profile

The existing `windsurf` setup profile targets `~/.codeium/windsurf/mcp_config.json`. Its fictional configuration fixtures remain valid, but the former [vendor MCP URL](https://docs.windsurf.com/windsurf/cascade/mcp) now redirects to Devin Local documentation with different configuration paths. **Do not claim current compatibility or migrate settings automatically.** Confirm the installed product/version before using `init --client windsurf --write`. A real current-client check remains open.

## VS Code — manual configuration only (reviewed 30 December 2026)

The [current VS Code MCP configuration reference](https://code.visualstudio.com/docs/agents/reference/mcp-configuration) describes a top-level `mcpServers` object in `.mcp.json` at the workspace root or in `~/.copilot/mcp-config.json` (`$COPILOT_HOME/mcp-config.json` when that variable is set). This package's automatic installer does **not** configure VS Code.

Merge an entry into the existing object without replacing other entries:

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

The same reference describes `.vscode/mcp.json` and the profile `mcp.json` with a top-level `servers` object as a deprecated format; do not mix the two shapes in one file. `"tools": ["*"]` offers all seven tools (nine with `--root <directory>`) and does not bypass the client's tool approvals. Real VS Code tool calls are not yet verified here. Do not configure a remote masking URL.

## Zed — manual configuration only

The [current Zed MCP documentation](https://zed.dev/docs/ai/mcp) describes `Settings → AI → MCP Servers` and local entries under `context_servers`. This package's automatic installer does **not** configure Zed.

Merge an entry into existing settings without replacing other entries:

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

A green client indicator means the local server is active, not that masking is complete. Real Zed tool calls are not yet verified here. Do not configure a remote masking URL.
