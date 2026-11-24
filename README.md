# @promptaudit/mcp

[![npm version](https://img.shields.io/npm/v/@promptaudit/mcp.svg?style=flat-square&color=blue)](https://www.npmjs.com/package/@promptaudit/mcp)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg?style=flat-square)](LICENSE)
[![glama](https://glama.ai/mcp/servers/PromptAudit-SaaS/mcp/badge)](https://glama.ai/mcp/servers/PromptAudit-SaaS/mcp)

**Stop leaking API keys and personal data into AI agents.**  
A local MCP server + CLI that reversibly masks secrets and PII *before* text reaches Claude, Cursor, Windsurf or any LLM — and restores them afterwards.

- **Zero runtime dependencies** · ~10 kB · stdio only · no network calls in the code
- **Checksum-validated detection** (IBAN Mod-97, Luhn, SSN rules, ABA routing) — minimal false positives
- **Process-memory isolation** — placeholder maps live in local RAM only and expire after 60 minutes
- Same detection engine as [`@promptaudit/shield`](https://www.npmjs.com/package/@promptaudit/shield) · MIT

---

## Before → after

```
Input:  Deploy with sk-proj-9fK2mQ...Xw and notify jane.doe@acme.com, IBAN CH93 0076 2011 6238 5295 7
Masked: Deploy with [API_KEY_1] and notify [EMAIL_1], IBAN [IBAN_1]
```

---

## Quickstart: Claude Desktop / Cursor / Windsurf

Add this to your MCP configuration file (`claude_desktop_config.json` or Cursor Settings → MCP):

```json
{
  "mcpServers": {
    "promptaudit": {
      "command": "npx",
      "args": ["-y", "@promptaudit/mcp"]
    }
  }
}
```

### Available MCP Tools

| Tool | What it does |
|---|---|
| `mask_text` | Replaces sensitive values with numbered placeholders, returns a `session_id` |
| `scan_text` | Counts detected categories without returning values (safe audit check) |
| `restore_text` | Restores original values using the `session_id` |

---

## Terminal & CI Usage (CLI)

Run it directly without installing:

```bash
# Mask a prompt file before sending to an LLM
npx @promptaudit/mcp mask prompt.txt

# Scan a git diff or log file (exits with code 1 if secrets/PII are detected)
git diff | npx @promptaudit/mcp scan
```

---

## Detects

* **Secrets:** OpenAI, Anthropic, AWS, GitHub, Slack tokens, private-key blocks, JWTs
* **Finance:** IBAN (Mod-97), Credit Cards (Luhn), US ABA routing
* **Identity:** US SSN, Swiss AHV, international e-mails, phone numbers, names after titles (*Mr/Mrs/Dr …*)

---

## Limits

Pattern-based: it does not understand context and will miss unstructured names without titles or novel key formats. An MCP tool only protects text routed through it — it is a safety layer, not a guarantee. For enterprise audit trails, policies and managed team rollouts see [promptaudit.ch](https://promptaudit.ch).

MIT © PromptAudit

