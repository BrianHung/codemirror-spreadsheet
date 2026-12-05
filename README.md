# codemirror-spreadsheet

A formula editor for spreadsheets, built on [CodeMirror 6](https://codemirror.net/): highlighting, completion, argument hints, colored references, and choosing cells with the arrow keys or the mouse.

[Documentation and live demo](https://codemirror-spreadsheet.brianhung.me)

## Install

```bash
npm install codemirror-spreadsheet @codemirror/state @codemirror/view @codemirror/language @codemirror/autocomplete @codemirror/commands
```

## Use

```ts
import { EditorView, keymap } from "@codemirror/view";
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { spreadsheet, onReferencesChange } from "codemirror-spreadsheet";

new EditorView({
  parent: document.querySelector("#formula-bar")!,
  doc: "=SUM(A1:B2)",
  extensions: [
    history(),
    keymap.of([...defaultKeymap, ...historyKeymap]),
    EditorView.contentAttributes.of({ "aria-label": "Formula" }),
    spreadsheet({
      functions: [{ name: "SUM", description: "Adds numbers.", parameters: [{ name: "number", repeating: true }] }],
      sheets: ["Sheet1", "Prices"],
      names: [{ name: "TaxRate", refersTo: "Sheet1!$H$1" }],
    }),
    // Outline each range on your grid in its color.
    onReferencesChange((references) => console.log(references)),
  ],
});
```

The `@codemirror/*` packages are peer dependencies: keep one copy of each.

Everything the editor knows comes from you: the functions your engine supports, your sheets, names and tables. Each feature can be turned off, and pointing at cells is off until you pass `pointing`. The [documentation](https://codemirror-spreadsheet.brianhung.me) covers the options, modes, keys and API.

## Packages

| Package | What it is |
| --- | --- |
| [`codemirror-spreadsheet`](packages/codemirror-spreadsheet) | The editor: `spreadsheet()`, a CodeMirror `LanguageSupport`. |
| [`lezer-spreadsheet`](packages/lezer-spreadsheet) | The grammar and parser, usable without CodeMirror. |
| [`apps/demo`](apps/demo) | The documentation site: a formula bar over a grid, with two calculation engines. |

## Develop

```bash
pnpm install && pnpm dev
```

| Command | Does |
| --- | --- |
| `pnpm dev` | Generate the parser and start the site. |
| `pnpm test` | Unit tests of both packages, including the formula corpus. |
| `pnpm e2e` | Browser tests of the site. |
| `pnpm typecheck`, `pnpm check` | Types and lint. |
| `pnpm build` | Build both packages to `dist/`. |

See [CONTRIBUTING.md](CONTRIBUTING.md) for the layout, tests and releasing.

## License

MIT. See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
