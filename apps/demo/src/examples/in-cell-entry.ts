import { EditorState } from "@codemirror/state";
import { setFormulaModeEffect } from "codemirror-spreadsheet";
import { grid, workbook } from "./grid";
import { bar, barExtensions, cell, cellExtensions } from "./in-cell";

export function showActiveCell() {
  const doc = workbook.cellText(grid.activeCell);
  bar.setState(EditorState.create({ doc, extensions: barExtensions() }));
  cell.setState(EditorState.create({ doc, extensions: cellExtensions() }));
  grid.showSheet(grid.activeCell.sheet);
  grid.focus();
}

export function startEntry(typed?: string, mode: "enter" | "edit" = typed === undefined ? "edit" : "enter") {
  const end = typed?.length ?? cell.state.doc.length;
  cell.dispatch({
    changes: typed === undefined ? [] : { from: 0, to: cell.state.doc.length, insert: typed },
    selection: { anchor: end },
    effects: setFormulaModeEffect.of(mode),
  });
  cell.focus();
}
