import { expect, it } from "vitest";
import { commaDecimalDialect, excelDialect, localizeDialect, translateFormula } from "../src";

const english = excelDialect;
const portuguese = localizeDialect(
  { ...excelDialect, ...commaDecimalDialect },
  { SUM: "SOMA", IF: "SE", TRUE: "VERDADEIRO", FALSE: "FALSO", "#N/A": "#N/D", "#Headers": "#Cabeçalhos" },
);

it("translates a formula into another locale and back, leaving text and references alone", () => {
  const stored = '=IF(TRUE,SUM(1.5,{1,2;3,4},Sheet1!A1:B2),"a,b")&Total&#N/A';
  const shown = '=SE(VERDADEIRO;SOMA(1,5;{1\\2;3\\4};Sheet1!A1:B2);"a,b")&Total&#N/D';
  expect(translateFormula(stored, english, portuguese)).toBe(shown);
  expect(translateFormula(shown, portuguese, english)).toBe(stored);
  expect(translateFormula("=(A1,B2) + sum(2.5)", english, portuguese)).toBe("=(A1;B2) + SOMA(2,5)");
  expect(translateFormula("=_xlfn._xlws.SUM(2.5)", english, portuguese)).toBe("=_xlfn._xlws.SOMA(2,5)");
  expect(translateFormula("TRUE, 1.5 per unit", english, portuguese)).toBe("TRUE, 1.5 per unit");
  expect(() => localizeDialect(excelDialect, { SUM: "X", PRODUCT: "x" })).toThrow('not "x" twice');
  const table = "=SUM(Orders[[#Headers],[Sales]],T[[a'],b]])";
  const localTable = "=SOMA(Orders[[#Cabeçalhos];[Sales]];T[[a'],b]])";
  expect(translateFormula(table, english, portuguese)).toBe(localTable);
  expect(translateFormula(localTable, portuguese, english)).toBe(table);
});
