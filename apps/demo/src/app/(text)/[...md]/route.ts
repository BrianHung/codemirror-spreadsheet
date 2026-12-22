import { markdownResponse } from "@/lib/markdown";
import { source } from "@/lib/source";

// Each page as Markdown, for Copy Page: `/docs.md` for `/`, `/<path>.md` for `/<path>/`.
const mdPath = (slugs: string[]) => (slugs.length ? `${slugs.join("/")}.md` : "docs.md");

export const dynamic = "force-static";
export const dynamicParams = false;
export const generateStaticParams = () => source.getPages().map((page) => ({ md: mdPath(page.slugs).split("/") }));

export async function GET(_: Request, { params }: { params: Promise<{ md: string[] }> }) {
  const path = (await params).md.join("/");
  const page = source.getPages().find((page) => mdPath(page.slugs) === path)!;
  return markdownResponse(page.slugs.join("/"), page.url.replace(/\/?$/, "/"));
}
