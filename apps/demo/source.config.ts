import { mdxOptions } from "@brianhung/docs-ui/remark";
import { defineConfig, defineDocs, frontmatterSchema } from "fumadocs-mdx/config";

// `async`: the collection holds frontmatter, and a page loads its MDX when it renders, so it bundles only its own demos.
export const docs = defineDocs({ dir: "content", docs: { schema: frontmatterSchema, async: true } });

export default defineConfig({ mdxOptions });
