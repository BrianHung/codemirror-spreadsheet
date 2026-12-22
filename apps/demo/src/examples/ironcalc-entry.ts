import { closedFormula, pointing } from "codemirror-spreadsheet";
import { grid } from "./grid";
import { model } from "./ironcalc";

export function entry(showActiveCell: () => void) {
  return pointing({
    commit(view, step) {
      const { row, column } = grid.activeCell;
      model.setUserInput(0, row + 1, column + 1, closedFormula(view.state));
      model.evaluate();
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
