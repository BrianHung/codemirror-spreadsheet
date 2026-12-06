// Writes each page as Markdown to public/ (/docs.md, /examples.md) before `next dev` and `next build`.
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { type MarkdownRules, mdxPage, pageMarkdown, writeFiles } from "@brianhung/docs-ui/markdown";
import * as api from "../src/docs/api";
import { site } from "../src/lib/site";

const root = fileURLToPath(new URL("..", import.meta.url));
const rules: MarkdownRules = { site: site.url, tables: api, resolve: join };
const page = (dir: string, path: string) => pageMarkdown(mdxPage(join(root, "content", dir), rules), `Live docs: ${site.url}${path}`);

writeFiles(join(root, "public"), { "docs.md": page("", "/"), "examples.md": page("examples", "/examples/") });
