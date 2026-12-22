# Contributing

## Commands

Use Node 22 and the pnpm version in [package.json](package.json).
Run these from the root. Package development needs only public dependencies.

```sh
pnpm --filter '!demo' install --frozen-lockfile
pnpm test
```

`pnpm test` builds the packages, runs their unit tests and exercises
editor views in headless Chrome. To run one suite, build first, then use
`pnpm --filter lezer-spreadsheet test` with the package name you want.

| Task | Command |
| --- | --- |
| Check formatting and lint | `pnpm check` |
| Type-check the packages | `pnpm -r --filter './packages/*' typecheck` |
| Build the website's reference from each `src/README.md` | `pnpm build-docs` |
| Check ESM and CommonJS exports and declarations | `pnpm build && pnpm check:api` |
| Run the [Enron and EUSES corpus check](packages/lezer-spreadsheet/test/corpus/README.md) | `pnpm --filter lezer-spreadsheet corpus` |
| Exercise random edits | `pnpm fuzz` |
| Check package contents and type resolution | `pnpm lint:packages` |

The [site](apps/demo) and its browser tests use the private package
`@brianhung/docs-ui`. With read access to the `@brianhung` scope on GitHub
Packages, run `pnpm install`, then `pnpm dev`. Run `pnpm typecheck` for the
whole workspace. `pnpm test` includes the default seeded fuzz run. [CI](.github/workflows/ci.yml) runs the package checks
on fork pull requests and reserves the site tests for trusted branches.

```sh
pnpm --filter demo exec playwright install chromium firefox webkit
pnpm e2e
```

