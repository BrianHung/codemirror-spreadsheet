import { closedFormula, pointing } from "codemirror-spreadsheet";
import { grid } from "./grid";
import { engine, sheet } from "./hyperformula";

export function entry(showActiveCell: () => void) {
  return pointing({
    filled: (_state, { row, column }) => engine.getCellValue({ sheet, row, col: column }) !== null,
    commit(view, step) {
      const { row, column } = grid.activeCell;
      engine.setCellContents({ sheet, row, col: column }, closedFormula(view.state));
      grid.select(step.to ?? { row: row + step.rows, column: column + step.columns });
      showActiveCell();
      return true;
    },
    navigate(_view, step) {
      grid.moveActiveCell(step);
      showActiveCell();
      return true;
    },
    cancel() {
      showActiveCell();
      return true;
    },
  });
}
