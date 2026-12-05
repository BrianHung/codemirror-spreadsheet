import { expect, it } from "vitest";
import { parser, parserFor } from "../src/index";

type Token = { name: string; from: number; to: number };

function tokens(text: string, p = parser): Token[] {
  const out: Token[] = [];
  p.parse(text).iterate({
    enter(node) {
      if (node.node.firstChild || node.type.isTop || node.to === node.from) return;
      out.push({ name: node.type.isError ? "⚠" : node.name, from: node.from, to: node.to });
    },
  });
  return out;
}

const formulas = [
  "=SUM(A1:B2, 3)*2",
  '=IF(A1>0, "yes", "no")',
  "='Q1 Sales'!A1:B2+Prices!C3",
  "=[1]Sheet1!A1+[Book.xlsx]Sheet1!B2",
  "=Orders[Sales]+Orders[[#Totals],[Cost]]+[@Units]",
  "=Orders[[#Headers],[#Data],[Q1]:[Q4]]+T[@[Unit Price]]",
  "='[1]Sheet 1:Sheet 3'!A1",
  "=A1:B2 B1:C3",
  "=SUM((A1,B2),C3)",
  '={1,2;3,"a"}',
  "{=SUM(A1:A3*10)}",
  "=-A1%+2^3",
  "=A1#+@B2",
  "=LAMBDA(x,[y],x+1)(2)",
  '=A2.Price+A2.[Start date].GetFields("a")',
  "=TaxRate*Sales+_xlnm.Print_Area",
  "=#REF!+#N/A+#DIV/0!",
  "=1.5e-3+.5+1E5",
  "=$A$1+A$1+$A1",
  "=A:A+1:2+$B:$C",
  "=INDEX(A1:C3,1,2):B2",
  '=IFERROR(VLOOKUP(A1,Prices!A:B,2,FALSE),"")',
  "=A1<>B1",
  '="a"&"b""c"',
  "=SUM(A1,,B2)",
  "='It''s'!A1",
  "=Sheet1!MYUDF(1)",
  "=SUM(A1:INDEX(B:B,5))",
  "=(A1+B1)*(C1-D1)",
  "=(A1:B2 C1:D2)",
  "= A1 + B2 ",
];

it("every prefix of a formula is free of error tokens and keeps the names of its finished tokens", () => {
  for (const formula of formulas) {
    const whole = tokens(formula);
    for (let end = 1; end < formula.length; end++) {
      const prefix = formula.slice(0, end);
      const got = tokens(prefix);
      expect(
        got.filter((t) => t.name === "⚠").map((t) => prefix.slice(t.from, t.to)),
        prefix,
      ).toEqual([]);
      for (const want of whole.filter((t) => t.to < end)) {
        const have = got.find((t) => t.from === want.from && t.to === want.to);
        expect(have?.name, `${formula.slice(want.from, want.to)} in ${prefix}`).toBe(want.name);
      }
    }
  }
});

it("what cannot be known until more is typed: a sheet range, and a half-typed exponent, decimal, file prefix or R1C1 offset", () => {
  const names = (text: string, p = parser) =>
    tokens(text, p)
      .map((t) => t.name)
      .join(" ");
  expect(names("=Sheet1:Sheet3")).toBe("= Name : Name");
  expect(names("=Sheet1:Sheet3!A1")).toBe("= SheetName : SheetName ! Cell");
  expect(names("=1.5e-")).toBe("= Number");
  expect(names("=.")).toBe("= Number");
  expect(names("=[1]She")).toBe("= File SheetName");
  expect(names("=SUM(R[-1]C:RC[-", parserFor({ referenceStyle: "R1C1" }))).toBe("= Function ( Cell : Cell");
});
