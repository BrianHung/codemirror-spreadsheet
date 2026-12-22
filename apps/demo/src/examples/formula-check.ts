import { analyzeFormula, checkFormula } from "spreadsheet-formula-check";
import { german } from "./german";

checkFormula("=SUM(A1:A3", { app: "googleSheets" });
// [{ from: 4, to: 5, kind: "unfinished", message: 'Missing ")"' }]
checkFormula("=XLOOKUPP(A1, B:B, C:C)"); // [{ from: 1, to: 9, kind: "unknownFunction", … }]
checkFormula("=SUMME(1,5;A1)", { dialect: german.spec }); // []

const result = analyzeFormula("=IF(A1>0,SUM(B1:B10),0)");
result.references; // ["A1", "B1:B10"]
result.functionDepth; // 2
