## 1.0.0-alpha.2 (2026-12-23)

### Breaking changes

`parseReference`, `ParsedReference`, `CellRange`, `dialectLacks` and `translateName` moved to codemirror-spreadsheet.

`configuredParser`, `referenceParts`, `referencePrefix`, `noPrefix`, `sameName`, `cellNodes`, `lineRanges` and `deletedSheet` are no longer exported.

`r1c1Cell` is no longer exported.

`foldName`, `translator`, `Translator`, `spellings`, `specialItems`, `newFunctionPrefix` and `englishLocale` are left out of the docs, as helpers for the sibling packages, along with the newly exported `writtenAlone`, `r1c1Shaped` and `englishName`.

## 1.0.0-alpha.1 (2026-12-21)

### Breaking changes

`lintFormula`, `FormulaProblem` and `translateFormula` moved to codemirror-spreadsheet. This package exports the parser, the dialects and the reference notation, with no CodeMirror dependency.

`configCache` is gone. A parser is kept for each config object, so pass a new object to change a config.

### Bug fixes

`resolveDialect` and `parserConfig` throw a `RangeError` that names the field for a `maxRows` or `maxColumns` that isn't a positive whole number or `Infinity`.

References read any number of column letters and row digits, up to the sheet's `maxColumns` and `maxRows`, so that what `formatEnd` writes for a larger sheet reads back.

## 0.2.0 (2026-12-15)

### Breaking changes

`FormulaProblem` carries a `phrase`, with `$` where its `argument` goes, instead of a filled-in `message`, so that an editor can translate it.

The `"unknown-function"` problem kind is now `"unknownFunction"`.

`CellCorner` is gone. `parseCell` returns a row and column `AxisPosition`, as a `ReferenceEnd` holds them, and `formatEnd`, which writes any `ReferenceEnd`, replaces `formatCell`, `formatColumn` and `formatRow`.

`commaDecimalDialect` is renamed to `commaDecimalSeparators`.

`localizeDialect` is gone. A dialect's name lists stay in English and its `translations` apply as it is read and written. `parserConfig` throws a `RangeError` for translations that read alike.

`newFunctionPrefix` is no longer exported. `translateName` takes `{toEnglish}` as an options object, and with it drops the prefix.

`Dialect.tableReferences` is now `tablePrefixes`, in `ReferenceNotation` too. `referenceOperators` no longer covers ranges of sheets, `A1.Price` or `{=...}`, which have their own `sheetRanges`, `fieldAccess` and `arrayFormulas`, and `tableShorthand` no longer covers `LAMBDA`'s `[y]`, which has `optionalParameters`.

`parseEnd`, which reads a cell or a whole column or row, replaces `parseCell`, `parseColumn` and `parseRow`.

`referenceParts`, `referencePrefix`, `ReferenceParts`, `foldName` and `specialItems` are left out of the docs, as codemirror-spreadsheet's helpers.

`dialectLacks` takes the node first, then the config.

`ParsedReference` lists its own fields. `ReferenceCells` is no longer exported, and `ReferencePrefix` is left out of the docs.

### Bug fixes

A dialect field given as undefined takes the default in `lintFormula`, as it does in `parserConfig`.

`functions` that are all `userDefined` no longer leave `builtInFunctions` empty, which made every other call unknown.

`formatEnd` and `columnLetters` throw a `RangeError` for an index that isn't a whole number from zero, instead of writing `A2.5`.

### New features

`resolveDialect` fills in a config's missing fields from a base dialect. A `FormulaConfig` may list `functions`, from which `builtInFunctions` default, and whose calls are never unknown.

## 0.1.2 (2026-12-15)

### Bug fixes

`lintFormula` reports calls of reference functions, such as `XLOOKUP`, and of `LAMBDA` when the dialect's `builtInFunctions` don't list them.

## 0.1.1 (2026-12-15)

### New features

