import { readFileSync } from "node:fs";
import { join } from "node:path";

export const readmeOf = (pkg: string) => readFileSync(join(process.cwd(), `../../packages/${pkg}/README.md`), "utf8");

/** The README's Usage example, which the site shows as its own. */
export const usage = /```javascript\n([\s\S]*?)```/.exec(readmeOf("codemirror-spreadsheet"))![1]!;
