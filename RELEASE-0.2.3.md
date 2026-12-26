# 0.2.3 release candidate

Owner-approved update: 26 December 2026. Not yet published.

- Reserve existing placeholders so restoration preserves literal tokens.
- Detect valid card numbers beside separated list numbers.
- Mask complete Unicode email addresses, preserving original code points.

Regression tests cover text, sessions, JSON and MCP scans. This remains pattern detection, not a completeness guarantee. Existing German/Swiss detector extensions are not included. No runtime dependencies added.
