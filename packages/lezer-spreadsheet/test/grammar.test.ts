import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Tree, TreeFragment } from "@lezer/common";
import { fileTests } from "@lezer/generator/test";
import { describe, expect, it } from "vitest";
import { commaDecimalDialect, excelDialect, googleSheetsDialect, type ParserConfig, parser, parserFor } from "../src/index";
import { printTree } from "./print";

const dir = fileURLToPath(new URL(".", import.meta.url));

function run(folder: string, file: string, p = parser) {
  describe(file.replace(/\.txt$/, ""), () => {
    for (const { name, run } of fileTests(readFileSync(join(dir, folder, file), "utf8"), file)) {
      it(name, () => run(p));
    }
  });
}

for (const file of readdirSync(dir)) if (file.endsWith(".txt")) run("", file);

const dialects: Record<string, ParserConfig> = {
  "comma-decimal": commaDecimalDialect,
  r1c1: { referenceStyle: "R1C1" },
};

for (const [name, dialect] of Object.entries(dialects)) run("dialects", `${name}.txt`, parserFor(dialect));

const tree = (text: string, p = parser) => printTree(p.parse(text));

describe("dialects", () => {
  it("takes its booleans, built-in functions and reference functions from the options", () => {
    const pt = parserFor({ booleans: ["VERDADEIRO", "FALSO"] });
    expect(tree("=SE(verdadeiro,TRUE)", pt)).toBe("Formula(FunctionCall(Function,ArgList(Boolean,Separator,Name)))");
    expect(tree("=sum(MYFN(1))", parserFor({ builtInFunctions: ["SUM"] }))).toBe(
      "Formula(FunctionCall(Function,ArgList(FunctionCall(UserFunction,ArgList(Number)))))",
    );
    const refs = parserFor({ refFunctions: ["MYREF"] });
    expect(tree("=IF(1,A1,B1)", refs)).toBe("Formula(FunctionCall(Function,ArgList(Number,Separator,Cell,Separator,Cell)))");
    expect(tree("=MYREF(1):B2", refs)).toBe("Formula(RangeReference(RefFunctionCall(RefFunction,ArgList(Number)),Cell))");
  });

  it("A2:A runs to the end of the column in Google Sheets, and is a cell and a name in Excel", () => {
    expect(tree("=A2:A", parserFor(googleSheetsDialect))).toBe("Formula(RangeReference(Cell,ColumnRange))");
    const inSheets = (formula: string) => tree(formula, parserFor(googleSheetsDialect)).includes("⚠");
    expect(["=A1:B2 B1:C3", "=SUM((A1,B2))", "=@A1", "=A1#", "=SUM(A1,B2)"].map(inSheets)).toEqual([true, true, true, true, false]);
    expect(tree("=A2:A", parserFor(excelDialect))).toBe("Formula(RangeReference(Cell,Name))");
  });

  it("Excel and Google Sheets each take what the product takes", () => {
    const takes = (dialect: ParserConfig, formula: string) => (tree(formula, parserFor(dialect)).includes("⚠") ? "-" : "+");
    const lines = readFileSync(join(dir, "corpus/parity.txt"), "utf8").split("\n");
    const expected = lines.filter((line) => /^[+-] [+-] /.test(line));
    expect(
      expected.map((line) => `${takes(excelDialect, line.slice(4))} ${takes(googleSheetsDialect, line.slice(4))} ${line.slice(4)}`),
    ).toEqual(expected);
    expect(expected.length).toBeGreaterThan(30);
    expect(tree("=Sheet1:Sheet3!A1", parserFor(googleSheetsDialect))).toBe(
      "Formula(RangeReference(Name,QualifiedReference(SheetName,Cell)))",
    );
    expect([excelDialect, googleSheetsDialect].map((dialect) => tree("=ZZZ1", parserFor(dialect)))).toEqual([
      "Formula(Name)",
      "Formula(Cell)",
    ]);
    expect(tree("=SUM (1)+Sales (B:B)", parserFor({ builtInFunctions: ["SUM"] }))).toContain("IntersectionReference(Name,");
    expect(tree("='Q1/Q2'!A1", parserFor(googleSheetsDialect))).toBe("Formula(QualifiedReference(SheetName,Cell))");
    const known = parserFor({ ...excelDialect, builtInFunctions: ["FILTER"] });
    expect(tree("=_xlfn.XLOOKUP(1,A:A,B:B)+_xlfn._xlws.FILTER(A:A,1)", known)).toBe(
      "Formula(BinaryExpression(RefFunctionCall(RefFunction,ArgList(Number,Separator,ColumnRange,Separator,ColumnRange)),ArithOp,FunctionCall(Function,ArgList(ColumnRange,Separator,Number))))",
    );
    const rc = parserFor({ referenceStyle: "R1C1" });
    expect(["=RC[-16383]", "=RC[16384]", "=R[1048576]C"].map((f) => tree(f, rc).includes("Cell"))).toEqual([true, false, false]);
    expect(tree("=A1 (B1)", parserFor(excelDialect))).toBe("Formula(IntersectionReference(Cell,ParenthesizedReference(Cell)))");
    expect(tree(`=[${"a".repeat(1100)}+1`, parserFor(excelDialect))).toContain("⚠");
  });
});

