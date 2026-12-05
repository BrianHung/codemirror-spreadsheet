import { readFileSync } from "node:fs";
import { commaDecimalDialect, parser, parserFor } from "../src/index";
import { printTree } from "../test/print";

const p = process.argv.includes("--comma") ? parserFor(commaDecimalDialect) : parser;
const out: string[] = [];
for (const line of readFileSync(process.argv[2], "utf8").split("\n")) {
  const i = line.indexOf(" :: ");
  if (i < 0) continue;
  const formula = line.slice(i + 4).replace(/\\n/g, "\n");
  out.push(`# ${line.slice(0, i)}\n\n${formula}\n\n==>\n\n${printTree(p.parse(formula))}\n`);
}
process.stdout.write(out.join("\n"));
