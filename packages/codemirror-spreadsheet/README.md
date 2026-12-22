# codemirror-spreadsheet [![NPM version](https://img.shields.io/npm/v/codemirror-spreadsheet.svg)](https://www.npmjs.org/package/codemirror-spreadsheet)

[ [**WEBSITE**](https://codemirror-spreadsheet.brianhung.me) | [**DOCS**](https://codemirror-spreadsheet.brianhung.me/docs/#codemirror-spreadsheet) | [**ISSUES**](https://github.com/BrianHung/codemirror-spreadsheet/issues) | [**CHANGELOG**](https://github.com/BrianHung/codemirror-spreadsheet/blob/main/packages/codemirror-spreadsheet/CHANGELOG.md) ]

This package implements a spreadsheet formula editor for the
[CodeMirror](https://codemirror.net/) code editor, with completion,
parameter hints, colored references, and pointing at cells with the
arrow keys or the mouse, as in Excel, Google Sheets and Apple Numbers.

The [website](https://codemirror-spreadsheet.brianhung.me) has a live demo, examples and the
[documentation](https://codemirror-spreadsheet.brianhung.me/docs/#codemirror-spreadsheet).

This code is released under an
[MIT license](https://github.com/BrianHung/codemirror-spreadsheet/blob/main/packages/codemirror-spreadsheet/LICENSE).

## Usage

```sh
npm install codemirror-spreadsheet codemirror-parameter-hints @codemirror/autocomplete @codemirror/commands @codemirror/language @codemirror/state @codemirror/view
```

```javascript
import {autocompletion} from "@codemirror/autocomplete"
import {defaultKeymap, history, historyKeymap} from "@codemirror/commands"
import {defaultHighlightStyle, syntaxHighlighting} from "@codemirror/language"
import {EditorState} from "@codemirror/state"
import {EditorView, keymap} from "@codemirror/view"
import {signatureHelp} from "codemirror-parameter-hints"
import {closedFormula, Excel, formulaContext, needsFormulaRefresh, pointing, referenceHighlighting,
        spreadsheet, SpreadsheetDialect} from "codemirror-spreadsheet"

const dialect = SpreadsheetDialect.define({
  ...Excel.spec,
  functions: [{name: "SUM", parameters: [{name: "number", repeating: true}]}]
})

let saved = "=SUM(A1:B2)"
const extensions = [
  spreadsheet({dialect}),
  pointing({
    commit(view) {
      saved = closedFormula(view.state)
      return true
    },
    cancel(view) {
      view.setState(EditorState.create({doc: saved, extensions}))
      return true
    }
  }),
  signatureHelp({delay: 0, needsRefresh: needsFormulaRefresh}),
  autocompletion({activateOnTypingDelay: 0, interactionDelay: 0}),
  history(),
  keymap.of([...defaultKeymap, ...historyKeymap]),
  formulaContext({sheet: "Sheet1", sheets: ["Sheet1", "Prices"]}),
  referenceHighlighting(),
  syntaxHighlighting(defaultHighlightStyle)
]

new EditorView({doc: saved, parent: document.body, extensions})
```
