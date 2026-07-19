# Chore: Introduce a structured logger and migrate obsidian-cli.ts to it

## Chore Description

`electron/services/obsidian-cli.ts` currently emits 24 raw `console.*` calls. Every
one of them hand-writes the same `[obsidian-cli] ` prefix into the message string, and
none of them can be turned down — verbose per-operation tracing (`openNote called…`,
`verifyNoteExists(…)`) prints in production builds exactly as loudly as genuine errors.

This chore introduces a small structured logger module (`electron/services/logger.ts`)
that owns the service prefix and a log level, then migrates `obsidian-cli.ts` — the
single noisiest file in `electron/` — onto it. The logger is deliberately minimal: four
level methods, a prefix, and an env-var override. No transports, no file sinks, no
formatting engine.

This is maintenance only. No user-facing behavior changes. The `ObsidianCLI` public API
is untouched, so no caller changes.

## Scope

**In scope:**
- Create `electron/services/logger.ts` exporting `buildLogger(service)` and the
  `LogLevel` / `Logger` types.
- Create `test/electron/services/logger.test.ts` covering the logger's behavior.
- Replace **all 24** `console.*` calls in `electron/services/obsidian-cli.ts` with
  logger calls (see the mapping table in Step 3).
- Add the `logger` / `buildLogger` concept to `docs/harness/vocabulary.md`.

**Out of scope — do not touch:**
- The other ~91 `console.*` call sites elsewhere in `electron/`. Explicitly leave
  alone: `prompts.ts` (14), `ai.ts` (14), `ai-tools.ts` (12), `main.ts` (10),
  `ai-handler.ts` (10), `extension-bridge.ts` (7), `obsidian-cli-parsers.ts` (5),
  `ai-streaming.ts` (5), `ai-briefing.ts` (4), `vault.ts` (3), `context.ts` (2),
  `ipc-handlers.ts` (2), `extension-token.ts` (1), `preload.ts` (1),
  `ipc-config.ts` (1).
- `electron/services/obsidian-cli-parsers.ts` — a sibling module and tempting to sweep
  in. It is not part of this chore.
- Any renderer (`src/`) or `chrome-extension/` logging.
- `electron/config.ts` — the log level comes from an env var, **not** from
  `config.toml`. Do not add a field to `AppConfig`.
- The `ObsidianCLI` class's methods, signatures, control flow, and return values.
  This chore changes logging statements only.
- The 3 pre-existing test failures listed under Notes.

## Relevant Files

| File | Why it changes |
|---|---|
| `electron/services/obsidian-cli.ts` | Holds all 24 `console.*` calls being migrated |
| `docs/harness/vocabulary.md` | Harness requires new concepts be added to the glossary before use |

### New Files

| File | Purpose |
|---|---|
| `electron/services/logger.ts` | The structured logger: `buildLogger(service)` → `{ debug, info, warn, error }` |
| `test/electron/services/logger.test.ts` | Tests for level filtering, prefixing, and console routing |

### Search commands used to build the occurrence list

Re-run these to verify the list is still complete before starting:

```bash
# The 24 occurrences in scope (12 log, 3 warn, 9 error):
grep -n 'console\.' electron/services/obsidian-cli.ts

# The out-of-scope occurrences, per file — this count must be unchanged when you finish:
grep -rn 'console\.' --include='*.ts' electron | cut -d: -f1 | sort | uniq -c | sort -rn

# Blast radius — only the class is imported, and its API does not change:
grep -rn "from '.*obsidian-cli'" --include='*.ts' --include='*.mts' --include='*.tsx' electron src test scripts
```

At the time of writing: 24 occurrences in `obsidian-cli.ts`, 115 across `electron/`
total, 7 importers (all importing `ObsidianCLI` the class/type — none reach into
logging). There is **no** existing `test/electron/services/obsidian-cli.test.ts`, and
no test anywhere spies on `console` (`grep -rn "spyOn(console" test/` → no matches), so
migrating these calls cannot break an existing assertion.

