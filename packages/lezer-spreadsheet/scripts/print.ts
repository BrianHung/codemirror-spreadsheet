import {readFileSync} from "node:fs"
import {fileDialects, formulas, printTree} from "../test/parsers.js"

// Prints the tree of each formula read from standard input, in the dialect of the test file named
// on the command line, if any, as `pnpm exec tsx scripts/print.ts comma-decimal`.
let name = process.argv[2]
if (name && !(name in fileDialects)) throw new RangeError(`Unknown dialect '${name}'`)
let p = formulas(name ? fileDialects[name as keyof typeof fileDialects] : {})
for (let line of readFileSync(0, "utf8").split("\n"))
  if (line.trim()) console.log(`${line}\n  ${printTree(p.parse(line))}`)