`newFunctionPrefix` is exported, for code that reads the prefix of newer functions' names.

### Bug fixes

The tokenizer reads each name once.

## 0.1.0 (2026-12-14)

### Bug fixes

When a configuration object is reused, `parseReference` and `translateFormula` now pick up changes to its notation and dialect options.

Long chains of range operators parse and translate without spurious syntax errors. To bound nesting, the outer `RangeReference` in a long chain can have more than two operands.

`lintFormula` recognizes local functions only where their `LET` or `LAMBDA` bindings are in scope.

### Parser

Build the token readers for each dialect when configuring the parser.

## 0.1.0-alpha.3 (2026-12-13)

### Bug fixes

`lintFormula` reports numbers such as `1.5.2`, error values the dialect doesn't have, such as `#FOO!`, and R1C1 cells with other than a number in their brackets.

## 0.1.0-alpha.2 (2026-12-13)

### Breaking changes

`ParserConfig` is now called `FormulaConfig`, and `parser.configure(parserConfig(config))` replaces `parserFor`.

The `top` option replaces `formula`, whose function form is gone, with `CellContent`, the default, reading what a cell holds and `Formula` a formula with or without its `=`.

`MAX_ROWS` and `MAX_COLUMNS` give way to a dialect's `maxRows` and `maxColumns`.

`Dialect` has no `repeatedPercent` or `symbolNames`, and a new required `tableReferences`.

`ReferenceNotation`'s `style`, `rows` and `columns` are now `referenceStyle`, `maxRows` and `maxColumns`.

`columnIndex` is no longer exported.

A started token, as `#FOO` or `12abc`, parses whole, and syntax a dialect lacks, as `A1#` in Google Sheets, parses for a linter to flag.

Ranges of whole columns or rows are `ColumnRange` and `RowRange` nodes, an array has no `ArrayRow` nodes, and `IntersectionReference` holds every reference it intersects.

A run of binary operators of one precedence, as in `1+2-3`, is one `BinaryExpression`.

`translateFormula` throws a `RangeError` for a formula that the target dialect would read as another or lacks syntax for, and takes each config's `origin`.

Optional fields no longer take an explicit `undefined` under `exactOptionalPropertyTypes`.

### Bug fixes

Reparsing a formula without syntax errors after an edit gives the tree a fresh parse gives.

What a token reads no longer depends on how long the formula is.

Long formulas no longer overflow the stack, and a sum of hundreds of cells no longer parses with errors.

`#N/A/2` divides `#N/A` by 2, since an error value ends at a `/` where the text before it is one of the dialect's.

`A:[1]Sheet1!B` is a range of columns, as `A:'[1]Sheet1'!B` is.

Names with `İ`, as Turkish `İNDİS`, match however `i` is typed.

### New features

`numbersDialect` reads Apple Numbers' formulas, whose references may name a table and its sheet, as `Sheet 1::Table 1::B2` does.

In `numbersDialect` a column's letters alone are the whole column, as `B` in `SUM(B)`, unless they are a function's name, as `IF`.

`translateFormula` writes a whole column or row alone where the target does, as `B:B` is `B` in Numbers and `R2` in R1C1.

`translateFormula` rewrites cells, columns and rows between A1 and R1C1.

A reference on a deleted sheet, as `#REF!A1` or `[Book]#REF!A1`, is a `QualifiedReference` whose prefix ends in a `RefError`.

`parseReference` reads a reference in a dialect, and `referenceParts` and `referencePrefix` read a tree's reference nodes and the cells they cover.

`dialectLacks` tells whether a node is one the dialect lacks, for a linter.

`lintFormula` lists a formula's syntax errors, unfinished parts, syntax the dialect lacks and calls of functions it doesn't have.

`translateName` and `specialItems` give the names the grammar reads.

`foldName` upper-cases a name as the parser compares names.

## 0.1.0-alpha.1 (2026-12-06)

### New features

First release.
