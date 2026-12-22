# lezer-spreadsheet [![NPM version](https://img.shields.io/npm/v/lezer-spreadsheet.svg)](https://www.npmjs.org/package/lezer-spreadsheet)

[ [**WEBSITE**](https://codemirror-spreadsheet.brianhung.me) | [**DOCS**](https://codemirror-spreadsheet.brianhung.me/docs/#lezer-spreadsheet) | [**ISSUES**](https://github.com/BrianHung/codemirror-spreadsheet/issues) | [**CHANGELOG**](https://github.com/BrianHung/codemirror-spreadsheet/blob/main/packages/lezer-spreadsheet/CHANGELOG.md) ]

This is a grammar for spreadsheet formulas as Excel, Google Sheets and
Apple Numbers write them, for the [lezer](https://lezer.codemirror.net/)
parser system.

This code is released under an
[MIT license](https://github.com/BrianHung/codemirror-spreadsheet/blob/main/packages/lezer-spreadsheet/LICENSE).

## Usage

```javascript
import {googleSheetsDialect, parser, parserConfig} from "lezer-spreadsheet"

const tree = parser.configure(parserConfig(googleSheetsDialect)).parse("=SUM(A2:A)")
```
