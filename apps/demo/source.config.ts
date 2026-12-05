import { remarkCode } from "@brianhung/docs-ui/remark";
import { slugify } from "@brianhung/docs-ui/slug";
import { remarkGfm } from "fumadocs-core/mdx-plugins";
import { defineConfig, defineDocs } from "fumadocs-mdx/config";

export const docs = defineDocs({ dir: "content" });

export default defineConfig({
  mdxOptions: {
    rehypeCodeOptions: false,
    remarkHeadingOptions: { slug: (_root, _heading, text) => slugify(text) },
    remarkImageOptions: false,
    remarkCodeTabOptions: false,
    remarkNpmOptions: false,
    remarkPlugins: (plugins) => [...plugins.filter((p) => p !== remarkGfm), remarkCode],
  },
});
