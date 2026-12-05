# lezer-spreadsheet

A [Lezer](https://lezer.codemirror.net) grammar for spreadsheet formulas, as written in Excel and Google Sheets. For an editor, see [`codemirror-spreadsheet`](https://codemirror-spreadsheet.brianhung.me).

```bash
npm install lezer-spreadsheet
```

```ts
import { googleSheetsDialect, parser, parserFor } from "lezer-spreadsheet";

parser.parse("=SUM(A1:B2)").toString();
// Formula("=",FunctionCall(Function,ArgList("(",RangeReference(Cell,":",Cell),")")))

parserFor(googleSheetsDialect).parse("=SUM(A2:A)");
parserFor({ referenceStyle: "R1C1" }).parse("=R[1]C[-1]");
```

## Dialects

`parserFor` takes any part of a `Dialect`: separators, boolean and error names, which functions return a reference, and whether `A2:A` is an open range. Next to it go two options that do not depend on the locale: `formula`, which text is a formula, and `referenceStyle`, A1 or R1C1. `formula` defaults to `"always"` here, and to `"auto"` in the editor. An option of the wrong kind throws an error that names it.

```ts
import { commaDecimalDialect, excelDialect, parserFor } from "lezer-spreadsheet";

parserFor({ ...excelDialect, ...commaDecimalDialect, formula: "auto" });
```

| Dialect | Accepts |
| --- | --- |
| `defaultDialect` | What Excel and Google Sheets both write. |
| `excelDialect` | Excel's error names. `A2:A` is a cell and a name. An array holds only constants. |
| `googleSheetsDialect` | Sheets' error names. `A2:A` runs to the end of the sheet, and `;` separates arguments too. Excel's reference operators, other workbooks, `[@Sales]` and optional LAMBDA parameters are errors. |
| `commaDecimalDialect` | Only the separators of a comma-decimal locale, to spread over another: `=SUM(1,5; 2)` and `{1\2; 3\4}`. |

## Local names

`localizeDialect(dialect, { SUM: "SOMA", TRUE: "VERDADEIRO" })` is a dialect that reads and writes function, boolean and error names in another language. `translateFormula(text, from, to)` rewrites a formula from one dialect to the other: names, separators and decimal commas.

```ts
import { commaDecimalDialect, excelDialect, localizeDialect, translateFormula } from "lezer-spreadsheet";

const portuguese = localizeDialect({ ...excelDialect, ...commaDecimalDialect }, { SUM: "SOMA" });
translateFormula("=SUM(1.5,A1)", excelDialect, portuguese); // =SOMA(1,5;A1)
```

## Cell names

| Function | Does |
| --- | --- |
| `parseCell("$B$2")` | `{ row: 1, column: 1, rowAbsolute: true, columnAbsolute: true }`, counted from zero, or null. |
| `parseColumn("$B")`, `parseRow("2")` | `{ index: 1, absolute }`, or null. |
| `formatCell`, `formatColumn`, `formatRow` | The inverse of each. |
| `columnIndex("AA")`, `columnLetters(26)` | `26` and `"AA"`. |
| `MAX_ROWS`, `MAX_COLUMNS` | 1,048,576 and 16,384. |

The functions that parse and format take an optional notation, `{ style: "R1C1", origin }`, for R1C1 text relative to a cell.

## Nodes

| Node | Example |
| --- | --- |
| `Number`, `String`, `Boolean`, `Error` | `1.5e3`, `"a""b"`, `TRUE`, `#N/A` |
| `Text` | A cell that is not a formula, with `formula: "auto"` |
| `Cell`, `ColumnRange`, `RowRange`, `Name`, `RefError` | `$A$1`, `A:C`, `1:3`, `TaxRate`, `#REF!` |
| `RangeReference` | `A1:B2`, `A2:A`, `A1.:.B5` |
| `QualifiedReference` with `SheetName`, `SheetRange`, `File` | `Sheet1!A1`, `'My Sheet'!A1`, `'Sheet 1:Sheet 3'!A1`, `'[1]My Sheet'!A1` |
| `DynamicDataExchange` with `File` and `DdeTopic` | `[1]!'topic'` |
| `IntersectionReference`, `UnionReference`, `ParenthesizedReference` | `A1:C3 B:B`, `(A1,B2)`, `(A1)` |
| `FunctionCall` and `RefFunctionCall` with `Function`, `UserFunction` or `RefFunction` and `ArgList` | `SUM(A1, 2)`, `INDEX(A1:C3,1,2):B2` |
| `UnaryExpression`, `PercentExpression`, `BinaryExpression` with `ArithOp`, `ConcatOp`, `CompareOp` | `-A1`, `50%`, `1+2`, `"a"&"b"`, `A1<=B1` |
| `ParenthesizedExpression`, `ArrayConstant` with `ArrayRow`, `ArrayFormula` | `(1+2)`, `{1,2;3,4}`, `{=SUM(A1:A3*10)}` |
| `SpillReference`, `ReservedName` | `A1#`, `SORT(A1:A3)#`, `_xlnm.Print_Area` |
| `StructuredReference` with `TableName`, `SpecialItem`, `ColumnName`, `ColumnNameRange` | `Orders[Sales]`, `Orders[[#Headers],[Q1]:[Q4]]`, `[@[Unit Price]]` |
| `OptionalParameter` | The `[y]` of `LAMBDA(x, [y], x)` |
| `FieldAccess` with `FieldName`, `CallExpression` | `A2.Price`, `A2.[Start date]`, `A2.GetFields("Team")`, `LAMBDA(x, x+1)(2)` |

## Reading trees

- Every operator is left-associative, including `^`, and unary minus binds tighter than `^`: `-2^2` is `(-2)^2`, as in Excel.
- A call to a function that can return a reference (`INDEX`, `OFFSET`, `IF` and the rest of `Dialect.refFunctions`) is a `RefFunctionCall`. Handle both call nodes.
- With `Dialect.builtInFunctions` set, a call to any other name has a `UserFunction` in place of `Function`: a custom function, an add-in function or a typo.
- `(A1)` is a `ParenthesizedReference`; `(A1+1)` is a `ParenthesizedExpression`.
- Arguments are direct children of `ArgList` and may be empty. The number of `Separator` children before a position is the argument index.
- A word is a `Cell` only within the sheet limits (`XFD1048576`), a `Function` only directly before `(`, and a `SheetName` only before `!`.
- The open end of `A2:A` is a `ColumnRange` of one column.
- The leading `=` is optional. A half-typed formula keeps its shape: `=SUM(A1,` is a `FunctionCall` whose `ArgList` ends in an error node.
- `.:.`, `.:` and `:.` between two cells are a `TrimRangeOp`.
- A quoted sheet prefix has the nodes of an unquoted one. Quotes are `'` tokens, so `SheetName` holds the name as written, `''` included; `File` holds its brackets: `[1]`, `C:\dir\[Book.xlsx]`.
- In a `StructuredReference` each bracket and `Separator` is a node of its own. `@` is a `SpecialItem`, and a `ColumnName` keeps its `'` escapes.
- `#REF!A1`, a reference to a deleted sheet, is a `QualifiedReference` whose `SheetName` is `#REF`.
- A very long chain of operators at one level gets error nodes: Lezer stops deep left-leaning trees.

## The paper

The grammar follows Aivaloglou, Hoepelman and Hermans, [*A grammar for spreadsheet formulas evaluated on two large datasets*](https://doi.org/10.1109/SCAM.2015.7335408) (SCAM 2015), with these differences:

- Any call may be an operand of `:`, the intersection operator or a union. Which functions return a reference is the engine's business.
- Added from newer Excel: `@` and `#`, lambdas called as values, fields and dot functions of data types, trim ranges, structured references, and newer error values.
- Added from Google Sheets: arrays of formulas, `{A1:A3; B1:B3}`, and ranges open at one end.
- Reference operators follow Microsoft's order, not Table II: intersection binds tighter than union.
- A file may be named, `[Book.xlsx]`, as well as numbered, `[1]`.
- `#REF!` may stand for the sheet of a reference, as in `#REF!A1`.

## Tests

See [CONTRIBUTING](https://github.com/BrianHung/codemirror-spreadsheet/blob/main/CONTRIBUTING.md).
