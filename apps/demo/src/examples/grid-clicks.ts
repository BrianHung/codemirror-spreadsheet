import { clickCell, formulaMode } from "codemirror-spreadsheet";
import { showActiveCell, view } from "./formula-bar";
import { grid } from "./grid";

grid.onCellMouseDown = (event, cell) => {
  const options = { sheet: grid.shownSheet, extend: event.shiftKey, add: event.ctrlKey || event.metaKey };
  if (clickCell(cell, options)(view)) {
    event.preventDefault();
  } else {
    grid.select(cell);
    showActiveCell();
  }
};

grid.onCellMouseEnter = (event, cell) => {
  if (event.buttons === 1) clickCell(cell, { sheet: grid.shownSheet, extend: true })(view);
};

// Keeps the focus in the entry, which goes on pointing on the shown sheet.
grid.onSheetTabMouseDown = (event, sheet) => {
  if (formulaMode(view.state) === "ready") return;
  event.preventDefault();
  grid.showSheet(sheet);
};
