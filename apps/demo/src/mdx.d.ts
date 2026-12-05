declare module "*.mdx?collection=docs" {
  import type { TOCItemType } from "fumadocs-core/toc";
  import type { MDXContent } from "mdx/types";
  const Content: MDXContent;
  export default Content;
  export const toc: TOCItemType[] | ((props: object) => TOCItemType[]);
  export const frontmatter: { title: string; description: string };
}
