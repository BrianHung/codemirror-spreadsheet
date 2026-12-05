import { readFileSync } from "node:fs";
import { commaDecimalDialect, parser, parserFor } from "../src/index";
import { printTree } from "../test/print";

const p = process.argv.includes("--comma") ? parserFor(commaDecimalDialect) : parser;
for (const line of readFileSync(0, "utf8").split("\n")) {
  if (!line.trim()) continue;
  console.log(`${line}\n  ${printTree(p.parse(line))}`);
}
