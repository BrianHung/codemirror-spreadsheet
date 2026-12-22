import { SpreadsheetDialect, spreadsheet } from "codemirror-spreadsheet";
import { HyperFormula } from "hyperformula";
import docs from "./functions.json";

export const engine = HyperFormula.buildFromArray([], { licenseKey: "gpl-v3" });
export const sheet = 0;

const names = HyperFormula.getRegisteredFunctionNames("enGB");
const dialect = SpreadsheetDialect.define({ functions: names.map((name) => docs.find((fn) => fn.name === name) ?? { name }) });

export const language = spreadsheet({ dialect });
