import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { expect, it } from "vitest";
import { excelDialect, parser, parserFor } from "../src/index";

const read = (file: string) => readFileSync(new URL(`./corpus/${file}`, import.meta.url));
const lines = (text: Buffer) => text.toString("utf8").split("\n").filter(Boolean);

const excel = parserFor(excelDialect);

function hasError(formula: string, p = parser): boolean {
  let found = false;
  p.parse(formula).iterate({
    enter(node) {
      found ||= node.type.isError;
      return !found;
    },
  });
  return found;
}

const malformed = lines(read("malformed.txt"));

it.each(["enron", "euses"])(
  "parses the %s formulas, all but the malformed ones",
  (name) => {
    const formulas = lines(gunzipSync(read(`${name}.txt.gz`)));
    expect(formulas.length).toBeGreaterThan(50000);
    for (const p of [parser, excel]) expect(formulas.filter((formula) => hasError(formula, p) && !malformed.includes(formula))).toEqual([]);
  },
  30_000,
);

it("rejects each malformed formula", () => {
  expect(malformed.filter((formula) => !hasError(formula, parser))).toEqual([]);
});
