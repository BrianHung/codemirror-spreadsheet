import { SpreadsheetDialect, translateFormula } from "codemirror-spreadsheet";
import ptPT from "hyperformula/i18n/languages/ptPT";
import { commaDecimalSeparators } from "lezer-spreadsheet";
import { functions } from "./functions";

const portuguese = SpreadsheetDialect.define({
  ...commaDecimalSeparators,
  translations: { ...ptPT.functions, TRUE: "VERDADEIRO", FALSE: "FALSO", "#N/A": "#N/D", "#VALUE!": "#VALOR!" },
  functions,
});

const shown = translateFormula("=SUM(1.5,A1)", portuguese.config); // =SOMA(1,5;A1)
translateFormula(shown, portuguese.config, { toEnglish: true }); // =SUM(1.5,A1)
