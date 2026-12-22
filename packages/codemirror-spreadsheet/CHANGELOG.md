## 1.0.0-alpha.2 (2026-12-23)

### Breaking changes

`acceptUntypedCompletion` is gone. The keymaps accept a completion on Enter with autocomplete's `acceptCompletion`.

`parseReference`, `ParsedReference`, `CellRange`, `dialectLacks` and `translateName` moved here from lezer-spreadsheet. `dialectLacks` takes the node, a function that reads the text between two positions, and the config.

`formulaReferences` returns an empty list without `pointing` or `referenceHighlighting`.

`cancelFormula` returns false while a completion list is open, and, unless the dialect writes a function's parameters, while a snippet has a next field. A Tab step of `commitFormulaWith` returns false while a snippet has a field in that direction.

### Bug fixes

`lintFormula` reports R1C1 rows and columns with a malformed offset, such as `R[abc]` and `C[x]`, as it does cells.

A jump with `movePointer`, as Ctrl-arrow does, toward an edge the grid lacks returns false instead of throwing or scanning without end. Toward row 1 or column A it still stops at the edge of the data.

### New features

`inDeadReference`, which tells whether a reference node is on a deleted sheet, is exported for spreadsheet-formula-check and left out of the docs.

The keymaps' commands are exported: `leaveFirstParameter`, `ignoreWhilePointing`, `ignoreWhileEditing`, `selectFirstCompletion`, `selectLastCompletion` and `selectPreviousCompletion`.

## 1.0.0-alpha.1 (2026-12-21)

### Breaking changes

`pointing()` names its content attribute `data-cell-mode`, replacing `data-formula-mode`. Update CSS selectors that use the previous name.

`pointing()` no longer marks where a reference can go. Add `pointCue()` for the mark.

`getFormulaMode`, `getPointer`, `getPointerSheet` and `getReferences` are now `formulaMode`, `currentPointer`, `pointerSheet` and `formulaReferences`.

`translateFormula(text, dialect, {toEnglish})` converts between a dialect's locale and English. It no longer converts between apps.

Requires codemirror-parameter-hints 1.0.0-alpha.1, which now styles the help links.

`spreadsheet()` no longer tracks references. `formulaReferences` still reads them; `pointing()` and `referenceHighlighting()` keep them up to date.

### New features

`ParameterSpec.type` supplies an optional type label for parameter hints.

`pointCue()` marks the caret wherever pointing would write a reference, in edit mode and the formula bar too, as Google Sheets does.

`mirrorFormula` takes an optional `sharedEffects` callback for extensions such as bracket closing.

`spreadsheet()` sets `data-formula` on the editor for styling formulas and plain cell content separately.

`lintFormula`, `FormulaProblem` and `translateFormula`, moved from lezer-spreadsheet.

### Bug fixes

Picking a function or table from the completion list types its bracket as input, so `closeBrackets()` closes it as it does a typed one.

In Excel and Google Sheets modes, Enter accepts the selected completion before committing the cell, using autocomplete's `acceptCompletion` command. Sheets also accepts it on Shift-Enter and selects the previous completion on Shift-Tab, stopping at the first.

Starting a formula in a Sheets cell opened for editing enables reference selection. Excel keeps an explicit edit mode until F2.

Pointing accepts a lone `+` in Excel and Sheets, and a lone `-` in Excel.

`lintFormula` reports an A1 cell, column or row outside the dialect's grid, such as `$XFE$1`, which the apps don't take as a formula.

Ctrl-click and Cmd-click join the added reference with the argument separator, as Excel and Google Sheets do, even outside a function. Numbers uses `+` outside an argument list.

## 0.2.0 (2026-12-15)

### Breaking changes

`CellCorner` is gone. A `Pointer`'s `anchor` and `head` are `ReferenceEnd`s, as written, with a null row or column for whole columns or rows.

`Pointer` extends `FormulaReference`, so it has the `file`, `key` and `colorIndex` of the reference it is.

`SpreadsheetDialect.config` keeps its name lists in English, with `translations` applying as it is read and written, and lists the `functions` that aren't `userDefined` as `builtInFunctions` by their English names.

codemirror-parameter-hints 0.10 is a peer dependency, so that the editor and your app share one copy. Pass the new `needsFormulaRefresh` as the `needsRefresh` of `signatureHelp`, for the hints to close in ready mode, and of `linter`, for its marks to follow a change of dialect. List `signatureHelp()` before `autocompletion()`.

