import type { SyntaxNode } from "@lezer/common";
import type { LRParser } from "@lezer/lr";
import { type Dialect, dialectOf, newFunctionPrefix, type ParserConfig } from "./dialect";
import { parserFor } from "./parsers";

interface Change {
  from: number;
  to: number;
  insert: string;
}

const parsers = new WeakMap<ParserConfig, LRParser>();

function parserOf(locale: ParserConfig): LRParser {
  let parser = parsers.get(locale);
  if (!parser) parsers.set(locale, (parser = parserFor({ ...locale, formula: locale.formula ?? "auto" })));
  return parser;
}

const upperKeys = (names: Readonly<Record<string, string>>, flip: boolean) =>
  new Map(Object.entries(names).map(([english, local]) => (flip ? [local.toUpperCase(), english] : [english.toUpperCase(), local])));

function separatorsBetweenChildren(node: SyntaxNode, text: string, from: string, to: string, changes: Change[]): void {
  for (let child = node.firstChild; child?.nextSibling; child = child.nextSibling) {
    const gapEnd = child.nextSibling.from;
    for (let at = child.to; at < gapEnd; at++) if (text[at] === from) changes.push({ from: at, to: at + 1, insert: to });
  }
}

export function localizeDialect(dialect: Partial<Dialect>, translations: Readonly<Record<string, string>>): Dialect {
  const base = dialectOf(dialect);
  const seen = new Set<string>();
  for (const name of Object.values(translations)) {
    if (seen.has(name.toUpperCase())) throw new RangeError(`translations must give each name its own, not ${JSON.stringify(name)} twice`);
    seen.add(name.toUpperCase());
  }
  const local = upperKeys(translations, false);
  const each = (names: readonly string[]) => names.map((name) => local.get(name.toUpperCase()) ?? name);
  return {
    ...base,
    booleans: each(base.booleans),
    errors: each(base.errors),
    refErrors: each(base.refErrors),
    refFunctions: each(base.refFunctions),
    builtInFunctions: base.builtInFunctions && each(base.builtInFunctions),
    translations: { ...base.translations, ...translations },
  };
}

export function translateFormula(text: string, from: ParserConfig, to: ParserConfig): string {
  const source: Dialect = dialectOf(from);
  const target: Dialect = dialectOf(to);
  const toEnglish = upperKeys(source.translations, true);
  const toLocal = upperKeys(target.translations, false);
  const changes: Change[] = [];
  const replace = (node: { from: number; to: number }, insert: string) => {
    changes.push({ from: node.from, to: node.to, insert });
  };
  const translated = (word: string) => {
    const english = toEnglish.get(word.toUpperCase()) ?? word;
    return toLocal.get(english.toUpperCase()) ?? english;
  };
  parserOf(from)
    .parse(text)
    .iterate({
      enter(node) {
        const word = text.slice(node.from, node.to);
        switch (node.name) {
          case "Number":
            return replace(node, word.replace(source.decimalSeparator, target.decimalSeparator));
          case "Separator":
            return replace(node, target.argumentSeparator);
          case "Function":
          case "RefFunction":
          case "UserFunction": {
            const prefix = newFunctionPrefix.exec(word)?.[0] ?? "";
            return replace(node, prefix + translated(word.slice(prefix.length)));
          }
          case "Boolean":
          case "Error":
          case "RefError":
          case "SpecialItem":
            return replace(node, translated(word));
          case "ArrayConstant":
            return separatorsBetweenChildren(node.node, text, source.arrayRowSeparator, target.arrayRowSeparator, changes);
          case "ArrayRow":
            return separatorsBetweenChildren(node.node, text, source.arrayColumnSeparator, target.arrayColumnSeparator, changes);
        }
      },
    });
  let out = "";
  let at = 0;
  for (const change of changes.sort((a, b) => a.from - b.from)) {
    out += text.slice(at, change.from) + change.insert;
    at = change.to;
  }
  return out + text.slice(at);
}
