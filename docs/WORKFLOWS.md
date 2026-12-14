# Choose a local masking workflow

PromptAudit MCP is an independent MIT tool, not a hosted masking service. This guide helps international teams choose the correct boundary before connecting a client. Listing in a registry is not client certification.

## 1. Prepare text before a model sees it

Use a trusted terminal outside the agent's tools:

```sh
npx @promptaudit/mcp@0.2.1 mask fictional-notes.txt
```

Review the output locally, then share only that reviewed output. The command does not modify the input. Do not redirect output over the input file. `npx` may contact npm during installation; a reviewed, preinstalled executable can run without package downloads. Undetected values remain readable. CLI masking has no persistent restoration session.

## 2. Add explicit tools to Cursor or Claude Desktop

Preview first; nothing is written by these commands:

```sh
npx @promptaudit/mcp@0.2.1 init --client cursor
npx @promptaudit/mcp@0.2.1 init --client claude
```

After reviewing the preview, run the selected command with `--write`. The installer backs up existing configuration and preserves unrelated servers; conflicts are refused rather than overwritten. Restart the client if required and check its tool list using fictional inputs. See [client paths and acceptance gaps](CLIENTS.md).

An MCP client may already have sent the original input to its model before it calls `mask_text`. `restore_text` and `restore_json` return originals to the client, which may forward them. Installing these tools is not automatic prompt interception.

## 3. Claude Code: explicit local stdio configuration

```sh
claude mcp add --transport stdio --scope project promptaudit -- npx -y @promptaudit/mcp@0.2.1
```

Inspect the resulting project configuration and obtain required workspace approval. This is documented syntax, not a tested installation of every Claude Code version. Native reads, shell commands and other tools remain separate access paths. The `claude` installer profile above targets Claude Desktop, not Claude Code.

## 4. Own application or LangChain pipeline

Use the separate [Shield library](https://github.com/PromptAudit-SaaS/shield) when your application must mask **before** any downstream model or framework call and restore only in an authorised local context.

The [LangChain example](https://github.com/PromptAudit-SaaS/shield/tree/main/examples) runs a real `RunnableLambda` with a fictional local reply. It demonstrates the boundary, not an official LangChain adapter or a live model evaluation. No proprietary platform modules are included.

## 5. Share useful adoption evidence

For integration feedback, open a [GitHub discussion or issue](https://github.com/PromptAudit-SaaS/mcp/issues) with the package/client/runtime versions, operating system, expected behaviour and a minimal fictional example. Report unsupported data types and false positives as well as successful flows. Never include real customer data, credentials or a live placeholder map.

Security reports belong in the process described in [SECURITY.md](../SECURITY.md), not public issues. Community contributions and international interest are welcome; neither implies endorsement, paid support or guaranteed commercial outcomes.

## 6. Separate organisational requirements

The [platform overview](../README.md#open-source-and-the-promptaudit-platform) maps browser protection, encrypted document exchange and captured AI-use evidence to separate PromptAudit products. The MIT tool remains useful without an account or subscription. No local originals or mappings are sent to PromptAudit by this package.

References: [Cursor MCP](https://cursor.com/docs/mcp), [Claude Code MCP](https://code.claude.com/docs/en/mcp), [Claude Desktop local MCP](https://support.claude.com/en/articles/10949351-getting-started-with-local-mcp-servers-on-claude-desktop).