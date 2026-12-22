// Compare the two published module formats with the same public API.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import ts from "typescript";

const printer = ts.createPrinter({ removeComments: true, newLine: ts.NewLineKind.LineFeed });
const require = createRequire(import.meta.url);

function declarations(file) {
  return printer.printFile(ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest));
}

function names(module) {
  return Object.keys(module).filter((name) => name !== "__test").sort();
}

for (const dir of process.argv.slice(2).filter((arg) => arg !== "--write")) {
  const entry = resolve(dir, "dist/index");
  const file = resolve(dir, "test/api.snapshot");
  const esm = names(await import(pathToFileURL(`${entry}.js`)));
  assert.deepEqual(names(require(`${entry}.cjs`)), esm, `${dir} runtime exports differ`);
  const types = declarations(`${entry}.d.ts`);
  assert.equal(declarations(`${entry}.d.cts`), types, `${dir} declarations differ`);
  const api = `// Runtime exports\n${esm.join("\n")}\n\n${types}`;
  if (process.argv.includes("--write")) writeFileSync(file, api);
  else assert.equal(api, readFileSync(file, "utf8").replaceAll("\r\n", "\n"), `${dir} public API changed`);
}