## Step by Step Tasks

IMPORTANT: Execute every step in order, top to bottom.

### Step 1 — Add the vocabulary entry first

`docs/harness/vocabulary.md` states: *"When adding a new concept: Add it here first,
then use it in code."* Do this before writing any code.

Add a new section after the existing **Lifecycle** table:

```md
## Logging

| Concept | Word | NOT |
|---|---|---|
| A prefixed, level-aware log sink | `logger` | log, console, reporter |
| Make a logger for a service | `buildLogger` | createLogger, getLogger, makeLogger |
| Verbosity threshold | `level` | verbosity, severity, threshold |
```

Note for the implementor: `buildLogger` — not `createLogger` — is required by the
existing **Transformation** table, which maps "Build from parts" to `build` and
explicitly lists `create` under NOT.

### Step 2 — Write the failing tests, then `logger.ts`

Per the harness (`docs/harness/testing.md`, Three Laws of TDD), write
`test/electron/services/logger.test.ts` **first** and watch it fail, then implement.

Use Given-When-Then comments and one concept per test, matching the existing style in
`test/electron/services/`. Cover exactly these concepts:

- prefixes the message with the service name in brackets
- `debug` and `info` route to `console.log`
- `warn` routes to `console.warn`
- `error` routes to `console.error`
- suppresses levels below the configured threshold (e.g. at `warn`, `debug` and `info`
  produce no output)
- `BRAIN_DUMP_LOG_LEVEL` overrides the default
- `silent` suppresses every level
- an unrecognized `BRAIN_DUMP_LOG_LEVEL` value falls back to the default rather than
  throwing
- forwards extra arguments through to the console method unchanged (so
  `logger.error('openNote failed:', err)` still prints the error object)

Use `vi.spyOn(console, 'log')` etc. and restore in `afterEach`. Save and restore
`process.env.BRAIN_DUMP_LOG_LEVEL` around tests that mutate it.

Then write `electron/services/logger.ts` to this shape:

```ts
export type LogLevel = 'debug' | 'info' | 'warn' | 'error' | 'silent'

export interface Logger {
  debug(message: string, ...details: unknown[]): void
  info(message: string, ...details: unknown[]): void
  warn(message: string, ...details: unknown[]): void
  error(message: string, ...details: unknown[]): void
}

export function buildLogger(service: string): Logger
```

Required behavior:

- **Level ranking:** `debug` < `info` < `warn` < `error` < `silent`. A call is emitted
  only when its level ranks at or above the current threshold.
- **Threshold resolution**, evaluated **on every call** (do not cache at module load —
  caching makes the module untestable and freezes the level before `process.env` is
  set):
  1. `process.env.BRAIN_DUMP_LOG_LEVEL`, if it is one of the five valid values.
  2. Otherwise `'debug'` when `process.env.NODE_ENV !== 'production'`.
  3. Otherwise `'info'`.
- **Output:** `debug` and `info` → `console.log`; `warn` → `console.warn`; `error` →
  `console.error`. Prefix the first argument as `` `[${service}] ${message}` `` and
  spread `...details` through unchanged.

Keep the file well inside the harness limits (~60 lines; each function 2–20 lines,
indent depth ≤ 2). Follow the step-down rule: exported `buildLogger` at the top, the
level-resolution and emit helpers below it.

### Step 3 — Migrate `obsidian-cli.ts`

Add the import and a module-level logger instance near the top of
`electron/services/obsidian-cli.ts`, beside the existing `OBSIDIAN_BIN` constant:

```ts
import { buildLogger } from './logger'

const OBSIDIAN_BIN = '/Applications/Obsidian.app/Contents/MacOS/obsidian'
const log = buildLogger('obsidian-cli')
```

Then replace each call per the table below. **Strip the literal `[obsidian-cli] `
prefix from every message string** — the logger now owns it. Change nothing else:
same messages, same interpolations, same extra arguments, same control flow.

