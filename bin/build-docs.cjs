// Build the reference that the website shows from each package's
// src/README.md and the doc comments of its exports.

const {gather} = require("getdocs-ts")
const {build} = require("builddocs")
const {join} = require("path"), fs = require("fs")

let root = join(__dirname, ".."), out = join(root, "apps", "demo", "src", "docs", "reference")
let packages = ["lezer-spreadsheet", "codemirror-spreadsheet", "spreadsheet-formula-check"]

// Where another package documents an export, by the module that ids name it with, as in `#view.EditorView`.
function external(module, id) {
  if (/^(autocomplete|commands|language|lint|state|view)$/.test(module)) return `https://codemirror.net/docs/ref/#${module}.${id}`
  if (/^(common|lr|highlight)$/.test(module)) return `https://lezer.codemirror.net/docs/ref/#${module}.${id}`
  if (module == "codemirror-parameter-hints") return `https://parameter-hints.brianhung.me/docs/#${module}.${id}`
  return null
}

function reference(name) {
  let dir = join(root, "packages", name)
  return build({
    name,
    mainText: fs.readFileSync(join(dir, "src", "README.md"), "utf8"),
    anchorPrefix: `${name}.`,
    allowUnresolvedTypes: false,
    // Autocomplete leaves the type of `autocompletion`'s config out of its docs, and so does
    // codemirror-parameter-hints.
    imports: [{CompletionConfig: false, SignatureConfig: false}, type => {
      let module = /@(?:codemirror|lezer)\/(\w+)|\b(codemirror-parameter-hints)\b/.exec(type.typeSource)
      if (module) return external(module[1] || module[2], type.type)
      let own = /\b(lezer-spreadsheet|codemirror-spreadsheet)\b/.exec(type.typeSource)
      if (own && own[1] != name) return `#${own[1]}.${type.type}`
      if (/\blib\.dom\.d\.ts$/.test(type.typeSource))
        return `https://developer.mozilla.org/en-US/docs/Web/API/${type.type}`
    }]
  }, gather({filename: join(dir, "src", "index.ts"), basedir: join(dir, "src")}))
    .replace(/href="#([\w-]+)\.([^"]*)"/g, (link, module, id) => {
      let url = external(module, id)
      return url ? `href="${url}"` : link
    })
    .replace(/<h3>(.*?)<\/h3>/g, (_, title) => `<h3 id="${name}-${title.toLowerCase().replace(/\W+/g, "-")}">${title}</h3>`)
}

let pages = packages.map(name => [name, reference(name)])
let ids = new Set(pages.flatMap(([name, html]) => [name, ...[...html.matchAll(/ id="([^"]*)"/g)].map(m => m[1])]))
for (let [name, html] of pages) for (let [, id] of html.matchAll(/href="#([^"]*)"/g))
  if (!ids.has(id)) throw new Error(`${name} links to missing #${id}`)
fs.mkdirSync(out, {recursive: true})
for (let [name, html] of pages) fs.writeFileSync(join(out, `${name}.html`), html)
