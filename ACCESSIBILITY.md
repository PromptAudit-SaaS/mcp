# Accessibility

## Scope

PromptAudit MCP is a local command-line tool and stdio MCP server, not a graphical application. Its accessibility depends in part on the terminal, editor, MCP client and documentation viewer used with it. This statement covers this repository and its documentation, not the separate PromptAudit platform or Capture Agent.

## Using the project

- The README provides text-based installation instructions and code examples. The decorative banner is not required to follow them. The looping terminal recording in the README repeats an example that is printed as text directly below it; it has no sound and no flashing content.
- Run `promptaudit-mcp --help` for text command help. CLI commands can be invoked from the keyboard; their presentation depends on the terminal.
- MCP tools exchange structured protocol messages. The MCP client is responsible for accessible controls, labels and presentation of tool results; protocol tests do not establish client accessibility.
- Setup questions can be raised in [Discussions](https://github.com/PromptAudit-SaaS/mcp/discussions); reproducible barriers can be reported in [Issues](https://github.com/PromptAudit-SaaS/mcp/issues).

## Known limitations and validation status

No independent accessibility audit or WCAG conformance assessment has been completed. Screen-reader, Braille-display, speech-input and other assistive-technology compatibility has not been verified. Keyboard navigation, contrast, zoom and small-screen presentation of GitHub pages are partly controlled by GitHub and the user's browser; the CLI cannot guarantee them. A documentation rendering check does not establish assistive-technology compatibility. No third-party desktop client installation is required to report a documentation barrier.

## Reporting a barrier

Describe the affected page or command, package version, operating system, terminal or MCP client, assistive technology and version if applicable, expected behaviour and observed behaviour. Use fictional inputs and redact personal data, credentials and original masking values. Do not post secrets, restoration maps, local file paths containing private information or sensitive screenshots.

If the issue form itself is a barrier, use a plain issue or a Discussion where available. Security-sensitive reports must follow [SECURITY.md](SECURITY.md), not a public accessibility report. We review reported barriers and document confirmed limitations; community support has no guaranteed response time or remediation deadline.