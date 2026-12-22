import {build, watch} from "@marijn/buildtool"
import {fileURLToPath} from "node:url"
import {dirname, join} from "node:path"

let tsOptions = {
  lib: ["es2020"],
  target: "es6"
}

let readme = "https://github.com/BrianHung/codemirror-spreadsheet/blob/main/packages/lezer-spreadsheet/README.md"

function expandLink(anchor) {
  let [, pkg, name] = /^([\w-]+)\.(.*)$/.exec(anchor) || []
  if (/^(common|lr|highlight)$/.test(pkg)) return `https://lezer.codemirror.net/docs/ref/#${anchor}`
  if (pkg == "lezer-spreadsheet") return `${readme}#user-content-${/^[A-Z]/.test(name) ? name : name.toLowerCase()}`
  return null
}

let main = join(dirname(fileURLToPath(import.meta.url)), "src", "index.ts")

if (process.argv.includes("--watch")) {
  watch([main], [], {tsOptions, expandLink})
} else {
  build(main, {tsOptions, expandLink}).then(result => {
    if (!result) process.exit(1)
  })
}
