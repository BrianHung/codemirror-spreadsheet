import { EditorView } from "@codemirror/view";
import { clickCell, pointerSheet } from "codemirror-spreadsheet";
import { grid } from "./grid";
import { bar, cell } from "./in-cell";

// In the formula bar's extensions only, with `outlineReferences`: `mirrorFormula` passes it each change made in the cell.
export const followSheets = EditorView.updateListener.of(({ state }) => {
  const sheet = pointerSheet(state) ?? grid.activeCell.sheet;
  grid.showSheet(sheet);
  // `display` or `visibility` would take the focus from the cell.
  cell.dom.style.opacity = sheet === grid.activeCell.sheet ? "" : "0";
});

// Clicks and outline drags go to the formula bar, here and in `moveReference`.
grid.onCellMouseDown = (event, target) => {
  if (clickCell(target, { sheet: grid.shownSheet, extend: event.shiftKey })(bar)) event.preventDefault();
};
