import { readFileSync } from "node:fs";
import { join } from "node:path";
import { mdxToMarkdown } from "@brianhung/docs-ui/markdown";
import * as api from "@/docs/api";
import { site } from "./site";

const content = join(process.cwd(), "content");

/** The page whose MDX is `content/<dir>/index.mdx` as Markdown, for Copy Page. */
export function markdownResponse(dir: string, path: string) {
  const [, yaml = "", body = ""] = readFileSync(join(content, dir, "index.mdx"), "utf8").match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/) ?? [];
  const field = (name: string) => new RegExp(`^${name}: (.*)$`, "m").exec(yaml)?.[1] ?? "";
  const markdown = mdxToMarkdown(join(content, dir), body, { site: site.url, tables: api, resolve: join });
  return new Response(`# ${field("title")}\n\n${field("description")}\n\nLive docs: ${site.url}${path}\n\n${markdown}\n`, {
    headers: { "Content-Type": "text/markdown; charset=utf-8" },
  });
}
