import { autocompletion } from "@codemirror/autocomplete";
import { signatureHelp } from "codemirror-parameter-hints";
import { closedFormula, needsFormulaRefresh, pointing, referenceHighlighting, setFormulaModeEffect } from "codemirror-spreadsheet";
import { currentDialect, dialectLanguage } from "./dialect";
import { grid, workbook } from "./grid";

export function entry(showActiveCell: () => void) {
  return [
    dialectLanguage(),
    pointing({
      maxRows: (_state, sheet) => workbook.rowCount(sheet ?? grid.activeCell.sheet),
      maxColumns: (_state, sheet) => workbook.columnCount(sheet ?? grid.activeCell.sheet),
      commit(view, step) {
        workbook.setCell(grid.activeCell, closedFormula(view.state));
        if (step.to) grid.select(step.to);
        else grid.moveActiveCell(step);
        showActiveCell();
        return true;
      },
      navigate(view, step) {
        if (step.key === "Enter" && currentDialect().spec.editing === "googleSheets") {
          view.dispatch({ effects: setFormulaModeEffect.of("edit") });
          view.focus();
          return true;
        }
        grid.moveActiveCell(step);
        showActiveCell();
        return true;
      },
      cancel() {
        showActiveCell();
        return true;
      },
    }),
    signatureHelp({ above: false, delay: 0, needsRefresh: needsFormulaRefresh }),
    autocompletion({
      icons: false,
      activateOnTypingDelay: 0,
      interactionDelay: 0,
      activateOnCompletion: (completion) => completion.type === "class",
    }),
    referenceHighlighting(),
  ];
}