Playwright builds and serves the site. Set `PLAYWRIGHT_PORT` if port
4180 is busy. To test the local HyperFormula grid after building the
packages, run `PLAYWRIGHT_DEV=1 pnpm --filter demo e2e --grep 'hyperformula computes'`.
Read the [distribution notes](THIRD_PARTY_NOTICES.md#demo) before deploying.

## Design

### Parser

[lezer-spreadsheet](packages/lezer-spreadsheet) describes the grammar
and notation. Keep it independent of CodeMirror. Follow
[lang-sql's tokenizer](https://github.com/codemirror/lang-sql/blob/main/src/tokens.ts)
and [Lezer's JavaScript grammar](https://github.com/lezer-parser/javascript/blob/main/src/javascript.grammar).

- Keep node names and nesting stable. Lowercase rules group syntax
  without adding nodes. Put delimiters in the grammar and highlighting
  in `styleTags`. Flat operator runs and long ranges limit tree depth.
- Keep one grammar. Lezer identifies tokenizers by identity, so
  `tokensFor` builds dialect readers and the context tracker selects
  them. Include dialect, array separators and preceding token context
  in reuse decisions. Cache runs of words during recovery because
  Numbers table names can span many words.
- Treat configs as immutable. Parsers and checkers cache by object
  identity. Keep built-in names in English and translate when reading
  and writing. A list containing only user functions preserves the
  dialect's built-ins.
- Preserve recognizable syntax while a formula is unfinished. The
  editor's `dialectLacks` identifies unsupported constructs for linting.

### Editor

[codemirror-spreadsheet](packages/codemirror-spreadsheet) supplies the
language, editor commands, linting and translation. The host owns the
grid, storage, navigation and function catalog.

- Follow [lang-sql](https://github.com/codemirror/lang-sql/blob/main/src/sql.ts)
  for dialects and language data. Read the dialect from its facet.
  `spreadsheet()` leaves themes, linting and editing extensions to the host.
  Reuse completion sources until their workbook or dialect changes.
- Use `combineConfig` with an explicit merge rule. Keep fields private
  and expose state readers and effects the host needs. Store only what
  transactions must preserve. Put timers, DOM work and requests in view
  plugins. See [autocomplete](https://github.com/codemirror/autocomplete/blob/main/src/view.ts).
- Pair each app's editing behavior and keymap. Put `pointing()` before
  completion and hints. With `defaultKeymap: false`, hosts can bind the
  exported [commands](https://github.com/codemirror/commands/blob/main/src/commands.ts)
  and install `entryHistoryKeymap` at `Prec.lowest`. Commands return
  false when another binding should handle the key. `ignoreWhilePointing`
  and `ignoreWhileEditing` have no counterpart in the commands package:
  they take a key the apps ignore, so the browser doesn't act on it.
- Bind Enter to autocomplete's `acceptCompletion` before committing
  in Excel and Google Sheets modes, so a selected completion takes
  precedence over a cell commit. The older Excel recording differs
  in `cases.ts`.
- Keep opening behavior in the host. In ready mode, Excel and Numbers Enter navigate and
  Sheets Enter edits. `setFormulaModeEffect` selects an opening mode. A blank
  double-click starts entering, while F2 explicitly edits in Excel.
- The parser keeps a lone sign as text. The editor allows pointing after `+`
  in Excel and Sheets and `-` in Excel, before a reference makes it parseable.
  This preserves the syntax tree and the parser's treatment of stored text.
- Use `formulaReferences` for pointing, movement and colors. Keep
  messages translatable with `state.phrase`. Announce a mode change
  in the transaction that sets it.
- Follow the [split-view example](https://codemirror.net/examples/split/).
  Mirror a change once and keep one history. Omit typing events on
  mirrored edits and pointer updates so they don't open another list.
  Give both views fresh states when the active cell changes.
- `mirrorFormula`'s optional `sharedEffects` callback follows
  [collab](https://github.com/codemirror/collab/blob/main/src/collab.ts).
  The demo shares typing effects when bracket closing is enabled so
  either editor can skip an automatically inserted closing bracket.
- Pending commits and cancellations hold an immutable token in state.
  Keep the abort controller outside it. Recheck the token after
  `closeCompletion`, which can dispatch. Release it in both views.
  A replacement view may still own the request after a plugin is destroyed.

### Exports without a counterpart

- `pointing`: spreadsheets write references from arrow keys and clicks during entry, which no CodeMirror package models.
- `clickCell`: the host owns the grid, so a click reaches the editor as a command with its cell.
- `movePointer*`: built like autocomplete's `moveCompletionSelection`, for a pointer on the host's grid.
- `moveReference`: returns a spec, like lint's `setDiagnostics`, for dragging a reference's outline in the grid.
- `translateFormula`: workbooks store English formulas, while entry uses the user's locale.
- `parseReference`: hosts read references, such as a name's `refersTo`, without an editor.
- `mirrorFormula`: the split-view example as a `dispatchTransactions`, for a formula bar and a cell editing one entry.
- `sharedHistory`: the second view undoes through the first view's history, so the pair has one history.
- `dialectLacks`: one grammar reads every dialect, so linting and the checker ask which nodes a dialect lacks.
- `closedFormula`: the text an app stores after closing what the entry left open.
- `cycleAbsolute`: the F4 key, a command over the reference at the caret, as `toggleComment` is over its line.
- `translateName`: one function name between locales, for hosts that list functions in the user's language.
- `formulaContext`: a separate extension, not a `spreadsheet()` option like lang-sql's `schema`, because the
  workbook context changes for each cell while the language stays.
- Dialects swap the context tracker rather than tokenizers, as the parser notes above explain.
- `parseEnd` and `formatEnd` read and write the `ReferenceEnd`s that a `FormulaReference` holds.
- `columnLetters`: hosts label a grid's columns the way references write them.
- `resolveDialect`: the parser, the editor and the checker fill a partial dialect the same way.
- `commaDecimalSeparators`: locales that write `1,5` share one set of separators, spread into a dialect.
- `pointerSheet`: a host shows the sheet the pointer is on, which can differ from the active cell's.
- `referenceColor`: the grid outlines a reference in the color the editor gives its text.
- The packages export helpers their siblings share, such as lezer-spreadsheet's `foldName` and
  codemirror-spreadsheet's `inDeadReference`, with `@hide`, as lang-sql hides fields in `SQLConfig`.

### Checker

[spreadsheet-formula-check](packages/spreadsheet-formula-check) uses
`lintFormula` without an editor. `analyzeFormula` shares its parse tree
with the checker. The CLI and MCP server call the same functions.
Workbook formulas use A1 notation and English spellings. Defined names
can hold lambdas, so the workbook supplies them to the checker.

## Regression tests

Cover one observable behavior per test. Check for existing coverage
before adding a case. Keep detailed editing rules in package tests and
recorded app cases. Browser tests cover host opening, focus, storage and
rendering. Repeat a sequence across layers when it exercises a distinct
integration boundary. Vary an option when it can change the behavior
under test. Keep `test/api.snapshot` stable for bug fixes.

Keep a browser check when it protects a host integration, a recorded app
behavior or a rendering failure that package tests cannot observe. Remove
repeated option combinations unless the options interact. Check rendered
behavior rather than restating CSS declarations. Share DOM readers and grid
coordinates, while keeping keyboard and mouse actions visible in each test.
Use synthetic examples in reports. Keep workbook data and private URLs
out of issues.

| Behavior | Where to look |
| --- | --- |
| Dialect trees, separators, unfinished ranges, long chains and incremental reuse | [Parser fixtures and edit tests](packages/lezer-spreadsheet/test) |
| Locale and reference round trips, grid bounds, syntax flags and local names | [Cells](packages/lezer-spreadsheet/test/test-cell.js) and [formula tests](packages/codemirror-spreadsheet/test/test-formula.ts) |
| Dialect facets, keymaps, command fallthrough and completion filtering | [Editor tests](packages/codemirror-spreadsheet/test/test-spreadsheet.ts) and [view tests](packages/codemirror-spreadsheet/test/webtest-spreadsheet.ts) |
| [Mode transitions](.github/modes.svg), operand positions, host bounds, whole rows and columns, sheet changes and rebased edits | [Pointing](packages/codemirror-spreadsheet/test/test-pointing.ts) and [random edits](packages/codemirror-spreadsheet/test/fuzz.ts) |
| Commit steps, cancellation, stale answers and cell switches | [Host tests](packages/codemirror-spreadsheet/test/test-host.ts) |
| Completion shortcuts and Escape priority, refreshing hints, shared history and mirrored selections | [View tests](packages/codemirror-spreadsheet/test/webtest-spreadsheet.ts) |
| Workbook prefixes, localized input, user functions, analysis, CLI and MCP results | [Checker tests](packages/spreadsheet-formula-check/test) |
| Cell opening, stored text and formulas, caret movement, reference selection, mixed keyboard/mouse input and optional brackets | [Host browser tests](apps/demo/e2e/entry.spec.ts) and [formula browser tests](apps/demo/e2e/formula.spec.ts) |
| Recorded app parity, typing and composition, clearing the grid, engine examples, tooltip cleanup and initial layout | [Browser tests](apps/demo/e2e) |

For a grammar fixture, run `pnpm exec tsx scripts/print.ts` in
`packages/lezer-spreadsheet` with one formula per line on stdin.
Check the tree before adding it to the fixtures.

Record changes to app behavior in Excel, Google Sheets or Numbers.
The parity tests replay those observations in all three browsers.
Document intentional differences in [cases.ts](apps/demo/e2e/parity/cases.ts).
Each replay case has a named test step and compares text, caret,
active cell or stored value according to the observation. A failed case stops
that app's replay so its state cannot contaminate later cases. Preserve the
opening method, initial contents and input order when recording a regression.
Use `FUZZ_SEED` to reproduce a random edit sequence.

## Releasing

Run `pnpm changeset` for a package change. The grammar and editor
version together. The checker versions separately. Run
`FUZZ_RUNS=100000 pnpm fuzz` before a release.

Run the [Release workflow](.github/workflows/release.yaml) manually
with `version`. Review and merge the version pull request. After CI
passes on that commit on `main`, run `publish` using npm trusted publishing.