A dialect spec's `editing` names the app whose editing it follows, `"excel"`, `"googleSheets"` or `"numbers"`, and `pointing` binds that app's keymap. A spec no longer takes a `keymap`: pass `defaultKeymap: false` to `pointing` and bind the exported keymaps or commands, with `entryHistoryKeymap` at `Prec.lowest`.

The editor reads the dialect from `spreadsheet()` or the dialect's `extension`, not from the language in the state, so a language configured apart from its dialect no longer falls back to Excel.

`commitFormula` is a command that commits and stays in the cell. `commitFormulaWith(step)` returns one that commits with a step.

`spreadsheetHighlighting`, `spreadsheetLightHighlightStyle` and `spreadsheetDarkHighlightStyle` are gone. Use a `HighlightStyle` of your own, or `defaultHighlightStyle`.

The `tableReferences` and `referenceOperators` dialect fields are split and renamed as in lezer-spreadsheet 0.2.0.

### Bug fixes

`mirrorFormula` no longer passes a change's user event to the other view, where a deletion or an accepted completion would open parameter hints over the grid. A paste or other change that history wouldn't join stays its own undo step.

Functions that are all `userDefined` no longer make every other call parse as `UserFunction`.

`cursorFormulaStart` returns false outside an entry or a formula, and `moveReference` returns null without `pointing`, as in ready mode.

`SpreadsheetDialect.define` throws a `RangeError` for an unknown `editing`.

In Google Sheets, a host's completion source is asked again as the typed text changes, so that its list keeps only what starts with it.

`spreadsheetLinter` passes each message's phrase and its argument to `state.phrase`, so that `EditorState.phrases` can translate it.

### New features

The commands the keymaps bind are exported: `movePointer`, `movePointerToSheet`, `movePointerHome`, `pointWholeColumns`, `pointWholeRows`, `commitFormulaOnArrow`, `cycleAbsolute`, `cycleAbsoluteAndSelect`, `toggleFormulaMode`, `toggleFormulaModeAndPoint`, `insertNewlineInEntry`, `cursorFormulaStart`, `dropDanglingPrefix`, `finishReference`, `openPickList`, `acceptUntypedCompletion` and `toggleSignatureHelp`, with the `GridStep` type.

The `FormulaContext` type, which `formulaContext` takes, is exported.

The `PointerMove` type, which the `move` option gets, is exported, as is `PointerTarget`, which `formatReference` gets, and the `ReferenceEnd` and `AxisPosition` types from lezer-spreadsheet.

## 0.1.4 (2026-12-15)

### Documentation

The usage example binds `defaultKeymap`, and `spreadsheetLinter` says why it leaves out syntax errors and unfinished formulas.

## 0.1.3 (2026-12-15)

### New features

The `CellCorner` type, which `Pointer.anchor` and `Pointer.head` use, is re-exported from lezer-spreadsheet.

## 0.1.2 (2026-12-15)

### New features

The `CellPosition` and `CellRange` types are re-exported from lezer-spreadsheet.

## 0.1.1 (2026-12-15)

### Bug fixes

Parameter hints close when an effect alone sets ready mode. Requires codemirror-parameter-hints 0.3.0.

The `FormulaMode` and `SettableMode` types are exported.

## 0.1.0 (2026-12-14)

### New features

A `SpreadsheetDialect` can be used as a language extension. Its `configureLanguage` method returns a dialect with a reconfigured parser.

### Bug fixes

`spreadsheetLanguage` parses as `Excel` does, so `=A1:B` reads the same with or without a dialect.

Reference colors distinguish workbook, sheet and column names containing an exclamation mark.

Jumping past a run of filled cells checks each visited cell at most once.

Reference highlighting updates the entire range when the last sheet in a long chain is deleted or restored.

Pointing respects host transaction filters. Computing a reference move or closing a formula no longer runs those filters.

In Numbers, clicking the second end of a range in another table writes the sheet and table name once for the whole range.

Closing completion during a commit or cancellation no longer lets a cell switch save or end the wrong entry.

An open completion list follows changes to the dialect and workbook context.

In Google Sheets, `ifOperand` preserves the source's mapping, match ranges and commit characters, and passes the full result to its update function.

## 0.1.0-alpha.3 (2026-12-13)

### Bug fixes

Use codemirror-parameter-hints 0.2, whose hints follow each call's overload, tell chained calls apart, and aren't held off by other extensions' effects.

In Numbers, a click or Option-arrow after a range's colon finishes the range when its start names a table or sheet.

A range across sheets goes on from either end, by arrow key or by Shift-click on any sheet it spans.

In Excel, a click after a typed prefix naming the formula's own sheet keeps the prefix.

## 0.1.0-alpha.2 (2026-12-13)

### Breaking changes

