import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { EditorView, keymap } from "@codemirror/view";
import { formulaContext, formulaMode, mirrorFormula, sharedHistory } from "codemirror-spreadsheet";
import { entry } from "./entry";
import { grid, workbook } from "./grid";
import { showActiveCell } from "./in-cell-entry";

const editing = () => [
  formulaContext({ origin: grid.activeCell, sheet: grid.activeCell.sheet, sheets: workbook.sheetNames, activeCells: grid.activeCells }),
  entry(showActiveCell),
];

const hideWhenReady = EditorView.editorAttributes.of((view) => (formulaMode(view.state) === "ready" ? { class: "ready" } : null));

export const barExtensions = () => [history(), keymap.of([...defaultKeymap, ...historyKeymap]), editing()];
export const cellExtensions = () => [sharedHistory(() => bar), keymap.of(defaultKeymap), editing(), hideWhenReady];

export const bar: EditorView = new EditorView({
  parent: document.querySelector("#formula-bar")!,
  extensions: barExtensions(),
  dispatchTransactions: mirrorFormula(() => cell),
});
export const cell: EditorView = new EditorView({
  parent: grid.cellEditor,
  extensions: cellExtensions(),
  dispatchTransactions: mirrorFormula(() => bar),
});
