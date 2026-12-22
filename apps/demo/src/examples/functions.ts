import { type FunctionSpec, SpreadsheetDialect } from "codemirror-spreadsheet";
import { HyperFormula } from "hyperformula";
import docs from "./functions.json";

export const functions: FunctionSpec[] = HyperFormula.getRegisteredFunctionNames("enGB").map(
  (name) => docs.find((fn) => fn.name === name) ?? { name },
);

export const dialect = SpreadsheetDialect.define({ functions });
