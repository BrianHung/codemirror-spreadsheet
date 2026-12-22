import {build, watch} from "@marijn/buildtool"
import {fileURLToPath} from "node:url"
import {dirname, join} from "node:path"

let readme = "https://github.com/BrianHung/codemirror-spreadsheet/blob/main/packages/"

function expandLink(anchor) {
  let [, pkg, name] = /^([\w-]+)\.(.*)$/.exec(anchor) || []
  if (/^(autocomplete|commands|language|lint|state|view)$/.test(pkg))
    return `https://codemirror.net/docs/ref/#${anchor}`
  if (/^(common|lr|highlight)$/.test(pkg))
    return `https://lezer.codemirror.net/docs/ref/#${anchor}`
  if (pkg == "codemirror-parameter-hints")
    return `https://github.com/BrianHung/codemirror-parameter-hints/blob/main/README.md#user-content-${/^[A-Z]/.test(name) ? name : name.toLowerCase()}`
  if (/^(codemirror|lezer)-spreadsheet$/.test(pkg))
    return `${readme}${pkg}/README.md#user-content-${/^[A-Z]/.test(name) ? name : name.toLowerCase()}`
  return null
}

// cm-buildhelper's options, with links into this repository's READMEs as well as codemirror.net's
// docs, and type-checking the source and the tests.
let options = {
  pureTopCalls: true,
  typeCheck: true,
  expandLink,
  tsOptions: {lib: ["es2020", "dom"], types: ["mocha", "node"]}
}

let main = join(dirname(fileURLToPath(import.meta.url)), "src", "index.ts")

if (process.argv.includes("--watch")) {
  watch([main], [], options)
} else {
  build(main, options).then(result => {
    if (!result) process.exit(1)
  })
}