it("text that is no formula is not read to its end from every character", { timeout: 30_000 }, () => {
  const started = performance.now();
  parserFor(excelDialect).parse(`=${"$".repeat(20000)}${"[".repeat(20000)}${"1?".repeat(10000)}`);
  expect(performance.now() - started).toBeLessThan(15_000);
});

it("reparses a bracket whose call is renamed: an optional parameter becomes a table column", () => {
  const before = "=LAMBDA(x,[y],x)";
  const after = "=LAMBDX(x,[y],x)";
  const fragments = TreeFragment.applyChanges(TreeFragment.addTree(parser.parse(before)), [{ fromA: 6, toA: 7, fromB: 6, toB: 7 }]);
  expect(printTree(parser.parse(after, fragments))).toBe(printTree(parser.parse(after)));
  expect(printTree(parser.parse(after))).toContain("ColumnName");
});

// The tree and its subtrees, descending only where `enter` allows.
function subtrees(tree: Tree, enter = (_: Tree) => true): Tree[] {
  const found = [tree];
  if (enter(tree)) for (const child of tree.children) if (child instanceof Tree) found.push(...subtrees(child, enter));
  return found;
}

it("an edit at the end of a long formula reuses the tree before it, wherever text may not be a formula", () => {
  const before = `=SUM(${Array.from({ length: 300 }, (_, row) => `A${row + 1}*Sheet2!C${row + 1}`).join(",")}`;
  for (const formula of ["always", "auto"] as const) {
    const p = parserFor({ formula });
    const old = p.parse(before);
    const kept = new Set(subtrees(old));
    const fragments = TreeFragment.applyChanges(TreeFragment.addTree(old), [
      { fromA: before.length, toA: before.length, fromB: before.length, toB: before.length + 1 },
    ]);
    const next = p.parse(`${before},`, fragments);
    const outermost = subtrees(next, (tree) => !kept.has(tree)).filter((tree) => kept.has(tree));
    const reused = outermost.reduce((sum, tree) => sum + tree.length, 0);
    expect(reused / before.length, formula).toBeGreaterThan(0.5);
  }
});

it("a walk over the nodes finds every file, sheet, table, column and special item, as written", () => {
  const formula = "=SUM('[1]Sheet 1:Sheet 3'!A1,Orders[[#Headers],[Q1]:[Q4]],[@[Unit Price]],T[Col']x],'It''s'!B2)";
  const parts = new Set(["File", "SheetName", "TableName", "ColumnName", "SpecialItem"]);
  const found: string[] = [];
  parser.parse(formula).iterate({
    enter: (node) => void (parts.has(node.name) && found.push(`${node.name} ${formula.slice(node.from, node.to)}`)),
  });
  expect(found).toEqual([
    "File [1]",
    "SheetName Sheet 1",
    "SheetName Sheet 3",
    "TableName Orders",
    "SpecialItem #Headers",
    "ColumnName Q1",
    "ColumnName Q4",
    "SpecialItem @",
    "ColumnName Unit Price",
    "TableName T",
    "ColumnName Col']x",
    "SheetName It''s",
  ]);
});

it("a wrong option fails under its own name", () => {
  expect(() => parserFor({ formula: "allways" as "always" })).toThrow('formula must be "always", "auto" or a function, not "allways"');
  expect(() => parserFor({ decimalSeparator: ",", arrayRowSeparator: "|", arrayColumnSeparator: "\\" })).toThrow(
    "argumentSeparator must be another character than decimalSeparator",
  );
});

describe("formula or text", () => {
  it("auto parses only text that starts with =, +, -, @ or {=", () => {
    const auto = parserFor({ formula: "auto" });
    for (const text of ["Tea", "A1", "12/3", "Su", " hello = world", " =A1", "SUM(A1)"])
      expect(tree(text, auto), text).toBe("Formula(Text)");
    for (const text of ["", "="]) expect(tree(text, auto), text).toBe("Formula");
    expect(tree("=A1", auto)).toBe("Formula(Cell)");
    expect(tree("+A1", auto)).toBe("Formula(UnaryExpression(ArithOp,Cell))");
    expect(tree("-5", auto)).toBe("Formula(UnaryExpression(ArithOp,Number))");
    expect(tree("@A1", auto)).toBe("Formula(UnaryExpression(Cell))");
    expect(tree("{=SUM(A1)}", auto)).toContain("ArrayFormula");
  });

  it("always, the default, parses a formula without =, and a function decides for itself", () => {
    expect(tree("SUM(A1)")).toBe("Formula(FunctionCall(Function,ArgList(Cell)))");
    const p = parserFor({ formula: (text) => text.startsWith("=") });
    expect(tree("+A1", p)).toBe("Formula(Text)");
    expect(tree("=A1", p)).toBe("Formula(Cell)");
  });
});
