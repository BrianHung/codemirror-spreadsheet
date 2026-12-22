import type { FunctionSpec } from "codemirror-spreadsheet";
import type { CellRange } from "codemirror-spreadsheet";
import docs from "./examples/functions.json";
import ironcalcNames from "./examples/ironcalc-names.json";

export interface Engine {
  destroy(): void;
  functions: readonly FunctionSpec[];
  set(row: number, column: number, input: string): void;
  clear(range: CellRange): void;
  input(row: number, column: number): string;
  /** A cell's value, on the first sheet unless another is named. */
  value(row: number, column: number, sheet?: string | null): string;
}

// The names an engine reports, each with the entry of `docs` that matches it, ignoring case.
export function functionsFromNames(names: Iterable<string>, docs: readonly FunctionSpec[]): FunctionSpec[] {
  const documented = new Map(docs.map((fn) => [fn.name.toUpperCase(), fn]));
  const spelling = new Map<string, string>();
  for (const name of names) if (!spelling.has(name.toUpperCase())) spelling.set(name.toUpperCase(), name);
  return Array.from(spelling, ([key, name]) => ({ name, ...documented.get(key) }));
}

export type Seed = readonly (readonly (string | number)[])[];

export interface Workbook {
  sheets: Readonly<Record<string, Seed>>;
  names?: Readonly<Record<string, string>>;
  commaDecimal?: boolean;
}

let loadingIroncalc: Promise<typeof import("@ironcalc/wasm")> | null = null;

function loadIroncalc() {
  // wasm-bindgen caches the initialized instance, but concurrent calls can still create two.
  return (
    loadingIroncalc ||
    (loadingIroncalc = import("@ironcalc/wasm")
      .then(async (wasm) => {
        await wasm.default();
        return wasm;
      })
      .catch((error) => {
        loadingIroncalc = null;
        throw error;
      }))
  );
}

export async function ironcalc({ sheets, names = {}, commaDecimal = false }: Workbook): Promise<Engine> {
  const wasm = await loadIroncalc();
  // IronCalc's German locale writes `1,5` and separates arguments with `;`; function names stay English.
  const model = new wasm.Model("Workbook", commaDecimal ? "de" : "en", "UTC", "en");
  const ids = new Map(Object.keys(sheets).map((name, id) => [name, id]));
  // IronCalc rewrites formulas and doesn't understand every dialect. Keep the text the user entered.
  const inputs = new Map<number, Map<number, string>>();
  function write(sheet: number, row: number, column: number, input: string) {
    model.setUserInput(sheet, row + 1, column + 1, input);
    if (sheet !== 0) return;
    let cells = inputs.get(row);
    if (input) {
      if (!cells) inputs.set(row, (cells = new Map()));
      cells.set(column, input);
    } else cells?.delete(column);
  }
  Object.entries(sheets).forEach(([name, seed], id) => {
    if (id > 0) model.newSheet();
    model.renameSheet(id, name);
    seed.forEach((cells, row) => cells.forEach((input, column) => write(id, row, column, String(input))));
  });
  for (const [name, formula] of Object.entries(names)) model.newDefinedName(name, null, formula.replace(/^=/, ""));
  model.evaluate();
  const sheet = (name?: string | null) => (name && ids.get(name)) || 0;
  return {
    destroy: () => model.free(),
    functions: functionsFromNames(ironcalcNames, docs),
    set(row, column, input) {
      write(0, row, column, input);
      model.evaluate();
    },
    clear({ startRow, startColumn, endRow, endColumn }) {
      // A selection may cover the entire sheet.
      for (const [row, cells] of inputs) {
        if (row < startRow || row > endRow) continue;
        for (const column of cells.keys()) {
          if (column < startColumn || column > endColumn) continue;
          model.rangeClearContents(0, row + 1, column + 1, row + 1, column + 1);
          cells.delete(column);
        }
        if (!cells.size) inputs.delete(row);
      }
      model.evaluate();
    },
    input: (row, column) => inputs.get(row)?.get(column) ?? "",
    value: (row, column, name) => model.getFormattedCellValue(sheet(name), row + 1, column + 1),
  };
}
