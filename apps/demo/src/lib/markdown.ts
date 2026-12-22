import { join } from "node:path";
import { llmsTxt as llms, type MarkdownRules, markdownResponse as response, mdxPage } from "@brianhung/docs-ui/markdown";
import * as api from "@/docs/api";
import { usage } from "@/docs/readme";
import { site } from "./site";
import { EXAMPLES } from "./source";

// The live demos have no Markdown: the page's code shows what they do.
const demo = () => "";

const rules: MarkdownRules = {
  site: site.url,
  tables: api,
  resolve: (dir, path) => (path.startsWith("@/") ? join(process.cwd(), "src", path.slice(2)) : join(dir, path)),
  blocks: {
    ExampleCards: ({ group }) =>
      EXAMPLES.find((g) => g.label === group)
        ?.links.map((l) => `- [${l.title}](${site.url}/examples/${l.id}.md): ${l.description}`)
        .join("\n"),
    Usage: () => `\`\`\`js title="usage.js"\n${usage}\`\`\``,
    FormulaDemo: demo,
    EngineDemo: demo,
    FunctionsDemo: demo,
    ThemeDemo: demo,
    ReactDemo: demo,
    CompletionDemo: demo,
    ParameterHintsDemo: demo,
    LintDemo: demo,
  },
};

const page = (dir: string) => mdxPage(join(process.cwd(), "content", dir), rules);

/** The page `content/<dir>/index.mdx` as Markdown, for Copy Page. */
export const markdownResponse = (dir: string, path: string) => response(page(dir), `${site.url}${path}`);

/** Every page's path, for the sitemap. */
export const PATHS = ["/", "/examples/", "/docs/", ...EXAMPLES.flatMap((g) => g.links.map((l) => l.href))];

/** `/llms.txt`: each page's Markdown, by section. */
export function llmsTxt() {
  const home = page("");
  const examples = page("examples");
  const link = (title: string, path: string, description: string) => ({ title, url: `${site.url}${path}`, description });
  return llms(site.name, home.description, {
    Docs: [link("Docs", "/docs.md", home.description), link(examples.title, "/examples.md", examples.description)],
    ...Object.fromEntries(EXAMPLES.map((g) => [g.label, g.links.map((l) => link(l.title, `/examples/${l.id}.md`, l.description))])),
  });
}
