# PromptAudit Shield

[![GitHub stars](https://img.shields.io/github/stars/PromptAudit-SaaS/shield?style=flat&label=GitHub%20stars)](https://github.com/PromptAudit-SaaS/shield)

[See the before/after](#see-it-work) · [Quick start](#quick-start) · [Report a fictional counterexample](https://github.com/PromptAudit-SaaS/shield/issues)

![PromptAudit Shield – local text masking](https://raw.githubusercontent.com/PromptAudit-SaaS/shield/main/assets/banner.png)

**Mask personal data and secrets inside your own program before text reaches an AI model, and put the originals back in the reply.**

An open-source TypeScript library. It runs in your process, has zero runtime dependencies and opens no network connections.

![Animated example: five lines with a name, an email address, a phone number, an IBAN, a card number, a database URL and an API key are passed to shield and come back with placeholders such as NAME_1 and SECRET_1; a model reply that uses the placeholders is restored with unshield.](https://raw.githubusercontent.com/PromptAudit-SaaS/shield/main/assets/demo.gif)

*Drawn from a real run of the library on the fictional example below (`scripts/render-demo.py`). The same text is printed in [See it work](#see-it-work).*

`@promptaudit/shield` · MIT · TypeScript types included · ESM and CommonJS · on [npm](https://www.npmjs.com/package/@promptaudit/shield) · [release status](#release-status)

[LangChain local example](https://github.com/PromptAudit-SaaS/shield/tree/main/examples) · [Open source and organisational requirements](#open-source-and-the-promptaudit-platform)

## See it work

```ts
import { shield, unshield } from '@promptaudit/shield';

const { masked, map } = shield(notes);
```

Before, `notes`:

```text
Customer: Ms Jane Miller, jane.miller@example.com, +41 44 668 18 00
IBAN: GB82 WEST 1234 5698 7654 32
Card: 4242 4242 4242 4242
DATABASE_URL=postgres://app:fictional-password@db.example.com:5432/crm
OPENAI_API_KEY=sk-proj-FICTIONALfictionalFICTIONALfictional1234567890abcd
```

After, `masked`:

```text
Customer: Ms [NAME_1], [EMAIL_1], [PHONE_1]
IBAN: [IBAN_1]
Card: [CREDIT_CARD_1]
DATABASE_URL=[DATABASE_URL_1]
OPENAI_API_KEY=[SECRET_1]
```

And back, on your side only:

```ts
unshield('Send the offer to [NAME_1] at [EMAIL_1].', map);
// 'Send the offer to Jane Miller at jane.miller@example.com.'
```

All values are fictional. Values the patterns do not recognise stay as they are, so review the result before you send it anywhere.

## Quick start

**1. Install**

```bash
npm install @promptaudit/shield
```

**2. Mask a chat request, restore the reply**

```ts
import { shieldMessages } from '@promptaudit/shield';

const session = shieldMessages([
  { role: 'system', content: 'You are a helpful assistant.' },
  { role: 'user', content: 'Draft a reminder for Ms Jane Miller, jane.miller@example.com, IBAN GB82 WEST 1234 5698 7654 32.' },
]);
// session.messages[1].content:
// 'Draft a reminder for Ms [NAME_1], [EMAIL_1], IBAN [IBAN_1].'

try {
  // client: your own, separately installed SDK client with your own key.
  const response = await client.chat.completions.create({ model, messages: session.messages });
  const answer = session.restore(response.choices[0]?.message.content ?? '');
  // answer contains the originals again. Decide who may see it.
} finally {
  session.clear();
}
```

The masking and restoring lines are checked in this package's tests (`src/readme.test.ts`); the model call in the middle is your code and your provider. Shield never opens a connection.

**3. Mask a JSON payload** (0.2.0 or later)

```ts
import { shieldJson } from '@promptaudit/shield';

const session = shieldJson(`{
  "customer": "Ms Jane Miller",
  "email": "jane.miller@example.com",
  "iban": "GB82 WEST 1234 5698 7654 32",
  "amount": 1250.00,
  "invoice": 20260117
}`);
```

`session.json`:

```json
{
  "customer": "Ms [NAME_1]",
  "email": "[EMAIL_1]",
  "iban": "[IBAN_1]",
  "amount": 1250.00,
  "invoice": 20260117
}
```

Keys, numbers such as `1250.00` and the whitespace are untouched. `session.restore(json)` puts originals back into a JSON reply, `session.restoreText(text)` into a plain-text reply. See [JSON](#json).

## Which function for which job

| You have | Use | You get back |
|---|---|---|
| One piece of text | `shield(text)` and `unshield(text, map)` | Masked text and a map you keep |
| Chat messages for a model | `shieldMessages(messages)` | Masked copies, `restore`, a restore stream, `clear` |
| JSON as text: a payload, a log line, a tool argument | `shieldJson(json)` | Masked JSON text with keys and numbers unchanged |
| A plain JavaScript object | `shieldStructured(value)` | A masked copy of the object |
| Tool calls from OpenAI or Anthropic | `shieldToolCalls(calls)` | Masked arguments; IDs and names preserved |
| A streamed reply | `createUnshieldStream(map)` or `createUnshieldSseStream(map, options)` | Restored text, also when a placeholder is split across chunks |
| An OpenAI or Anthropic SDK client | `wrapOpenAI(client)` or `wrapAnthropic(client)` | A deliberately small wrapper around chat calls, not a full drop-in |

Looking for something that needs no code? [`@promptaudit/mcp`](https://github.com/PromptAudit-SaaS/mcp) is a ready-to-run command-line tool and MCP server for Cursor, Windsurf, Claude Desktop and Claude Code, built on this library.

## What it recognises

- **Secrets:** OpenAI, Anthropic, AWS, GitHub, Slack, Google, Hugging Face, GitLab and npm key formats, private-key blocks, JWTs, Bearer values, database and message-broker URLs with credentials, typical `.env` password, secret and token assignments, including quoted values that continue over several lines
- **Personal and payment data:** email addresses, phone numbers in international `+` notation, names after a title in several languages (for example Mr, Frau, Madame, Señor), IBAN for any country code, payment cards, Swiss AHV numbers, US SSN, ABA routing numbers
- **Checked, not guessed:** IBAN (mod-97), payment cards (Luhn) and ABA routing and Swiss AHV are masked only when the checksum passes; US SSNs follow the structural rules
- **Your own terms:** up to 1,000 project names or identifiers per call

This is pattern matching, not language understanding. Details and gaps: [Recognised patterns and limits](#recognised-patterns-and-limits).

## What it does not do

Shield masks the text you pass to it and nothing else. It does not intercept `fetch`, SDK calls or prompts on its own; your code decides what reaches a model. Restoring returns originals to whoever calls it. An empty match list does not prove that a text contains no secrets.

No registration, telemetry or licence checks. No proprietary platform modules.

## Open source and the PromptAudit platform

This package is MIT-licensed and complete on its own. It needs no account and contacts no PromptAudit service.

[PromptAudit](https://promptaudit.ch) is a separate, proprietary Swiss platform for encrypted document exchange and for audit evidence of AI use in organisations. None of its code is part of this package, and the package does not unlock, require or report to it.

### From a local workflow to an organisational requirement

Start with the MIT tool when you need an explicit, application-controlled masking step. If your organisation also needs browser workflows, encrypted document exchange or evidence of captured AI use, review the separate platform rather than assuming this package provides those capabilities:

| Requirement | Where to evaluate it | Boundary |
|---|---|---|
| Local text, chat or JSON preparation; explicit files through the separate CLI | This library and the [MCP/CLI tool](https://github.com/PromptAudit-SaaS/mcp) | Pattern coverage only; no automatic interception or compliance guarantee |
| Recognised-data masking in supported browser AI workflows | [PromptAudit Guard](https://promptaudit.ch/anleitung) | Browser/tool coverage and detection limits apply; this MIT package is not the Guard |
| Prepare masked input and restore a reply locally | [AI automation workflow](https://promptaudit.ch/ki-gateway) | Review unrecognised values before forwarding; not a universal model integration |
| Encrypted incoming and outgoing document exchange | [SecureDrop](https://promptaudit.ch/securedrop) and [SecureSend](https://promptaudit.ch/securesend) | Separate products and access requirements; not supplied by this package |
| Review requirements for captured AI-use evidence | [Organisational evaluation](https://promptaudit.ch/demo-anfrage) | Integrity evidence does not prove detection completeness, absence of disclosure or legal compliance |

Using or contributing to the open-source tools does not require a platform account, paid subscription or sales contact. The platform does not receive your package inputs or local mappings. International teams can evaluate the MIT tools independently; platform availability, contracts and deployment suitability require a separate assessment.

## Contents

- [Data flow and trust boundary](#data-flow-and-trust-boundary)
- [Text and chat messages](#text-and-chat-messages)
- [JSON](#json)
- [Custom terms and structured values](#custom-terms-and-structured-values)
- [Provider wrappers](#provider-wrappers-an-explicitly-bounded-interface)
- [Text streaming](#text-streaming)
- [Raw SSE](#raw-sse)
- [Recognised patterns and limits](#recognised-patterns-and-limits)
- [Release status](#release-status)
- [Development and testing](#development-and-testing)
- [Contributing and related tools](#contributing-and-related-tools)

## Data flow and trust boundary

```text
Your process / browser
  Original text -> shield / shieldMessages -> masked text
                       |
                  Mapping in RAM
                       |
  Local restoration <- model response containing placeholders
```

The package sends nothing itself. **Your code decides** what reaches a model and who receives restored originals. `restore`, `unshield` and streaming helpers return plaintext to their caller. A compromised process or incorrect call can expose originals.

## Text and chat messages

| Function | Result |
| --- | --- |
| `shield(text, detectorsOrOptions?)` | `{ masked, map, counts }`, existing single-text API |
| `unshield(text, map)` | Local restoration of known placeholders |
| `withShield(prompt, call)` | Mask → caller's own request → restore locally |
| `shieldMessages(messages, detectorsOrOptions?)` | New messages, shared category counts, `restore`, `createRestoreStream`, `clear` |
| `shieldJson(json, options?)` | Masked JSON text, `restore`, `restoreText`, `clear`; see [JSON](#json) |
| `createUnshieldStream(map, options?)` | Web Streams pair for text chunks |
| `createUnshieldSseStream(map, options)` | Bounded Web Streams pair for explicitly selected OpenAI/Anthropic SSE formats |

`shieldMessages` copies messages and text blocks without mutating input and uses a separate mapping per call. The same detected string gets the same placeholder within that call; existing input placeholders are reserved. `counts` counts unique detected values, not every occurrence.

Supported: `content: string`, `content: null` and plain `{ type: 'text', text: string }` blocks. **Images, files, tool calls and tool results are rejected**, not silently forwarded as protected. Metadata such as `name` is copied unchanged and is not masked. Anthropic system text outside `messages` and Gemini `contents` are not covered by this function. Vercel UI messages using `parts` instead of `content` require explicit conversion.

## JSON

`shieldJson(json, options?)` takes serialized JSON **text** and returns `{ json, counts, restore, restoreText, clear }`. Added in 0.2.0.

```ts
import { shieldJson } from '@promptaudit/shield';
const session = shieldJson('{"to":"fictional@example.invalid","limit":10}');
session.json;                                    // '{"to":"[EMAIL_1]","limit":10}'
session.restore('{"sent":"[EMAIL_1]"}');         // '{"sent":"fictional@example.invalid"}'
session.restoreText('Sent to [EMAIL_1].');       // 'Sent to fictional@example.invalid.'
session.clear();
```

- Only string **values** are masked. **Keys are never masked** and may themselves contain sensitive information; review them before forwarding.
- The text is rewritten inside string values only, without a parse/stringify round trip: keys, duplicate keys, number lexemes (`1250.00`, `1e3`, integers beyond 2^53) and whitespace are preserved. A string value is rewritten when it contains a match or when normalization changes it (zero-width characters removed, full-width characters folded).
- The same detected value gets the same placeholder across the whole document. Placeholder-like text already present, in values or keys, is reserved and never reissued. `counts` counts unique values.
- `restore` accepts valid JSON only, which may have a different shape than the input, and re-escapes originals containing quotes, backslashes or line breaks. Keys and unknown placeholders stay as they are. `restoreText` is for plain text.
- **Invalid or truncated JSON, non-string input and exceeded limits are refused**, never passed through as supposedly masked. Limits: 524,288 UTF-16 code units of input, depth 64 by default (up to 128), 50,000 strings, 1,048,576 units of restore input and 2,097,152 units of restored output, checked before the result is assembled. A document near the input limit that consists mostly of strings can be refused earlier.
- `shieldJson` is for JSON you hold as text. For a JavaScript object use `shieldStructured`; for provider tool calls use `shieldToolCalls`.

## Custom terms and structured values

```ts
import { shieldMessages, shieldToolCalls } from '@promptaudit/shield';
const session = shieldMessages([{ role: 'user', content: 'Project Alpha' }], {
  customTerms: ['Project Alpha'],
}); // content: [TERM_1]
session.clear();
const tools = shieldToolCalls([{ type: 'function', id: 'fictional', function: {
  name: 'lookup', arguments: '{"client":"Project Alpha","limit":10}',
} }], { customTerms: ['Project Alpha'] });
// tools.data contains masked string values; IDs, names and numbers are preserved.
tools.clear();
```

`shieldStructured(value, options)` returns `{ data, counts, restore, clear }` for explicitly supplied plain JSON data. Objects and arrays are copied; class type/reference identity is not promised. Keys remain **unmasked** and may themselves contain sensitive information. Do not forward such keys without reviewing them.

`shieldToolCalls` supports OpenAI `type: function` with serialized `arguments` and Anthropic `type: tool_use` with `input`. Valid serialized JSON is changed only within string-value spans: whitespace, keys, duplicate keys and number lexemes are preserved. **Invalid JSON, cycles, getters, classes and exceeded limits are rejected**, never forwarded unchecked. Masked string values may still violate a tool's enum/format constraints; validate against its schema separately before execution and establish an explicit local restoration boundary. Provider wrappers do not automatically restore or execute model-generated tool commands.

Terms: Aho–Corasick; earliest/longest non-overlapping match; Unicode boundaries including combining marks. Case-insensitive matching uses simple per-code-point folding, **not full language-specific normalization** (for example ß/ss or contextual sigma). `caseInsensitive: false` and `wholeWords: false` are explicit options. Engine normalization still applies.

Limits: 1,000 terms; 256 UTF-16 code units per term; 1,048,576 units per text/session reservation; 100,000 candidates; 10,000 placeholders; structured data defaults to depth 64 and 50,000 nodes. Work also depends on dictionary size and match count; no O(1)-memory or zero-latency promise. Arbitrary caller-supplied regex detectors are not protected against ReDoS by the term matcher.

## Provider wrappers: an explicitly bounded interface

```ts
import { wrapOpenAI } from '@promptaudit/shield';
// originalClient: your separately installed SDK client with your own key.
const client = wrapOpenAI(originalClient, { customTerms: ['Project Alpha'] });
const stream = await client.chat.completions.create({
  model: configuredModel, messages: [{ role: 'user', content: 'Project Alpha' }], stream: true,
});
try {
  for await (const chunk of stream) {
    const localText = chunk.choices[0]?.delta.content ?? '';
    // localText may contain originals: share only with authorised recipients.
  }
} finally { stream.abort(); }
```

`wrapAnthropic(originalClient).messages.create(...)` returns a normal Promise; `await client.messages.stream(...)` returns a custom, single-consumption AsyncIterable with `abort()`. System text and supported text/tool payloads are masked before the delegated SDK call. Text responses are restored locally. Request options and AbortSignal are forwarded to the caller's SDK; that SDK, not Shield itself, opens the connection.

**Not a complete SDK drop-in:** No OpenAI Responses/Realtime/Batch API, `.withResponse()`, `.asResponse()`, `.tee()` or Anthropic event listeners/`.finalMessage()`/`.finalText()`. Here Anthropic `.stream()` is asynchronous, not a native SDK MessageStream. Images and unknown content blocks are rejected. OpenAI `role: tool` results are accepted only as valid serialized JSON in this facade; Anthropic `tool_result` only as a string. Other formats need their own reviewed adapter. Tool schemas, IDs, names and other metadata remain unmasked; only explicitly supported text and argument fields are protected. The original client remains accessible separately; its calls bypass the wrapper.

Mappings and text channels are isolated per request. Completion, errors and early loop termination clean up and abort that provider request. Unconsumed streams expire after five minutes by default (`timeoutMs`, maximum 30 minutes); call `stream.abort()` explicitly for earlier release. RAM retention is not secure memory erasure. Buffered text is emitted before channel completion; failed streams are not represented as complete. Restoration using the same session is no longer possible after stream completion.

Compatibility tests use the actually installed SDKs **OpenAI 7.65.0 and Anthropic 1.14.0** with local fetch responses. This checks their serialization/streaming, **not real model calls, model behaviour or every SDK version**. The SDKs are development dependencies only and are not bundled into the runtime package.

## Text streaming

A placeholder may arrive across chunks: `[` → `IB` → `AN_1]`. Restoration checks **exact keys in the local mapping**, not just category names. Unknown tokens, Markdown brackets and incomplete tokens remain unchanged. Backpressure is passed through native Web Streams.

```ts
import { createUnshieldStream, shield } from '@promptaudit/shield';
const session = shield('Email fictional@example.invalid');
// textStream: ReadableStream<string> of model text, not raw SSE/JSON.
const restored = textStream.pipeThrough(createUnshieldStream(session.map));
```

For Vercel AI SDK, this pattern is limited to a real `ReadableStream<string>` such as `result.textStream`. It is **not** a general replacement for that SDK's UI/tool stream protocol.

The helpers return a `ReadableWritablePair` wrapping a native `TransformStream` instance with abort cleanup. No additional parser is required. `Transformer.cancel` is not assumed to be portable.

### Resources and cancellation

- Default `maxBufferSize: 256` **UTF-16 code units**, not bytes. Range 8–4,096; all mapping keys must fit, otherwise an error is raised before starting.
- The pending token buffer is bounded. The prefix set grows with the number and length of known keys; the whole session is **not O(1)**.
- Reader cancellation, writer abort, errors and normal completion clear the internal parser. An optional `signal` abort stops processing.
- `clearVaultOnTerminate: true` clears the map only under exclusive ownership. With `shieldMessages`, call `session.clear()` after all streams finish; one stream must not clear a shared session.
- Clearing a map is **not secure RAM zeroing**; JavaScript cannot guarantee erasure of existing strings and external copies. Never share mappings globally across users or log them.

## Raw SSE

```ts
import { shield, createUnshieldSseStream } from '@promptaudit/shield';
const session = shield('Email fictional@example.invalid');
// body: ReadableStream<Uint8Array> from your own provider request.
const restoredBody = body.pipeThrough(createUnshieldSseStream(session.map, {
  provider: 'openai', // or 'anthropic'; select explicitly
  clearVaultOnTerminate: true,
}));
```

Local fixtures cover OpenAI Chat Completions (`choices[index].delta.content`) and Anthropic text deltas (`content_block_delta`, `index`, `delta.type: text_delta`). No claim of compatibility with all SDK versions or Gemini/OpenAI Responses/Vercel UI protocols.

The parser preserves SSE comments, `event`, `id`, `retry`, multiline `data` fields and non-text events; line endings are normalized to LF. Output channels have separate token buffers. Incomplete text is emitted before an end event; this may create an extra text delta using the last known envelope. Do not use it for signed events or events that must remain byte-identical.

Default limits: **65,536 UTF-16 code units per event, 32 active text channels**; configurable up to 1,048,576 and 128 respectively. Invalid UTF-8, malformed JSON and exceeded limits produce an error rather than silent text loss. Metadata and non-text payloads are not masked. No fetch interception or automatic prompt interception.

## Recognised patterns and limits

IBAN (Mod-97); cards (Luhn plus supported prefixes); US SSN structural rules; ABA routing checksum with a keyword; Swiss AHV (EAN-13); email; international phone numbers; names following a supported title (English, German, French, Italian, Spanish, Portuguese, Dutch, Scandinavian and Turkish forms; not exhaustive); known API-key patterns/JWT; PEM private keys; credential-bearing database URLs; `.env` secret patterns; Bearer values.

- US SSN rules are structural checks, **not a checksum or identity verification**.
- No built-in entropy check. `.env` matches are pattern recognition, not proof of real credentials.
- A quoted `.env` value over several lines is masked as one value when its closing quote follows within 16,384 characters (0.2.1 or later). Without a closing quote, or in 0.2.0 and earlier, only the first line is masked and the following lines stay readable. Unquoted continuation lines and backtick quotes are not recognised.
- Free-form addresses, names without a supported title, medical terms and unknown secret formats may remain undetected. False positives are possible, even with valid checksums.
- Normalization removes zero-width characters and folds full-width characters; restoration returns normalized matched values, **not byte-identical originals**.
- No NER models, independent certification, DLP guarantee, encrypted storage or audit logs. Detection is limited to the documented pattern set; no speed or size advantage over other approaches is claimed.

## New in 0.3.0

The owner-approved 0.3.0 release candidate adds Swiss AHV detection. Numbers (`756.xxxx.xxxx.xx` or 13 digits) are masked under the category `AHV` only when the EAN-13 check digit is valid, and Google (`AIza…`), Hugging Face (`hf_…`), GitLab (`glpat-…`) and npm (`npm_…`) key formats are masked as `API_KEY`. `isValidAhv` is exported. Code that lists the categories exhaustively needs the new `AHV` entry.

## Release status

Versions reach npm only through a GitHub release whose tag equals the version in `package.json`; the publish workflow runs the type check, the tests, the build, a dependency audit and a check of the actual package contents first. `npm view @promptaudit/shield version` shows what is live. `shieldJson` is part of 0.2.0; earlier versions do not have it. 0.2.1 adds masking of quoted `.env` values that continue over several lines.

0.2.3 fixes restoration collisions with existing placeholders, detects valid card numbers beside separated list numbers and masks complete Unicode email addresses. This does not add new detector categories or a completeness guarantee.

0.2.0 also corrects the shipped type declarations: up to 0.1.2, TypeScript projects using `moduleResolution` `node16` or `nodenext` received every exported type as `any` without an error. Runtime behaviour was not affected.

Provider SDK tests use local fixtures, not real model calls. An independent security review has not been carried out. Open acceptance work is tracked in the repository's [issues](https://github.com/PromptAudit-SaaS/shield/issues).

## Development and testing

From the source repository with Bun:

```bash
bun test src
bun run typecheck
bun run build
bun run bench
```

The benchmark uses fictional data and reports corpus length, 1,000 measurements, median/p95 and unminified ESM/gzip sizes. Results apply to the device and runtime used; **no fixed <5 KB, 0 ms or sub-millisecond promises**.

References: [Web Streams](https://streams.spec.whatwg.org/), [SSE](https://html.spec.whatwg.org/multipage/server-sent-events.html).

## Contributing and related tools

Fictional counterexamples and reproducible regression tests are welcome. Do not include real keys or personal data in issues or pull requests. See [CONTRIBUTING.md](CONTRIBUTING.md) and [SECURITY.md](SECURITY.md).

[`@promptaudit/mcp`](https://github.com/PromptAudit-SaaS/mcp) wraps this library as a command-line tool and a local MCP server: masking and scanning of text, JSON and named project files, and a staged-changes check for Git. It processes only what is explicitly passed to it; its README describes the tools and their limits.

## Support and feedback

If PromptAudit Shield is useful to you, consider [starring the repository](https://github.com/PromptAudit-SaaS/shield) as a bookmark or a sign of support. No star is required to use the MIT-licensed tool.

Reproducible examples and honest feedback are welcome: [open an issue](https://github.com/PromptAudit-SaaS/shield/issues) with fictional inputs, the version used, expected behaviour and actual output. Do not include real secrets or personal data. A download is a package retrieval, not evidence of a unique user or a successful run.
