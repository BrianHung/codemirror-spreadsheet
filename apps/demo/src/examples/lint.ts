import { linter } from "@codemirror/lint";
import { needsFormulaRefresh, spreadsheetLinter } from "codemirror-spreadsheet";

export const lint = linter(spreadsheetLinter(), { needsRefresh: needsFormulaRefresh });
