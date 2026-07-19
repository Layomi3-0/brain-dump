# Chore: Replace `any` types in ai-streaming.ts

## Chore Description

`electron/services/ai-streaming.ts` has 14 uses of `: any` (as a variable
annotation, function parameter type, or return type) spread across its Gemini
and Claude streaming paths. These erase type safety on exactly the surface
that matters most in this file — the shape of messages, tool blocks, and
provider SDK params flowing through the tool-call loop. Both `@anthropic-ai/sdk`
and `@google/generative-ai` ship full TypeScript definitions; every `any` in
this file can be replaced with a real type from one of those packages, a type
already declared in this file, or a `ReturnType<typeof ...>` derived from a
sibling function — with zero runtime behavior change.

This is a type-only chore. No logic, control flow, or exported signatures
change in an observable way (the two exported generator functions,
`streamGemini` and `streamClaude`, keep identical parameter and return types).

## Scope

**In scope:** `electron/services/ai-streaming.ts` only — all 14 `: any` sites
in that file (verified count below).

**Out of scope:**
- The ~15-17 other `any` usages elsewhere in `electron/` (e.g. `ai-tools.ts`,
  `ai-tools-defs.ts`, `ai-tools-kanban.ts`, ipc handlers). Do not touch them.
- `electron/services/ai-tools.ts` — `getGeminiTools()` in that file builds
  `parameters.type: 'OBJECT' as const` (a plain string literal) instead of
  using the `SchemaType.OBJECT` enum member that `@google/generative-ai`'s
  `FunctionDeclaration` type expects. This causes a real structural mismatch
  (TypeScript enums are nominally branded, so the literal isn't assignable
  even though the runtime string is identical) — see Step 1 below for how to
  bridge it locally with a cast instead of editing `ai-tools.ts`.
- No behavior changes, no refactors beyond adding/replacing type annotations.
- Do not add new runtime dependencies — `@anthropic-ai/sdk` and
  `@google/generative-ai` are already installed and already imported in this
  file.

## Relevant Files

- `electron/services/ai-streaming.ts` — the only file that changes. All 14
  `any` sites, found via `grep -n ': any' electron/services/ai-streaming.ts`
  (re-run this to reverify the count before starting; it must return exactly
  14 lines):
  1. Line 89 — `const modelConfig: any = { model, systemInstruction: systemPrompt }` (in `startGeminiChat`)
  2. Line 107 — `async function* consumeGeminiStream(response: any, signal?: AbortSignal)`
  3. Line 132 — `function buildGeminiMessageParts(text: string, attachments: Attachment[]): any[]`
  4. Line 133 — `const parts: any[] = []` (inside `buildGeminiMessageParts`)
  5. Line 175 — `const toolResults: any[] = []` (inside `streamClaude`)
  6. Line 209 — `const contentBlocks: any[] = []` (inside `toClaudeMessages`)
  7. Line 223 — `function toClaudeAttachmentBlock(att: Attachment): any | null`
  8. Line 244 — `tools: any[],` (parameter of `startClaudeStream`)
  9. Line 247 — `const config: any = { model, max_tokens: 32768, system: systemPrompt, messages }` (inside `startClaudeStream`)
  10. Line 263 — `async function* consumeClaudeStream(stream: any, signal?: AbortSignal)`
  11. Line 300 — `function ageToolResults(messages: any[]): void`
  12. Line 320 — `function findToolName(messages: any[], toolUseId: string, beforeIndex: number): string`
  13. Line 331 — `function toAssistantContent(textParts: string[], toolBlocks: ClaudeToolBlock[]): any[]`
  14. Line 332 — `const content: any[] = []` (inside `toAssistantContent`)

  (Line numbers are as of the commit this plan was written against — if they've
  drifted, match by the surrounding function name instead.)

- `electron/services/ai-tools.ts` — **read-only reference**. `getClaudeTools()`
  and `getGeminiTools()` are defined here with inferred return types; this
  chore relies on `ReturnType<typeof getClaudeTools>` and casts against
  `getGeminiTools()`'s output but does not edit this file.

### New Files

None.

## Step by Step Tasks

IMPORTANT: Execute every step in order, top to bottom. All steps are edits to
`electron/services/ai-streaming.ts`.

### Step 1 — Add the type imports

Change the top-of-file import (currently line 1):

```ts
import type { GoogleGenerativeAI } from '@google/generative-ai'
```

to:

```ts
import type { GoogleGenerativeAI, ModelParams, Part, GenerateContentStreamResult } from '@google/generative-ai'
```

