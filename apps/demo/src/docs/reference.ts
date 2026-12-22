import { readFileSync } from "node:fs";
import { join } from "node:path";

/** The packages the reference documents, in the order the page shows them. */
export const PACKAGES = ["codemirror-spreadsheet", "lezer-spreadsheet", "spreadsheet-formula-check"];

/** A package's reference, as `bin/build-docs.cjs` writes it from its `src/README.md`. */
export const referenceOf = (pkg: string) => readFileSync(join(process.cwd(), "src/docs/reference", `${pkg}.html`), "utf8");
