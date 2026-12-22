import { HyperFormula } from "hyperformula";
import { type Engine, functionsFromNames, type Workbook } from "./engines";
import docs from "./examples/functions.json";

export function hyperformula({ sheets }: Workbook): Engine {
  const engine = HyperFormula.buildFromSheets(sheets as Record<string, (string | number)[][]>, { licenseKey: "gpl-v3" });
  const at = (row: number, col: number) => ({ sheet: 0, row, col });
  return {
    destroy: () => engine.destroy(),
    functions: functionsFromNames(HyperFormula.getRegisteredFunctionNames("enGB"), docs),
    set: (row, column, input) => void engine.setCellContents(at(row, column), input),
    clear({ startRow, startColumn, endRow, endColumn }) {
      // Only the sheet's used area has contents, so a whole-sheet selection stays cheap.
      const { width, height } = engine.getSheetDimensions(0);
      const rows = Math.min(endRow + 1, height) - startRow,
        columns = Math.min(endColumn + 1, width) - startColumn;
      if (rows > 0 && columns > 0)
        engine.setCellContents(
          at(startRow, startColumn),
          Array.from({ length: rows }, () => Array(columns).fill(null)),
        );
    },
    input(row, column) {
      const input = engine.getCellSerialized(at(row, column));
      return String(input ?? "");
    },
    value(row, column) {
      const value = engine.getCellValue(at(row, column));
      if (value === null) return "";
      if (typeof value === "object") return value.value;
      return String(value);
    },
  };
}
