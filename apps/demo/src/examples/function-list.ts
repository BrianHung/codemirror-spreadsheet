import { type FunctionSpec, SpreadsheetDialect } from "codemirror-spreadsheet";

const functions: FunctionSpec[] = [
  {
    name: "SUM",
    description: "Adds numbers and numeric cells.",
    parameters: [{ name: "value", description: "A number or range to add.", repeating: true }],
  },
  {
    name: "IF",
    description: "Chooses between two results using a condition.",
    parameters: [{ name: "logical_test" }, { name: "value_if_true" }, { name: "value_if_false", optional: true }],
  },
  { name: "MYFN", userDefined: true, helpUrl: "https://example.com/myfn", parameters: [{ name: "x" }] },
];

export const dialect = SpreadsheetDialect.define({ functions });
