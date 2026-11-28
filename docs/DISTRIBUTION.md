# Distribution review — 28 November 2026

These are publication prerequisites and review notes, **not completed listings**.

## Smithery

The current publisher documentation distinguishes remote Streamable HTTP publishing from **local stdio distribution using an MCPB bundle**. For this local-only server, the latter is the relevant route.

Source: [Smithery — Publish](https://smithery.mintlify.dev/docs/build/publish).

A `smithery.yaml` file by itself does not establish a listing, a working installer or automatic acceptance. No remote masking gateway is introduced. Before submission, prepare and validate an MCPB bundle against the current specification, verify that it runs the local artifact, and complete the publisher's flow. No Smithery installation command is advertised as working before acceptance.

## Official MCP Registry

The MCP Registry is an ecosystem registry, not an Anthropic certification. Publication requires a schema-valid `server.json`, an authenticated namespace and package metadata matching the published artifact. Check the current requirements at submission time; npm publication alone is not registry acceptance.

Sources: [Registry publishing guide](https://github.com/modelcontextprotocol/registry/blob/main/docs/modelcontextprotocol-io/quickstart.mdx), [server.json specification](https://github.com/modelcontextprotocol/registry/blob/main/docs/reference/server-json/generic-server-json.md).

## Community lists

Prepare a concise, English factual description for `punkpeye/awesome-mcp-servers`, following its current contribution requirements. A pull request is subject to maintainers' review; no acceptance, traffic or star growth is guaranteed.

Suggested description, to adapt to the list's current format:

> PromptAudit MCP — MIT local stdio server for reversible masking of supported personal-data and developer-secret patterns. Zero runtime dependencies; explicit input only. Restoration returns originals to the caller.

## Release and launch gates

- Run the real Git fixture tests outside restricted sandboxes with `REQUIRE_GIT_FIXTURES=1`.
- Export tested source, vendor only the MIT Shield core, preserve the standalone development lockfile and run its workflow.
- Verify the npm file allowlist and packaged Node entry point. Keep new functionality labelled unreleased until publication succeeds.
- Publish and verify the artifact before announcing new hook commands. Keep existing immutable releases unchanged.
- Keep all international posts in English. Explain scope and gaps; do not claim a standard, guaranteed reach, zero false positives or fixed unmeasured performance.