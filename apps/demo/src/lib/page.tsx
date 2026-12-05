import { DocsColumn, PageHeader } from "@brianhung/docs-ui";
import { components } from "@brianhung/docs-ui/mdx";
import { pageMetadata, tocItems } from "@brianhung/docs-ui/server";
import type { TOCItemType } from "fumadocs-core/toc";
import type { MDXContent } from "mdx/types";
import type * as React from "react";
import { site } from "./site";

/** A page's compiled MDX (`index.mdx?collection=docs`). */
export type Mdx = {
  default: MDXContent;
  toc: TOCItemType[] | ((props: object) => TOCItemType[]);
  frontmatter: { title: string; description: string };
};

export const docsMetadata = ({ frontmatter }: Mdx, path: string, title?: string) =>
  pageMetadata(site, { path, heading: frontmatter.title, title, description: frontmatter.description });

/** A page with "On this page" from its headings, and Copy Page from its Markdown at `md`. */
export function DocsPage({ mdx, md, children }: { mdx: Mdx; md: string; children?: React.ReactNode }) {
  const Content = mdx.default;
  return (
    <DocsColumn toc={tocItems(typeof mdx.toc === "function" ? mdx.toc({}) : mdx.toc)}>
      {children}
      <PageHeader title={mdx.frontmatter.title} description={mdx.frontmatter.description} md={md} />
      <div className="mt-8 flex flex-col gap-4">
        <Content components={components} />
      </div>
    </DocsColumn>
  );
}
