# spreadsheet-formula-check [![NPM version](https://img.shields.io/npm/v/spreadsheet-formula-check.svg)](https://www.npmjs.org/package/spreadsheet-formula-check)

[ [**WEBSITE**](https://codemirror-spreadsheet.brianhung.me) | [**DOCS**](https://codemirror-spreadsheet.brianhung.me/docs/#spreadsheet-formula-check) | [**ISSUES**](https://github.com/BrianHung/codemirror-spreadsheet/issues) | [**CHANGELOG**](https://github.com/BrianHung/codemirror-spreadsheet/blob/main/packages/spreadsheet-formula-check/CHANGELOG.md) ]

This package checks Excel, Google Sheets and Apple Numbers formulas
without evaluating them. It finds syntax errors, unfinished formulas,
syntax the target app lacks, and functions it doesn't have. A language
model that edits spreadsheets can use it to check its formulas from
code, the command line or an MCP server.

This code is released under an
[MIT license](https://github.com/BrianHung/codemirror-spreadsheet/blob/main/packages/spreadsheet-formula-check/LICENSE).

## Usage

```javascript
import {checkFormula} from "spreadsheet-formula-check"

checkFormula("=SUM(A1:A3", {app: "googleSheets"})
// [{from: 4, to: 5, kind: "unfinished", message: 'Missing ")"'}]
```

To see what a formula uses, call `analyzeFormula` with the same options.
It includes the problems, so there is no need to call both functions.

```javascript
import {analyzeFormula} from "spreadsheet-formula-check"

analyzeFormula("=IF(A1>0,SUM(B1:B10),0)")
// {functions: ["IF", "SUM"], references: ["A1", "B1:B10"],
//  constants: ["0", "0"], functionDepth: 2, problems: []}
```

The lists keep repeated occurrences. In `=INDIRECT("A1")`, `"A1"` is a
string literal. The cell the formula reads depends on evaluation.

To check in your editor's dialect, with its functions and translations, pass its spec, such as a
`SpreadsheetDialect`'s `spec`:

```javascript
import {commaDecimalSeparators} from "lezer-spreadsheet"

const german = {...commaDecimalSeparators, translations: {SUM: "SUMME"}}
checkFormula("=SUMME(1,5;A1)", {dialect: german})
// []
```

`checkWorkbook` checks every formula in an .xlsx file:

```javascript
import {readFileSync} from "node:fs"
import {checkWorkbook} from "spreadsheet-formula-check"

for (let {sheet, cell, problems} of checkWorkbook(readFileSync("book.xlsx")))
  console.log(`${sheet}!${cell}: ${problems.map(p => p.message).join(", ")}`)
```

From the command line:

```sh
npx spreadsheet-formula-check book.xlsx
npx spreadsheet-formula-check --json --formula "=SUM(A1:" --app numbers
npx spreadsheet-formula-check --analyze --json --formula "=IF(A1>0,SUM(B1:B10),0)"
```

With `--formula`, add `--analyze` to list calls, references, constants and
function depth. With `--json`, this prints the result of `analyzeFormula`
instead of the list of problems.

The command places carets by display width. In JSON and in the API, `from` and `to` are
zero-based UTF-16 offsets, suitable for `formula.slice(from, to)`.

The exit status is 0 for no problems, 1 for problems and 2 for invalid arguments or unreadable input.

The MCP server provides `check_formula`, `analyze_formula` and `check_workbook`.
The first two take a `formula` string and optional `app` and `decimalSeparator`
(`"."` or `","`). The last takes a file `path` and optional `app`.

Add the server to Claude Code's `.mcp.json` or Claude Desktop's `claude_desktop_config.json`.

```json
{
  "mcpServers": {
    "formula-check": {
      "command": "npx",
      "args": ["-y", "spreadsheet-formula-check", "--mcp"]
    }
  }
}
```
