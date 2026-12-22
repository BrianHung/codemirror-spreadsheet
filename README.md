<div align="center">
  <h1>codemirror-spreadsheet</h1>
  <a href="https://codemirror-spreadsheet.brianhung.me">
    <img alt="A formula bar over a grid. The formula =SUM(B2:C6) points at the range B2:C6, which the grid outlines, and a hint shows SUM's parameters." src=".github/formula-bar.svg" width="100%">
  </a>
  <p>A <a href="https://codemirror.net/">CodeMirror 6</a> formula editor that points, completes and edits like Excel, Google Sheets and Apple Numbers.</p>
  <p><a href="https://codemirror-spreadsheet.brianhung.me">Docs</a> · <a href="https://codemirror-spreadsheet.brianhung.me/examples/">Examples</a></p>
</div>

## Packages

| Package | What it is |
| --- | --- |
| [`codemirror-spreadsheet`](packages/codemirror-spreadsheet#readme) | The editor, with dialects for Excel, Google Sheets and Numbers. |
| [`lezer-spreadsheet`](packages/lezer-spreadsheet#readme) | The grammar and parser, which runs without CodeMirror. |
| [`codemirror-parameter-hints`](https://parameter-hints.brianhung.me) | Parameter hints for any CodeMirror language, from the syntax tree or a language server. |
| [`spreadsheet-formula-check`](packages/spreadsheet-formula-check#readme) | Checks formulas and .xlsx files without evaluating them, from code, the command line or an MCP server. |

## Quick start

```bash
npm install codemirror-spreadsheet codemirror-parameter-hints @codemirror/autocomplete @codemirror/commands @codemirror/view
```

```ts
import { autocompletion } from "@codemirror/autocomplete";
import { history, historyKeymap } from "@codemirror/commands";
import { EditorView, keymap } from "@codemirror/view";
import { signatureHelp } from "codemirror-parameter-hints";
import { closedFormula, Excel, needsFormulaRefresh, pointing, spreadsheet, SpreadsheetDialect } from "codemirror-spreadsheet";

const dialect = SpreadsheetDialect.define({
  ...Excel.spec,
  functions: [{ name: "SUM", parameters: [{ name: "number", repeating: true }] }],
});

new EditorView({
  parent: document.body,
  extensions: [
    spreadsheet({ dialect }),
    pointing({
      commit(view) {
        console.log(closedFormula(view.state));
        return true;
      },
    }),
    signatureHelp({ delay: 0, needsRefresh: needsFormulaRefresh }),
    autocompletion({ activateOnTypingDelay: 0, interactionDelay: 0 }),
    history(),
    keymap.of(historyKeymap),
  ],
});
```

## Develop

```bash
pnpm --filter '!demo' install --frozen-lockfile
pnpm test
```

The packages build and run their tests with public dependencies. The docs site and its browser tests also need access to [the site dependency](CONTRIBUTING.md#commands) on GitHub Packages.

## Contribute

[CONTRIBUTING.md](CONTRIBUTING.md) covers the layout, the commands, the tests and releasing.

## License

The npm packages use the [MIT license](LICENSE). The hosted grids use IronCalc. See [third-party notices](THIRD_PARTY_NOTICES.md).
