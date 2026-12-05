import { type FunctionSpec, functionsFromNames } from "codemirror-spreadsheet";
import docs from "./demo.json";
import ironcalcNames from "./examples/ironcalc-names.json";

export interface Engine {
  functions: readonly FunctionSpec[];
  set(row: number, column: number, input: string): void;
  input(row: number, column: number): string;
  value(row: number, column: number): string;
}

export type Seed = readonly (readonly (string | number)[])[];

export interface Workbook {
  sheets: Readonly<Record<string, Seed>>;
  names?: Readonly<Record<string, string>>;
  commaDecimal?: boolean;
}

export async function hyperformula({ sheets, names = {}, commaDecimal = false }: Workbook): Promise<Engine> {
  const { HyperFormula } = await import("hyperformula");
  const separators = commaDecimal ? { decimalSeparator: "," as const, functionArgSeparator: ";", thousandSeparator: "" as const } : {};
  const engine = HyperFormula.buildFromSheets(sheets as Record<string, (string | number)[][]>, { licenseKey: "gpl-v3", ...separators });
  for (const [name, formula] of Object.entries(names)) engine.addNamedExpression(name, formula);
  const at = (row: number, col: number) => ({ sheet: 0, row, col });
  const written = (n: number) => (commaDecimal ? String(n).replace(".", ",") : String(n));
  return {
    functions: functionsFromNames(HyperFormula.getRegisteredFunctionNames("enGB"), docs),
    set: (row, column, input) => void engine.setCellContents(at(row, column), input),
    input(row, column) {
      const input = engine.getCellSerialized(at(row, column));
      return typeof input === "number" ? written(input) : String(input ?? "");
    },
    value(row, column) {
      const value = engine.getCellValue(at(row, column));
      if (value === null) return "";
      if (typeof value === "object") return value.value;
      return typeof value === "number" ? written(Number(value.toPrecision(12))) : String(value);
    },
  };
}

export async function ironcalc({ sheets }: Workbook): Promise<Engine> {
  const wasm = await import("@ironcalc/wasm");
  await wasm.default();
  const model = new wasm.Model("Workbook", "en", "UTC", "en");
  Object.values(sheets)[0]?.forEach((cells, row) =>
    cells.forEach((input, column) => model.setUserInput(0, row + 1, column + 1, String(input))),
  );
  model.evaluate();
  return {
    functions: functionsFromNames(ironcalcNames, docs),
    set(row, column, input) {
      model.setUserInput(0, row + 1, column + 1, input);
      model.evaluate();
    },
    input: (row, column) => model.getCellContent(0, row + 1, column + 1),
    value: (row, column) => model.getFormattedCellValue(0, row + 1, column + 1),
  };
}