| Line (before) | Current call | Becomes |
|---|---|---|
| 28 | `console.log('[obsidian-cli] Available')` | `log.info('Available')` |
| 31 | `console.warn('[obsidian-cli] Not available — falling back to direct file access')` | `log.warn('Not available — falling back to direct file access')` |
| 36 | `console.log('[obsidian-cli] Now available')` | `log.info('Now available')` |
| 78 | `console.log('[obsidian-cli] openNote called, available:', …)` | `log.debug('openNote called, available:', …)` |
| 81 | `console.log('[obsidian-cli] openNote success:', …)` | `log.debug('openNote success:', …)` |
| 83 | `console.error('[obsidian-cli] openNote failed:', err)` | `log.error('openNote failed:', err)` |
| 88 | `console.log(\`[obsidian-cli] createNote: …\`)` | `log.debug(\`createNote: …\`)` |
| 91 | `console.warn(\`[obsidian-cli] createNote BLOCKED: …\`)` | `log.warn(\`createNote BLOCKED: …\`)` |
| 99 | `console.error(\`[obsidian-cli] createNote: CLI returned success…\`)` | `log.error(\`createNote: CLI returned success…\`)` |
| 101 | `console.error(\`[obsidian-cli] createNote failed:\`, err)` | `log.error('createNote failed:', err)` |
| 108 | `console.log(\`[obsidian-cli] overwriteNote: …\`)` | `log.debug(\`overwriteNote: …\`)` |
| 112 | `console.log(\`[obsidian-cli] overwriteNote: wrote …\`)` | `log.debug(\`overwriteNote: wrote …\`)` |
| 114 | `console.error(\`[obsidian-cli] overwriteNote filesystem write failed:\`, err)` | `log.error('overwriteNote filesystem write failed:', err)` |
| 119 | `console.error(\`[obsidian-cli] overwriteNote CLI fallback failed:\`, err)` | `log.error('overwriteNote CLI fallback failed:', err)` |
| 132 | `console.warn(\`[obsidian-cli] findNotePath: asked for …\`)` | `log.warn(\`findNotePath: asked for …\`)` |
| 141 | `console.log(\`[obsidian-cli] appendToNote: …\`)` | `log.debug(\`appendToNote: …\`)` |
| 147 | `console.log(\`[obsidian-cli] appendToNote: appended …\`)` | `log.debug(\`appendToNote: appended …\`)` |
| 149 | `console.error(\`[obsidian-cli] appendToNote filesystem write failed:\`, err)` | `log.error('appendToNote filesystem write failed:', err)` |
| 155 | `console.error(\`[obsidian-cli] appendToNote failed:\`, err)` | `log.error('appendToNote failed:', err)` |
| 166 | `console.error(\`[obsidian-cli] prependToNote filesystem write failed:\`, err)` | `log.error('prependToNote filesystem write failed:', err)` |
| 211 | `console.log('[obsidian-cli] openNotePath called, available:', …)` | `log.debug('openNotePath called, available:', …)` |
| 214 | `console.log('[obsidian-cli] openNotePath success:', …)` | `log.debug('openNotePath success:', …)` |
| 216 | `console.error('[obsidian-cli] openNotePath failed:', err)` | `log.error('openNotePath failed:', err)` |
| 222 | `console.log(\`[obsidian-cli] verifyNoteExists("${name}"): …\`)` | `log.debug(\`verifyNoteExists("${name}"): …\`)` |

Resulting distribution: 10 `debug`, 2 `info`, 3 `warn`, 9 `error` = 24.

Where a call currently uses a template literal with no interpolation (lines 101, 114,
119, 149, 155, 166), convert it to a plain single-quoted string to match the file's
dominant style.

Line numbers are from the pre-change file and will drift as you edit — match on the
message text, not the line number.

### Step 4 — Run the validation commands

Run every command in the next section. All must exit clean.

## Validation Commands

Execute every command. Every one must exit clean.

