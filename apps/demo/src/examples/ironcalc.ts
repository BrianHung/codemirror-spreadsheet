import init, { Model } from "@ironcalc/wasm";
import { SpreadsheetDialect, spreadsheet } from "codemirror-spreadsheet";
import docs from "./functions.json";
import names from "./ironcalc-names.json";

await init();
export const model = new Model("Workbook", "en", "UTC", "en");

const dialect = SpreadsheetDialect.define({ functions: names.map((name) => docs.find((fn) => fn.name === name) ?? { name }) });

export const language = spreadsheet({ dialect });