`Anthropic` (the default type import on line 2) is already imported and
already used as a namespace elsewhere in the file (e.g. `Anthropic.MessageParam[]`
in `toClaudeMessages`) — no change needed to that import line.

### Step 2 — `startGeminiChat`: type `modelConfig` (site 1)

Before:

```ts
  const vaultAvailable = obsidianCLI?.isAvailable() ?? false
  const modelConfig: any = { model, systemInstruction: systemPrompt }
  if (!options?.disableTools) {
    modelConfig.tools = getGeminiTools(vaultAvailable)
  }
```

After:

```ts
  const vaultAvailable = obsidianCLI?.isAvailable() ?? false
  const modelConfig: ModelParams = { model, systemInstruction: systemPrompt }
  if (!options?.disableTools) {
    modelConfig.tools = getGeminiTools(vaultAvailable) as ModelParams['tools']
  }
```

The cast on the `tools` assignment is required, not optional — verified by
direct `tsc --noEmit` against the real `@google/generative-ai` and
`ai-tools.ts` types. Without it, TypeScript rejects the assignment because
`getGeminiTools()`'s inferred return type uses the string literal `'OBJECT'`
where the SDK's `FunctionDeclaration.parameters.type` field expects the
nominal `SchemaType.OBJECT` enum member (see Scope/Out-of-scope above for why
`ai-tools.ts` itself isn't touched).

### Step 3 — `consumeGeminiStream`: type the `response` param (site 2)

Before:

```ts
async function* consumeGeminiStream(response: any, signal?: AbortSignal): AsyncGenerator<string, GeminiFunctionCall[]> {
```

After:

```ts
async function* consumeGeminiStream(response: GenerateContentStreamResult, signal?: AbortSignal): AsyncGenerator<string, GeminiFunctionCall[]> {
```

No other changes needed in this function — `response.stream`, `chunk.text()`,
and `chunk.candidates?.[0]?.content?.parts` all resolve cleanly against
`GenerateContentStreamResult`.

### Step 4 — `buildGeminiMessageParts`: type return and local array (sites 3, 4)

Before:

```ts
function buildGeminiMessageParts(text: string, attachments: Attachment[]): any[] {
  const parts: any[] = []
```

After:

```ts
function buildGeminiMessageParts(text: string, attachments: Attachment[]): Part[] {
  const parts: Part[] = []
```

Function body is otherwise unchanged — both pushed shapes
(`{ inlineData: { mimeType, data } }` and `{ text }`) are valid members of the
`Part` union.

### Step 5 — `streamClaude`: type `toolResults` (site 5)

Inside `streamClaude`, before:

```ts
    const toolResults: any[] = []
```

After:

```ts
    const toolResults: Anthropic.ToolResultBlockParam[] = []
```

The pushed shape (`{ type: 'tool_result', tool_use_id: block.id, content: result.message }`)
already matches `Anthropic.ToolResultBlockParam` — no other change in this
block.

### Step 6 — `toClaudeMessages`: type `contentBlocks` (site 6)

Before:

```ts
    const contentBlocks: any[] = []
```

After:

```ts
    const contentBlocks: Anthropic.ContentBlockParam[] = []
```

### Step 7 — `toClaudeAttachmentBlock`: type the return (site 7)

Before:

```ts
function toClaudeAttachmentBlock(att: Attachment): any | null {
```

After:

```ts
function toClaudeAttachmentBlock(att: Attachment): Anthropic.ImageBlockParam | Anthropic.DocumentBlockParam | null {
```

Function body is unchanged — both returned object literals already match
these two block-param shapes exactly.

### Step 8 — `startClaudeStream`: type the `tools` param (site 8)

Before:

```ts
function startClaudeStream(
  client: Anthropic,
  model: string,
  systemPrompt: string,
  messages: Anthropic.MessageParam[],
  tools: any[],
  signal?: AbortSignal,
) {
```

After:

```ts
function startClaudeStream(
  client: Anthropic,
  model: string,
  systemPrompt: string,
  messages: Anthropic.MessageParam[],
  tools: ReturnType<typeof getClaudeTools>,
  signal?: AbortSignal,
) {
```

`getClaudeTools` is already imported at the top of the file (`import { getClaudeTools, getGeminiTools, executeTool } from './ai-tools'`)
— no new import needed.

### Step 9 — `startClaudeStream`: type `config` (site 9)

Immediately below the signature from Step 8, before:

```ts
  const config: any = { model, max_tokens: 32768, system: systemPrompt, messages }
  if (tools.length > 0) config.tools = tools
  return client.messages.stream(config, signal ? { signal } : undefined)
```

After:

```ts
  const config: Anthropic.MessageStreamParams = { model, max_tokens: 32768, system: systemPrompt, messages }
  if (tools.length > 0) config.tools = tools
  return client.messages.stream(config, signal ? { signal } : undefined)
```

No cast needed here — `ReturnType<typeof getClaudeTools>` (from Step 8) is
structurally assignable to `Anthropic.MessageStreamParams['tools']` as-is
(verified by direct `tsc --noEmit`).

### Step 10 — `consumeClaudeStream`: type the `stream` param (site 10)

Before:

```ts
async function* consumeClaudeStream(stream: any, signal?: AbortSignal): AsyncGenerator<string, ClaudeStreamResult> {
```

After:

```ts
async function* consumeClaudeStream(stream: ReturnType<typeof startClaudeStream>, signal?: AbortSignal): AsyncGenerator<string, ClaudeStreamResult> {
```

This ties `consumeClaudeStream`'s input directly to `startClaudeStream`'s
actual return type instead of re-deriving the Anthropic SDK's internal
`MessageStream` class name (which isn't re-exported under the `Anthropic`
namespace this file imports).

### Step 11 — `ageToolResults`: type `messages` (site 11)

Before:

```ts
function ageToolResults(messages: any[]): void {
```

After:

```ts
function ageToolResults(messages: Anthropic.MessageParam[]): void {
```

Function body is unchanged. The existing `Array.isArray(msg.content)` guard
narrows `msg.content` to `Anthropic.ContentBlockParam[]`, and
`block.type !== 'tool_result'` narrows `block` to `Anthropic.ToolResultBlockParam`
before `block.content = ...` is assigned — this narrows and typechecks
correctly with no further changes (verified by direct `tsc --noEmit`).

### Step 12 — `findToolName`: type `messages` (site 12)

Before:

```ts
function findToolName(messages: any[], toolUseId: string, beforeIndex: number): string {
```

After:

```ts
function findToolName(messages: Anthropic.MessageParam[], toolUseId: string, beforeIndex: number): string {
```

Function body is unchanged — the `block.type === 'tool_use'` check narrows to
`Anthropic.ToolUseBlockParam`, which has `.name`.

### Step 13 — `toAssistantContent`: type return and local array (sites 13, 14)

Before:

```ts
function toAssistantContent(textParts: string[], toolBlocks: ClaudeToolBlock[]): any[] {
  const content: any[] = []
```

After:

```ts
function toAssistantContent(textParts: string[], toolBlocks: ClaudeToolBlock[]): Anthropic.ContentBlockParam[] {
  const content: Anthropic.ContentBlockParam[] = []
```

Function body is unchanged — the pushed `text` and `tool_use` block literals
are both valid `Anthropic.ContentBlockParam` members, and `ClaudeToolBlock.input`
(`Record<string, string>`) is assignable to `ToolUseBlockParam.input` (`unknown`).

### Step 14 — Validate

Run the Validation Commands below. All must pass with zero regressions.

## Validation Commands

Execute every command. Every one must exit clean.

- `npm run typecheck` — `tsc --noEmit`; must show zero errors, including in
  `electron/services/ai-streaming.ts`
- `npm test` — full Vitest suite (374 tests / 24 files as of this writing);
  zero regressions
- `npm run build` — production `electron-vite build`; must succeed
- `grep -c ': any' electron/services/ai-streaming.ts` — must print `0`
- `grep -rn ': any' electron/ --include="*.ts" | grep -v ai-streaming.ts | wc -l` —
  must print the same count as before this chore started (confirms nothing
  outside the target file was touched)

## Notes

- All 14 replacement types were verified to compile by writing standalone
  scratch `.ts` files that import the real `@anthropic-ai/sdk` and
  `@google/generative-ai` type declarations (and, for the two `ReturnType<typeof ...>`
  sites, the real `ai-tools.ts` functions) and running
  `tsc --noEmit --strict` against them directly — every site above compiled
  clean except the Gemini `tools` assignment in Step 2, which needs the
  documented cast. No scratch files were left behind.
- The `Anthropic.MessageStream` class (the real runtime type of
  `client.messages.stream()`'s return value) is not re-exported under the
  `Anthropic` namespace this file imports — it lives at
  `@anthropic-ai/sdk/lib/MessageStream` internally. That's why Step 10 uses
  `ReturnType<typeof startClaudeStream>` instead of naming that class
  directly; don't try to import it from the internal path.
- No pre-existing test failures to worry about — the suite was green as of
  2026-07-18 per `.claude/PROJECT.md`. Any failure after this chore's changes
  is new and belongs to this chore.
- No new dependencies. No lint step exists in this repo (per
  `.claude/PROJECT.md`) — do not invent one.
