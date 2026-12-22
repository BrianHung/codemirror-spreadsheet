# Formula fixtures

Run `pnpm --filter lezer-spreadsheet corpus` to check the Excel grammar against
the two compressed lists. Each contains one formula per line, sorted and
deduplicated within that dataset. The test checks the rejected formulas by
digest. The editor's fuzz tests also sample both lists.

| List | Distinct formulas | Rejected |
| --- | ---: | ---: |
| `enron.txt.gz` | 185,694 | 12 |
| `euses.txt.gz` | 52,957 | 1 |

There are 234,881 distinct formulas across both lists. The parser accepted
234,868. Use synthetic examples in bug reports.

## Comparison with XLParser

The full [source lists](https://github.com/spreadsheetlab/XLParser/tree/8b7d1c684b379b3da5991e509e862cbb9863cec9/src/XLParser.Tests/data)
include repeats. We read both `formulas.txt` files as in
[DatasetTests.cs](https://github.com/spreadsheetlab/XLParser/blob/8b7d1c684b379b3da5991e509e862cbb9863cec9/src/XLParser.Tests/DatasetTests.cs),
skipping blank lines and decoding quoted lines. We kept known failures.

| Dataset | Entries | Accepted by lezer-spreadsheet | Accepted by XLParser 1.7.5 |
| --- | ---: | ---: | ---: |
| Enron | 946,320 | 946,308 | 946,292 |
| EUSES | 89,295 | 89,294 | 89,294 |
| Total | 1,035,615 | 1,035,602 | 1,035,586 |

We counted an Excel `Formula` tree without error nodes or dialect violations
as accepted. For XLParser we counted successful calls to
`ExcelFormulaParser.Parse`. Both rejected 13 entries. Lezer accepted
every entry XLParser accepted, plus 16 Enron entries.

## The eight distinct differences

- Seven formulas (15 entries) contain `#REF` without the final `!`. Lezer
  keeps an error literal together while the user types. The editor's
  `lintFormula` reports the entire incomplete token as a syntax error.
  XLParser rejects it during parsing.
- One entry, `+Ë‰`, contains a per-mille sign in a name. Lezer reads it
  as part of the name. XLParser's name rule excludes that character.

We entered all eight in Excel for the web. It flagged all seven incomplete
error literals as formula errors and calculated `=+Ë‰` as `#NAME?`.
The control `=+#REF!` calculated as `#REF!`.

Of the 1,035,615 entries, 1,035,587 passed Excel-mode `lintFormula` without
diagnostics. These counts measure syntax and linting. They do not establish
equivalent trees or calculation results.
