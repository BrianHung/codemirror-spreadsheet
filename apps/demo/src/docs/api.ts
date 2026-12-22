import { referenceOf } from "./reference";

const section = referenceOf("codemirror-spreadsheet");

// A top-level entry's id has no `.` or `^` after the package's, which its members' and parameters' ids
// have. A re-export links to the lezer-spreadsheet entry that documents it.
const entry =
  /<dt id="[\w-]+\.[^".^]+">[\s\S]*?<a href="#[^"]+">(\w+)<\/a>[\s\S]*?<\/dt>\s*<dd><p>([\s\S]*?)<\/p>|<dt class=lone>\s*re-<span class=keyword>export<\/span>[\s\S]*?#lezer-spreadsheet\.(\w+)"/g;
const text = (html: string) =>
  html
    .replace(/<code>(.*?)<\/code>/g, "`$1`")
    .replace(/<[^>]*>/g, "")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
const summary = (doc: string) =>
  text(doc)
    .replace(/\s+/g, " ")
    .split(/(?<=[.:])\s/)[0]!
    .replace(/:$/, ".");

const lezer = new Map([...referenceOf("lezer-spreadsheet").matchAll(entry)].map(([, name, doc]) => [name!, summary(doc!)]));

/** Each export under the reference's `### heading`, and the first sentence of its docs, as `bin/build-docs.cjs` writes them. */
function group(heading: string) {
  const start = section.indexOf(`">${heading}</h3>`);
  if (start < 0) throw new Error(`No "${heading}" group in the reference`);
  const end = section.indexOf("<h3 ", start + 1);
  return [...section.slice(start, end < 0 ? undefined : end).matchAll(entry)].map(([, name, doc, reexport]) =>
    reexport ? [`\`${reexport}\``, lezer.get(reexport)!] : [`\`${name}\``, summary(doc!)],
  );
}

export const setup = group("Setup");
export const dialects = group("Dialects");
export const pointing = group("Pointing");
export const keymaps = group("Keymaps");
export const commands = group("Commands");
export const state = group("State");
export const references = group("References");
export const splitView = group("Split view");
export const completionAndLinting = group("Completion and linting");
export const translation = group("Translation");
export const brackets = group("Brackets");
