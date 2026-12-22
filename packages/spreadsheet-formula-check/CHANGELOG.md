## 1.0.0-alpha.2 (2026-12-23)

### Breaking changes

Requires lezer-spreadsheet and codemirror-spreadsheet 1.0.0-alpha.2.

### Bug fixes

`checkFormula` reports R1C1 rows and columns with a malformed offset, such as `SUM(C[abc])`.

## 1.0.0-alpha.1 (2026-12-21)

### New features

`analyzeFormula` lists function calls, explicit references, constants, nesting depth and diagnostics in one parse. The command line offers `--analyze` with `--formula`, and the MCP server provides `analyze_formula`.

### Bug fixes

`format: "xlsx"` reads A1 references whatever the dialect's `referenceStyle`, as .xlsx files store them.

With `format: "typed"`, text that doesn't start like a formula is plain text, as in a cell.

`lintFormula` and `FormulaProblem` now come from codemirror-spreadsheet, which this package depends on.

## 0.2.0 (2026-12-15)

### Breaking changes

The `"unknown-function"` problem kind is now `"unknownFunction"`, in the CLI and MCP tools too.

The `locale` option is gone. Pass `dialect: commaDecimalSeparators` instead. The command line's `--locale` and the MCP tool's `locale` are now `--decimal-separator` and `decimalSeparator`, `.` or `,`.

`stored: true` is now `format: "xlsx"`.

`Problem` is its own type, whose message is filled in and names the app for an `"unsupported"` problem.

With `format: "xlsx"`, a dialect's `translations` and separators are ignored, as the file writes formulas in English.

### Bug fixes

A dialect field given as undefined takes the app's value.

A dialect object that changes after a check is read again.

A dialect whose `functions` are all `userDefined` keeps the app's functions, rather than making every other call unknown.

A dialect is read as `SpreadsheetDialect.define` reads it: a `builtInFunctions` of null, as `GoogleSheets.spec` has, takes the dialect's `functions`, or else the app's.

## 0.1.4 (2026-12-15)

### Documentation

The README's dialect example defines its dialect.

## 0.1.3 (2026-12-15)

### Documentation

With a `dialect`, pass `app` too, since a spec doesn't name its app.

## 0.1.2 (2026-12-15)

### New features

`checkFormula` takes a `dialect` option, such as the spec of the editor's dialect, so that its functions, translations and separators apply.

## 0.1.1 (2026-12-15)

### Bug fixes

The Numbers function list no longer contains an empty name.

## 0.1.0 (2026-12-14)

### Bug fixes

Valid long chains of range operators no longer produce syntax errors.

The command places carets by display width and no longer prints “No problems” when it cannot read a file.

An invalid JSON-RPC request no longer stops the MCP server.

## 0.1.0-alpha.1 (2026-12-13)

### Bug fixes

Lint reports numbers such as `1.5.2`, error values the app doesn't have, and malformed R1C1 cells.

`checkWorkbook` reads attributes in single quotes, and skips a sheet without a name or file and a character reference beyond Unicode instead of throwing.

The command line reports a file it can't read and goes on with the rest, exiting with 2. The MCP tools refuse a call without its `formula` or `path`.

### New features

The `WorkbookOptions` type names `checkWorkbook`'s options.

## 0.1.0-alpha.0 (2026-12-13)

### New features

First release: `checkFormula`, `checkWorkbook`, a command line and an MCP server.
