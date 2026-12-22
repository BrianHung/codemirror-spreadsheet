import { type FunctionSpec, SpreadsheetDialect } from "codemirror-spreadsheet";

const vlookup: FunctionSpec = {
  name: "VLOOKUP",
  boost: 10,
  parameters: [
    { name: "search_key" },
    { name: "range" },
    { name: "index" },
    { name: "is_sorted", optional: true, values: ["TRUE", { value: "FALSE", description: "Exact match" }] },
  ],
};

export const lookups = SpreadsheetDialect.define({ functions: [vlookup] });