`argumentHints`, `ArgumentHintView` and `ArgumentHint` are gone for `codemirror-parameter-hints`' `signatureHelp()`, which `spreadsheet()` gives a source, with the `cm-spreadsheetHint` classes now `cm-signature-tooltip` and its parts.

`formulaContext()`'s `cursors` option is now `activeCells`.

`SpreadsheetDialect.extension` is gone, since `spreadsheet({dialect})` installs a dialect.

`setFormulaMode` is now `setFormulaModeEffect`.

`spreadsheet()` is the language alone and takes only a `dialect`, while `pointing()`, `argumentHints()` and `formulaContext()` take the other options.

`dialect` takes a `SpreadsheetDialect`, and `functions` and `referenceStyle` move into `SpreadsheetDialect.define`. The `formula` option is gone.

`origin`, `sheet`, `table`, `sheets`, `names` and `tables` move to `formulaContext()` and no longer take functions of the state.

`argumentHints`'s `render` takes the view and returns an `ArgumentHintView`, and `argumentHintPosition` is its `above` option.

The `autocomplete`, `bracketMatching` and `highlight` options are gone. Your app adds `autocompletion()` and `bracketMatching()`, and `spreadsheetHighlighting` highlights.

`FormulaReference.color` is gone, and `referenceColor(state, colorIndex)` gives it.

The presets `excel()`, `googleSheets()` and `numbers()` are gone. `Excel`, `GoogleSheets` and `Numbers` carry each app's keys and editing behaviour; use `spreadsheet({dialect})` with `pointing()`.

`referenceColors` is now `referenceHighlighting({colors})`.

`cue`, `commitOnArrow` and the other options that tell Excel from Google Sheets are gone, since the dialects set them, and the cue is hidden by styling `.cm-pointCue`.

`rows` and `columns` are now `maxRows` and `maxColumns`.

`keymap` is now `pointing()`'s `defaultKeymap: false`, and `escapeClosesArgumentHint` is gone.

`move` and `formatReference` take the state first, `move`'s step may leave out `extend` and `jump`, and `formatReference` returns a string or null, not undefined.

`commit` and `cancel` take an `AbortSignal`, and `commit`, `navigate` and `commitFormula` take a `CommitStep`, which replaces `GridStep`, whose `key` is `"Enter"`, `"Tab"` or `"Home"`.

`pointAt` is merged into `clickCell`, which takes a `kind`, and a pointer's `span` is now `kind`.

The `on…Change` callbacks are gone, since an update listener can compare the state getters.

`mirrorFormula` returns a `dispatchTransactions` function, and `sharedHistory` takes only the owner.

The `@codemirror` packages are dependencies rather than peer dependencies, nothing from `lezer-spreadsheet` is re-exported, and `parseReference`, `CellRange` and `ParsedReference` move to it.

`canPoint`, `cycleAbsolute`, `toggleFormulaMode`, `insertLineBreak`, `functionsFromNames`, `formatSignature`, `isFormula`, `getActiveReference`, `getArgumentHint`, `spreadsheetCompletionSource`, `pointingKeymap`, `FormulaMode`, the pointing and argument hint commands, and the `SpreadsheetConfig`, `PointingConfig`, `GridStep`, `PointerMove`, `PointerDescription`, `PointerSpan`, `HistoryCommands`, `RenderArgumentHint` and `Source` types are no longer exported.

Optional fields no longer take an explicit `undefined` under `exactOptionalPropertyTypes`.

### Bug fixes

Pointing and Enter follow new Excel, Google Sheets and Numbers recordings: after a sheet prefix, `%`, a string or a range colon, before an operator, on a list offering only the word typed, and on Enter after `=`, a separator or a bare prefix.

In Google Sheets, an operator typed in edit mode lets the arrows point. In Numbers, Option-arrow drops a dangling colon or prefix and points before an operand or after a space, Return first finishes a typed cell reference, and an entry opened on a formula points at its last reference.

In Numbers, an accepted function writes a repeating parameter once, Tab from its last parameter goes past the call, Shift-Tab from its first goes to the formula's start, a point after an operand adds a reference with `+` while a click replaces a typed reference or word, and one Escape cancels the entry.

A click across sheets to one the context does not list keeps the sheets in the order given.

Tab and Shift-Tab move between snippet fields, and Escape clears them, before they commit or cancel the entry.

Accepting a function before a `(` after spaces, as in `=SU (A1)`, writes no second `(`.

In Excel, Enter closes the empty call of a function that takes no arguments, as `=PI(`.

A `formatReference` or argument hint `render` callback that throws is logged through `EditorView.exceptionSink`.

