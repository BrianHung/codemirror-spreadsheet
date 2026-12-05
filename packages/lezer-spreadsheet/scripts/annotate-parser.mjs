import { readFileSync, writeFileSync } from "node:fs";

const file = new URL("../src/parser.js", import.meta.url);
const source = readFileSync(file, "utf8");
const annotated = source.replace("= LRParser.deserialize(", "= /* @__PURE__ */ LRParser.deserialize(");
if (annotated === source) throw new Error("parser.js has no LRParser.deserialize call to annotate");
writeFileSync(file, annotated);