Source: the Validation Commands table in `.claude/PROJECT.md`. The two
`chrome-extension/` commands listed there are omitted here — this chore does not touch
`chrome-extension/`, which has its own `node_modules` and is excluded from the root
`tsconfig.json`.

```bash
npm run typecheck    # tsc --noEmit — must pass with zero errors
npm test             # full suite; see Notes for the 3 known pre-existing failures
```

Chore-specific checks:

```bash
# Must print nothing — zero raw console calls remain in the migrated file:
grep -n 'console\.' electron/services/obsidian-cli.ts

# Must print nothing — the logger owns the prefix now, no message hand-writes it:
grep -n '\[obsidian-cli\]' electron/services/obsidian-cli.ts

# Must print exactly 24 — every migrated call landed on the logger:
grep -c 'log\.\(debug\|info\|warn\|error\)' electron/services/obsidian-cli.ts

# Must print 91 — the out-of-scope call sites are untouched
# (115 total before this chore, minus the 24 migrated):
grep -rn 'console\.' --include='*.ts' electron | wc -l

# Must print nothing — the logger module itself is the only place console is allowed,
# and it must not import anything from obsidian-cli (no cycles):
grep -n "obsidian" electron/services/logger.ts
```

## Notes

**Pre-existing failures — do not attribute these to your changes, and do not fix them
in this chore.** Baseline on `main` before any work, from `npm test`:

```
Test Files  2 failed | 21 passed (23)
     Tests  3 failed | 359 passed (362)
```

The three failures are:
- `test/electron/services/prompts.test.ts` — "assembles sections in correct order
  separated by ---"
- `test/electron/services/prompts.test.ts` — "skips missing sections"
- `test/src/hooks/useAppKeyboard.test.ts` — "Enter does not select command when query
  partially matches"

`.claude/PROJECT.md` root-causes the first two: `electron/services/prompts.ts:126`
unconditionally appends a `## Current Date` section that those tests predate. That is a
real inconsistency, not flakiness — and it is **not** this chore's to fix.

After this chore the suite must show **3 failed | N passed** with the same three names,
plus the new passing `logger.test.ts` cases. Any fourth failure is yours.

`npm run typecheck` passes clean on the baseline — it must still pass clean after.

**No new dependencies.** The logger wraps `console`; nothing is installed.

**Deferred deliberately:**
- The other ~91 `console.*` call sites across `electron/`. Migrating them is a natural
  follow-up chore once this logger has proven itself on one file.
- Config-file control of the log level. The env var `BRAIN_DUMP_LOG_LEVEL` is the only
  knob for now — wiring it through `config.toml` would mean touching `AppConfig`,
  `loadConfig`, `saveConfig`, and `config.test.ts`, which is a separate chore.
- File/rotating transports, timestamps, and structured JSON output. Not needed; adding
  them now would be the premature configurability CLAUDE.md warns against.

**Behavior change worth knowing:** in a production build (`NODE_ENV=production`) the 10
`debug` calls now go silent, where previously they printed. That is the point of the
chore. In dev (`npm run dev`) the default threshold is `debug`, so output is unchanged
from today. Set `BRAIN_DUMP_LOG_LEVEL=debug` to get the verbose tracing back in a
production build.

**Read `.claude/PROJECT.md` before starting.** It is this repo's authoritative context
file and the validation commands above are taken from its Validation Commands table.
Two entries there bear directly on this chore:

- *"Logging is prefixed console. `console.error`/`console.log` with a bracketed
  subsystem tag … ~118 such call sites. No logging library."* — this chore is the first
  step away from that convention. It is deliberately scoped to one file so the pattern
  can be judged before the other ~91 `electron/` call sites follow. PROJECT.md's Code
  Conventions section will be stale for `obsidian-cli.ts` once you finish; updating it
  is **out of scope** — flag it to the user instead.
- *"Lint: none."* — there is no ESLint/Prettier/Biome config in the repo. Do not run or
  add a lint step. `tsc --noEmit` is the only static check.