R1C1 rows and columns written alone, as `R[-1]`, are references.

Function, sheet, table and host names match as the parser matches them, so that `=tarih(` finds `TARİH`.

A function called by its English name in a translated dialect, as `=DATE(` beside `TARİH`, shows its hint, and translated `LET` and `LAMBDA` define their local names.

Completion reads names with the parser's characters, so that `=ผลิ` completes `ผลิต`, and replaces only the token the parser reads, so that `={TaxR|\1}` in a comma-decimal locale keeps its `\1`.

Completion offers only functions, names, sheets, tables and columns that read back where they are written, inside an array too, so that `Q1-Sales` is left out in Excel and a column `@x` is written `'@x`.

In Excel, completion inside an array offers only constants, and where a reference must stand, only reference errors.

Completion no longer writes over the first sheet of a range, a quoted name after the caret, or a specifier's items after the caret.

As in Excel and Google Sheets, nothing is completed where a word goes on after the caret.

Parameter values are written in the dialect, so that `0.5` is `0,5` in a comma-decimal locale.

A sheet name is quoted unless the dialect reads it bare, so that `ผลิต` stays bare and `a.b` is quoted where `.` separates arguments.

Pointing, F4 and `moveReference` write only text that reads back as the reference, with its sheets, table and cells, so that a sheet named `Sheet 1 ` is not written.

F2 points at the reference the colors show at the caret.

F4 cycles both ends of a range open at one end.

Tab and Enter pressed right after typing act on the completion list as they do once it shows.

An arrow after a typed sheet prefix, as in `=1+Prices!`, points on that sheet.

In Google Sheets, Alt-ArrowDown and Alt-ArrowUp move the pointer before moving it to another sheet.

In `Excel`, `closedFormula` closes only a lone parenthesis after an operand, F4 in edit mode selects the reference it cycles, and the arrows point after a space that follows any operand.

In `GoogleSheets`, Enter leaves an entry that ends in an operator open, and once F2 points at a reference, new references start from it.

In `googleSheetsKeymap`, Escape closes the argument hint when neither the completion list nor `cancel` takes it.

Mirrored views agree on the whole entry, as on an open pick list or an entry started in edit mode.

In Numbers, a click on a table that shares its name with the formula's own, on another sheet, writes that table.

Deeply nested references, as in `=((((A1))))`, no longer slow the editor down.

### New features

`Numbers` is a dialect that behaves like Apple Numbers, and `numbersKeymap` holds its keys.

In Numbers, `!` typed after a sheet's name writes its table's prefix instead, as `Sheet 2::Table 1::`, and in `Numbers` an accepted function writes its parameters as placeholders, which pointing replaces.

`TableSpec`'s `sheet` names the sheet a Numbers table is on.

In `numbersKeymap`, Cmd-k cycles `$` signs and the next Option-arrow moves that reference, the arrows and Tab move through the completion list, Enter accepts it, and Shift-Tab, Home and End do nothing.

In `GoogleSheets`, a click on the grid with a reference selected commits the entry, as Google Sheets does.

In `Excel`, Alt-ArrowDown opens a pick list, which takes the arrow keys until typing closes it.

`renderBracketMatch` has `bracketMatching` leave an open bracket being typed unmarked.

`formulaContext()` tells the editor where the formula is and what in the workbook it can name.

`Excel`, `GoogleSheets` and `Numbers` are dialects, with local names from `translations`, and `SpreadsheetDialect.define` makes one from its grammar config, `functions`, `referenceStyle`, `translations` and `keymap`.

Given more than once, `pointing()` and `argumentHints()` throw on two different values of an option, except `maxRows` and `maxColumns`, where the smaller wins, and `defaultKeymap`, where false wins.

`commit` and `cancel` may answer with a promise, while the state stays read-only. Editing, ready mode or asking again aborts its signal.

`clickCell` points at a clicked cell or commits on it.

`pointing`'s `filled` option takes Ctrl-arrow to the edge of the host's data, as on the grid.

With `pointing()`, undo takes back one decision: typing as `history()` groups it, a reference with all its moves, F4 pressed again and again on one reference, or an accepted completion. Redo restores the pointer, and undo never leaves the entry.

`getReferences` works in any state with the formula language, without the field `spreadsheet` installs.

`ifOperand` runs a host's completion source only where an operand can go.

`spreadsheetLinter` returns a `LintSource` that marks what the dialect lacks, and calls of functions it doesn't have when its spec lists them.

The package's commands that change the mode announce it to screen readers.

## 0.1.0-alpha.1 (2026-12-06)

### New features

First release.
