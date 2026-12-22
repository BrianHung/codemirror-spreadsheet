import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { EditorState } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { currentPointer, formulaContext, formulaReferences, pointerSheet, referenceColor } from "codemirror-spreadsheet";
import { entry } from "./entry";
import { grid, workbook } from "./grid";

const followSheets = EditorView.updateListener.of(({ state, startState }) => {
  const sheet = pointerSheet(state);
  if (sheet !== pointerSheet(startState)) grid.showSheet(sheet ?? grid.activeCell.sheet);
});

// References to another workbook, or to a name whose cells aren't known, get no outline.
const outlineReferences = EditorView.updateListener.of(({ state }) => {
  const pointed = currentPointer(state)?.from;
  const outlines = formulaReferences(state).flatMap(({ from, file, sheet, range, colorIndex }) =>
    range && !file
      ? [{ from, sheet: sheet ?? grid.activeCell.sheet, range, color: referenceColor(state, colorIndex), dashed: from === pointed }]
      : [],
  );
  grid.showOutlines(outlines);
});

const extensions = () => [
  history(),
  keymap.of([...defaultKeymap, ...historyKeymap]),
  formulaContext({ origin: grid.activeCell, sheet: grid.activeCell.sheet, sheets: workbook.sheetNames, activeCells: grid.activeCells }),
  entry(showActiveCell),
  followSheets,
  outlineReferences,
];

export const view = new EditorView({ parent: document.querySelector("#formula-bar")!, extensions: extensions() });

export function showActiveCell() {
  view.setState(EditorState.create({ doc: workbook.cellText(grid.activeCell), extensions: extensions() }));
  grid.showSheet(grid.activeCell.sheet);
  grid.focus();
}
