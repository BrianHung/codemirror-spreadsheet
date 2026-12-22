import {createHash} from "node:crypto"
import {readFileSync} from "node:fs"
import {gunzipSync} from "node:zlib"
import {excelDialect} from "lezer-spreadsheet"
import {takes} from "./rules.js"

// Compare the rejected formulas without logging workbook data.
function check(name: string, count: number, digest: string) {
  let file = new URL(`../../lezer-spreadsheet/test/corpus/${name}.txt.gz`, import.meta.url)
  let formulas = gunzipSync(readFileSync(file)).toString("utf8").split(/\r?\n/).filter(Boolean)
  if (formulas.length != count) throw new Error(`Expected ${count} formulas in ${name}, got ${formulas.length}`)
  let rejected = formulas.filter(formula => !takes(formula, excelDialect))
  if (createHash("sha256").update(rejected.join("\n")).digest("hex") != digest)
    throw new Error(`The set of rejected formulas in ${name} changed (${rejected.length} rejected)`)
  console.log(`${name}: ${formulas.length - rejected.length} of ${formulas.length} accepted`)
}

check("enron", 185694, "02c36620d24159d263f2dd6f3b48033f9c76b902f20281a91684e17909b236d5")
check("euses", 52957, "8818a7df71ea05a42be2ea0090bcbdadd75757fbd745ecc0a466d46391692d7e")
